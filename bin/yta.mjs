#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fillDescription, loadProject, outFile } from '../src/config.mjs';
import { probe } from '../src/render/ff.mjs';
import { chromePath } from '../src/render/chrome.mjs';
import { render } from '../src/render/index.mjs';
import { site } from '../src/render/site.mjs';
import { film } from '../src/config.mjs';
import { lint } from '../src/rules.mjs';
import { dueSlots, notify, run } from '../src/run.mjs';
import { buildReport } from '../src/report.mjs';
import { lock, openState } from '../src/state.mjs';
import { YouTube, authorize } from '../src/youtube.mjs';

const HELP = `yta: your product's YouTube channel on a schedule

  yta init [dir]          create a project folder to fill in
  yta doctor              check ffmpeg, Chrome, settings, permissions and the YouTube login
  yta auth                connect your YouTube channel (once)
  yta capture <slug>      take a fresh picture of a product's website
  yta render <id|all>     make the video files for one spec, or for everything that isn't rendered
  yta lint                check every queued video against the rules
  yta plan [--days 14]    show what will be posted and when
  yta run [--dry]         the daily job: upload what the calendar needs, check what went out
  yta sync                import videos already on the channel, so nothing is posted twice
  yta report [--days 28]  views, watch time and what to do next
  yta optimize [--apply]  set the channel's description, keywords and trailer from channel.json
  yta install-timer       run the daily job with systemd (Linux), at 09:00 and 15:00 or --at 08:30,14:00

  --dir <folder>          the project folder (default: $YTA_HOME or the current folder)`;

const { values: o, positionals: [cmd, arg] } = parseArgs({ allowPositionals: true, options: { dir: { type: 'string' }, dry: { type: 'boolean' }, days: { type: 'string' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, at: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
const home = path.resolve(o.dir ?? process.env.YTA_HOME ?? '.');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const when = (iso, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const rendered = (p, s) => (s.file ? path.resolve(p.home, s.file) : outFile(p, s.id, 'mp4'));

const commands = {
  init() {
    const to = path.resolve(arg ?? home);
    if (fs.existsSync(path.join(to, 'channel.json'))) throw new Error(`${to} already has a channel.json`);
    fs.cpSync(path.join(root, 'examples', 'starter'), to, { recursive: true });
    console.log(`Created ${to}\n\nNext:\n  1. Fill in channel.json and library.json\n  2. yta doctor --dir ${to}`);
  },
  async doctor() {
    let bad = 0;
    const check = async (name, fn) => { try { console.log(`ok    ${name}${((r) => (r ? `: ${r}` : ''))(await fn())}`); } catch (e) { bad++; console.log(`FIX   ${name}: ${e.message}`); } };
    await check('ffmpeg', () => execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split('\n')[0].slice(0, 40));
    await check('Chrome', () => chromePath());
    let project;
    await check('project', () => { project = loadProject(home); return `${project.config.product.name}, ${project.library.length} films, ${project.specs.length} videos`; });
    if (project) {
      await check('films', () => { for (const f of project.library) probe(film(project, f.slug).file); const no = project.library.filter((f) => f.publish !== true); return no.length ? `${no.length} without permission to publish (${no.map((f) => f.slug).join(', ')}), never posted` : ''; });
      await check('rules', () => { const s = openState(home).posts; const b = project.specs.filter((x) => !x.draft && !s.some((p) => p.id === x.id) && !lint(project, x, { posts: s }).ok); if (b.length) throw new Error(`${b.map((x) => x.id).join(', ')}: run "yta lint"`); });
      await check('YouTube', async () => { const c = await new YouTube(project.config).channel(); if (!project.config.channelId) throw new Error(`signed in to ${c.snippet.title}. Add "channelId": "${c.id}" to channel.json so it can never post anywhere else`); return `${c.snippet.title}, ${c.statistics.subscriberCount} subscribers, ${c.statistics.videoCount} videos`; });
    }
    if (bad) process.exitCode = 1;
  },
  async auth() {
    const { config } = loadProject(home);
    await authorize(config);
    const c = await new YouTube({ ...config, channelId: undefined }).channel();
    console.log(`Connected to ${c.snippet.title} (${c.id}).`);
    if (config.channelId && config.channelId !== c.id) throw new Error(`channel.json expects ${config.channelId}. Run "yta auth" again and choose that channel.`);
  },
  async capture() { const p = loadProject(home); console.log((await site(p, film(p, arg), { fresh: true })).file); },
  async render() {
    const p = loadProject(home), s = openState(home);
    const list = arg && arg !== 'all' ? p.specs.filter((x) => x.id === arg) : p.specs.filter((x) => !s.posts.some((q) => q.id === x.id) && !fs.existsSync(rendered(p, x)));
    if (!list.length) throw new Error(arg && arg !== 'all' ? `no spec called ${arg}` : 'everything is rendered');
    for (const x of list) {
      const t = Date.now();
      const r = await render(p, x);
      console.log(`${x.id}: ${r.out}${r.seconds ? `, ${r.seconds.toFixed(1)} s long` : ''}, made in ${Math.round((Date.now() - t) / 1000)} s`);
      for (const c of r.chapters ?? []) console.log(`  ${Math.floor(c.at / 60)}:${String(Math.floor(c.at % 60)).padStart(2, '0')} ${c.title}`);
    }
  },
  lint() {
    const p = loadProject(home), s = openState(home);
    for (const x of p.specs.filter((x) => !s.posts.some((q) => q.id === x.id))) {
      const file = rendered(p, x);
      const r = lint(p, x, { posts: s.posts, info: fs.existsSync(file) ? probe(file) : undefined });
      console.log(`${r.ok ? 'ok   ' : 'FIX  '} ${x.id}`);
      for (const e of r.errors) console.log(`        ${e}`);
      for (const w of r.warnings) console.log(`        (advice) ${w}`);
      if (!r.ok) process.exitCode = 1;
    }
  },
  async plan() {
    const p = loadProject(home), s = openState(home);
    p.config.leadHours = Number(o.days ?? 14) * 24;
    const posts = structuredClone(s.posts);
    for (const x of posts.filter((x) => x.status === 'scheduled')) console.log(`${when(x.slot, p.config.timezone)}  ${x.kind.padEnd(5)}  ${x.title}  (uploaded) ${x.url}`);
    const open = dueSlots(p, posts).length;
    const r = await run(p, { posts }, null, { dry: true });
    for (const x of posts.slice(s.posts.length)) console.log(`${when(x.slot, p.config.timezone)}  ${x.kind.padEnd(5)}  ${x.title}${fs.existsSync(rendered(p, p.specs.find((q) => q.id === x.id))) ? '' : '  (not rendered yet)'}`);
    for (const x of r.skipped) console.log(`EMPTY  ${x}`);
    if (!open) console.log('Nothing is due in this window.');
  },
  async run() {
    const p = loadProject(home), s = openState(home);
    if (o.dry) { const r = await run(p, { posts: structuredClone(s.posts) }, null, { dry: true }); return console.log([...r.posted, ...r.skipped].join('\n') || 'Nothing due.'); }
    const unlock = lock(home);
    let r;
    try { r = await run(p, s, new YouTube(p.config), { render }); } catch (e) { r = { posted: [], fixed: [], skipped: [], problems: [e.message] }; } finally { unlock(); }
    const text = [...r.posted.map((x) => `Posted: ${x}`), ...r.fixed.map((x) => `Fixed: ${x}`), ...r.skipped.map((x) => `Empty slot: ${x}`), ...r.problems.map((x) => `Problem: ${x}`)].join('\n');
    if (text) notify(p.config, `${p.config.product.name} on YouTube\n${text}`, r.problems.length || r.skipped.length ? 'problem' : 'info'); else console.log('Nothing due.');
    if (r.problems.length) process.exitCode = 1;
  },
  async sync() {
    const p = loadProject(home), s = openState(home);
    const vids = await new YouTube(p.config).uploads();
    let n = 0;
    for (const v of vids) {
      if (s.posts.some((x) => x.videoId === v.id)) continue;
      const t = v.contentDetails.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/).slice(1).reduce((a, x) => a * 60 + Number(x ?? 0), 0);
      s.put({ id: `yt-${v.id}`, imported: true, kind: 'long', seconds: t, videoId: v.id, url: `https://youtu.be/${v.id}`, title: v.snippet.title, description: v.snippet.description, slot: v.snippet.publishedAt, status: v.status.privacyStatus === 'public' ? 'published' : v.status.privacyStatus });
      n++;
    }
    console.log(`${vids.length} videos on the channel, ${n} new to this project.`);
  },
  async report() { const p = loadProject(home); const r = await buildReport(p, openState(home), new YouTube(p.config), Number(o.days ?? 28)); console.log(o.json ? JSON.stringify(r.data, null, 2) : r.text); },
  async optimize() {
    const p = loadProject(home), c = p.config.channel;
    if (!c) throw new Error('channel.json has no "channel" section');
    const yt = new YouTube(p.config), now = (await yt.channel()).brandingSettings.channel;
    const want = Object.fromEntries(Object.entries({ description: c.description, keywords: c.keywords?.map((k) => (/\s/.test(k) ? `"${k}"` : k)).join(' '), unsubscribedTrailer: c.trailer, country: c.country }).filter(([k, v]) => v && v !== now[k]));
    for (const [k, v] of Object.entries(want)) console.log(`${k}:\n  now:  ${(now[k] ?? '(empty)').replace(/\n/g, '\n        ')}\n  new:  ${v.replace(/\n/g, '\n        ')}`);
    if (!Object.keys(want).length) return console.log('The channel already matches channel.json.');
    if (!o.apply) return console.log('\nNothing changed. Add --apply to save this.');
    await yt.updateBranding(want);
    console.log('Saved.');
  },
  'install-timer'() {
    const at = (o.at ?? '09:00,15:00').split(','), { config } = loadProject(home), dir = path.join(os.homedir(), '.config/systemd/user');
    fs.mkdirSync(dir, { recursive: true });
    const fill = (f) => fs.readFileSync(path.join(root, 'templates', f), 'utf8').replaceAll('{{NODE}}', process.execPath).replaceAll('{{YTA}}', fileURLToPath(import.meta.url)).replaceAll('{{HOME}}', home).replaceAll('{{AT}}', at.join(' and ')).replaceAll('{{TIMES}}', at.map((t) => `OnCalendar=*-*-* ${t}:00 ${config.timezone}`).join('\n')).replaceAll('{{TZ}}', config.timezone).replaceAll('{{PATH}}', `${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`);
    for (const f of ['youtube-daily.service', 'youtube-daily.timer']) fs.writeFileSync(path.join(dir, f), fill(f));
    execFileSync('systemctl', ['--user', 'daemon-reload']);
    execFileSync('systemctl', ['--user', 'enable', '--now', 'youtube-daily.timer'], { stdio: 'inherit' });
    console.log(`Runs every day at ${at.join(' and ')} ${config.timezone}. So it keeps running after you log out: loginctl enable-linger`);
  },
};

try {
  if (o.help || !cmd || cmd === 'help') console.log(HELP);
  else if (!commands[cmd]) throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  else await commands[cmd]();
} catch (e) { console.error(e.message); process.exitCode = 1; }
