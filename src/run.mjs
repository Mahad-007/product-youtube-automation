// The daily job: fill every calendar slot in the next `leadHours`, then check that earlier posts went out.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { slots } from './calendar.mjs';
import { fillDescription, outFile } from './config.mjs';
import { lint, pick } from './rules.mjs';
import { probe } from './render/ff.mjs';

const MISSED_HOURS = 12; // a slot missed by less than this is posted late; older ones are skipped

export function dueSlots(project, posts, now = new Date()) {
  const { config } = project;
  const to = new Date(now.getTime() + config.leadHours * 36e5);
  const from = new Date(Math.max(now.getTime() - MISSED_HOURS * 36e5, config.startAt ? new Date(config.startAt).getTime() : 0));
  return slots(config.calendar, config.timezone, from, to).filter((s) => !posts.some((p) => p.slot === s.at));
}

// YTA_LEVEL is "problem" when something needs attention, so the command can word or route it differently.
export function notify(config, text, level = 'info') {
  console.log(text);
  if (!config.notify) return;
  try { execFileSync('/bin/sh', ['-c', config.notify], { input: text, env: { ...process.env, YTA_TEXT: text, YTA_LEVEL: level }, stdio: ['pipe', 'ignore', 'inherit'], timeout: 60_000 }); }
  catch (e) { console.error(`notify failed: ${e.message}`); }
}

export async function run(project, state, yt, { render, now = () => new Date(), dry = false } = {}) {
  const { config } = project;
  const report = { posted: [], fixed: [], skipped: [], problems: [] };
  if (!dry) {
    await settle(project, state, yt, report, now());
    await retryExtras(project, state, yt, report, now());
  }

  for (const slot of dueSlots(project, state.posts, now())) {
    const label = `${slot.kind} for ${slot.at}`;
    const { spec, why } = pick(project, state.posts, slot);
    if (!spec) { report.skipped.push(`${label}: nothing suitable in the queue${why.length ? ` (${why.slice(0, 3).join(' | ')})` : ''}`); continue; }
    if (dry) { report.posted.push(`${label}: would post ${spec.id}, "${spec.title}"`); state.posts.push({ id: spec.id, kind: spec.kind, subject: spec.subject, slot: slot.at, status: 'scheduled', title: spec.title, description: fillDescription(project, spec) }); continue; }
    try {
      report.posted.push(await post(project, state, yt, spec, slot, { render, now }));
    } catch (e) {
      if (e.reason === 'uploadLimitExceeded' || /exceeded the number of videos/.test(e.message)) {
        report.problems.push(`${label}: YouTube's daily upload limit for this channel is used up (new channels get few). The next run tries again; nothing is lost`);
        break;
      }
      report.problems.push(`${label}: ${spec.id}: ${e.message}`);
      if (e.status === 401 || e.status === 403 || /sign|channel/i.test(e.message)) break; // the next one would fail the same way
    }
  }
  return report;
}

export async function post(project, state, yt, spec, slot, { render, now = () => new Date() } = {}) {
  const { config } = project;
  const file = spec.file ? path.resolve(project.home, spec.file) : outFile(project, spec.id, 'mp4');
  if (!fs.existsSync(file)) {
    if (!render) throw new Error('not rendered yet');
    await render(project, spec);
  }
  const check = lint(project, spec, { posts: state.posts, info: probe(file) });
  if (!check.ok) throw new Error(check.errors.join('; '));
  await yt.channel(); // refuses the wrong channel before anything is written

  const description = fillDescription(project, spec);
  const late = new Date(slot.at).getTime() - now().getTime() < 15 * 60_000;
  const record = { id: spec.id, kind: spec.kind, subject: spec.subject, slot: slot.at, title: spec.title, description, status: 'uploading', startedAt: now().toISOString() };
  state.put(record);
  let video;
  try {
    video = await yt.upload(file, { title: spec.title, description, tags: spec.tags, publishAt: late ? undefined : slot.at, categoryId: config.categoryId, language: config.language, synthetic: spec.synthetic === true });
  } catch (e) {
    // A refusal (4xx) means nothing was created. Anything else is unclear, so the next run looks on the channel first.
    if (e.status >= 400 && e.status < 500) state.drop(spec.id);
    throw e;
  }
  state.put({ id: spec.id, videoId: video.id, url: urlOf(spec.kind, video.id), status: late ? 'published' : 'scheduled', uploadedAt: now().toISOString() });
  const extra = await dress(project, state, yt, spec, video.id);
  return `${spec.kind} "${spec.title}" ${late ? 'is live' : `goes live ${slot.at}`}: ${urlOf(spec.kind, video.id)}${extra.length ? ` (${extra.join('; ')})` : ''}`;
}

const urlOf = (kind, id) => (kind === 'short' ? `https://youtube.com/shorts/${id}` : `https://youtu.be/${id}`);

// Thumbnail, captions, playlist. Useful, never worth losing the post over. What fails is kept in "todo" for later runs.
const EXTRAS = ['thumbnail', 'captions', 'playlist'];
const RETRY_DAYS = 14;
async function dress(project, state, yt, spec, videoId, only = EXTRAS) {
  const thumb = outFile(project, spec.id, 'jpg'), srt = outFile(project, spec.id, 'srt');
  const list = spec.playlist ?? project.config.playlists[spec.kind];
  const steps = {
    thumbnail: spec.kind === 'long' && fs.existsSync(thumb) && (() => yt.thumbnail(videoId, thumb)),
    captions: fs.existsSync(srt) && (() => yt.captions(videoId, srt, project.config.language)),
    playlist: list && (() => yt.addToPlaylist(list, videoId)),
  };
  const notes = [], todo = [];
  for (const what of only) {
    if (!steps[what]) continue;
    try { await steps[what](); } catch (e) { todo.push(what); notes.push(`${what} failed: ${e.message}`); }
  }
  state.put({ id: spec.id, todo, notes });
  return notes;
}

// Tries again what failed after an earlier upload, and says so each time until it works or the video is two weeks old.
async function retryExtras(project, state, yt, report, now) {
  for (const p of state.posts.filter((p) => p.todo?.length && p.videoId && ['scheduled', 'published'].includes(p.status) && now - new Date(p.slot) < RETRY_DAYS * 864e5)) {
    const spec = project.specs.find((s) => s.id === p.id);
    if (!spec) { report.problems.push(`${p.id}: can't retry its ${p.todo.join(', ')}: the spec file is gone (${p.url})`); continue; }
    const before = p.todo;
    const notes = await dress(project, state, yt, spec, p.videoId, before);
    const left = state.posts.find((x) => x.id === p.id).todo;
    const done = before.filter((x) => !left.includes(x));
    if (done.length) report.fixed.push(`${done.join(', ')} added to "${p.title}" ${p.url}`);
    for (const n of notes) report.problems.push(`${p.id}: ${n} (${p.url}). The next run tries again`);
  }
}

// Finishes what an interrupted run left behind, and checks that scheduled videos really went public.
export async function settle(project, state, yt, report, now) {
  const unclear = state.posts.filter((p) => p.status === 'uploading');
  if (unclear.length) {
    const live = await yt.uploads(50);
    for (const p of unclear) {
      const v = live.find((x) => x.snippet.title === p.title && new Date(x.snippet.publishedAt) >= new Date(new Date(p.startedAt).getTime() - 5 * 60_000));
      if (v) { state.put({ id: p.id, videoId: v.id, url: urlOf(p.kind, v.id), status: v.status.privacyStatus === 'public' ? 'published' : 'scheduled' }); report.problems.push(`${p.id}: an interrupted upload had gone through; kept it`); }
      else state.drop(p.id);
    }
  }
  const due = state.posts.filter((p) => p.videoId && p.status === 'scheduled' && new Date(p.slot).getTime() < now.getTime() - 10 * 60_000);
  if (!due.length) return;
  const found = await yt.videos(due.map((p) => p.videoId));
  for (const p of due) {
    const v = found.find((x) => x.id === p.videoId);
    if (!v) { state.put({ id: p.id, status: 'missing' }); report.problems.push(`${p.id}: ${p.url} is no longer on YouTube`); continue; }
    const bad = v.status.rejectionReason ?? v.status.failureReason;
    if (bad) { state.put({ id: p.id, status: 'failed' }); report.problems.push(`${p.id}: YouTube refused it (${bad}) ${p.url}`); }
    else if (v.status.privacyStatus === 'public') state.put({ id: p.id, status: 'published' });
    else { state.put({ id: p.id, status: 'held' }); report.problems.push(`${p.id}: should be public but is ${v.status.privacyStatus}: ${p.url}`); }
  }
}
