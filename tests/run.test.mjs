import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { clip, fakeYouTube, has, long, project, short } from './helpers.mjs';

const g = await fakeYouTube();
Object.assign(process.env, { YTA_API_BASE: g.base, YTA_TOKEN_URL: `${g.base}/token`, YTA_CLIENT_ID: 'c', YTA_CLIENT_SECRET: 's', YTA_REFRESH_TOKEN: 'r' });
const { run } = await import('../src/run.mjs');
const { openState, lock } = await import('../src/state.mjs');
const { YouTube } = await import('../src/youtube.mjs');
test.after(() => g.close());

const skip = has('ffmpeg') ? false : 'needs ffmpeg';
const monday = new Date('2026-12-14T09:00:00Z'); // 4 hours before the Monday Short, 28 before the Tuesday video

function setup() {
  Object.assign(g, { videos: [], calls: [], breakUpload: null, refuse: null, channelId: 'UC_mine', chunks: 0, noThumbs: false });
  const p = project();
  p.specs = [short('s1'), long('l1')];
  clip(path.join(p.home, 'out', 's1.mp4'), { size: '180x320' });
  clip(path.join(p.home, 'out', 'l1.mp4'));
  const state = openState(p.home);
  return { p, state, go: (now = monday, o = {}) => run(p, state, new YouTube(p.config), { now: () => now, ...o }) };
}

test('fills each slot once, as a scheduled video', { skip }, async () => {
  const { state, go } = setup();
  const r = await go();
  assert.equal(r.problems.length, 0, r.problems.join());
  assert.deepEqual(g.videos.map((v) => [v.snippet.title, v.status.privacyStatus, v.status.publishAt]), [['Short s1', 'private', '2026-12-14T13:00:00.000Z'], ['Long l1', 'private', '2026-12-15T13:00:00.000Z']]);
  assert.equal(g.videos[0].status.selfDeclaredMadeForKids, false);
  await go();
  assert.equal(g.videos.length, 2);
  assert.deepEqual(state.posts.map((x) => x.status), ['scheduled', 'scheduled']);
});

test('a dropped connection resumes instead of starting again', { skip }, async () => {
  const { go } = setup();
  g.breakUpload = 'once';
  const r = await go();
  assert.equal(r.problems.length, 0, r.problems.join());
  assert.equal(g.videos.length, 2);
});

test('an upload whose answer got lost is found on the channel, not uploaded twice', { skip, timeout: 200_000 }, async () => {
  const { p, state, go } = setup();
  p.specs = [short('s1')];
  state.put({ id: 's1', kind: 'short', subject: 'demo', slot: '2026-12-14T13:00:00.000Z', title: 'Short s1', description: 'x', status: 'uploading', startedAt: new Date().toISOString() });
  g.videos.push({ id: 'lost', snippet: { title: 'Short s1', publishedAt: new Date().toISOString() }, status: { privacyStatus: 'private', uploadStatus: 'processed' } });
  await go();
  assert.equal(g.videos.length, 1);
  assert.equal(state.posts[0].videoId, 'lost');
});

test('an interrupted upload that never arrived is tried again', { skip }, async () => {
  const { p, state, go } = setup();
  p.specs = [short('s1')];
  state.put({ id: 's1', kind: 'short', subject: 'demo', slot: '2026-12-14T13:00:00.000Z', title: 'Short s1', description: 'x', status: 'uploading', startedAt: new Date().toISOString() });
  await go();
  assert.equal(g.videos.length, 1);
  assert.equal(state.posts[0].status, 'scheduled');
});

test('never posts to another channel', { skip }, async () => {
  const { state, go } = setup();
  g.channelId = 'UC_someone_else';
  const r = await go();
  assert.match(r.problems.join(), /wrong channel/);
  assert.equal(g.videos.length, 0);
  assert.equal(state.posts.length, 0);
});

test('a refused video leaves its slot open and says why', { skip }, async () => {
  const { state, go } = setup();
  g.refuse = 'invalid title';
  const r = await go();
  assert.match(r.problems[0], /invalid title/);
  assert.equal(state.posts.length, 0);
});

test('reports a scheduled video that did not go public', { skip }, async () => {
  const { p, state, go } = setup();
  await go();
  p.specs = [];
  g.videos[0].status.privacyStatus = 'public';
  const r = await go(new Date('2026-12-15T14:00:00Z'));
  assert.equal(state.posts[0].status, 'published');
  assert.match(r.problems.join(), /should be public but is private/);
});

test('an empty queue is reported, and nothing is repeated to fill it', { skip }, async () => {
  const { p, go } = setup();
  p.specs = [];
  const r = await go();
  assert.equal(g.videos.length, 0);
  assert.equal(r.skipped.length, 2);
});

test('a slot missed by a few hours is posted now', { skip }, async () => {
  const { p, go } = setup();
  p.specs = [short('s1')];
  await go(new Date('2026-12-14T16:00:00Z'));
  assert.equal(g.videos[0].status.privacyStatus, 'public');
  assert.equal(g.videos[0].status.publishAt, undefined);
});

test('two runs cannot overlap, and a dead lock is taken over', () => {
  const p = project();
  const free = lock(p.home);
  assert.throws(() => lock(p.home), /another run/);
  free();
  fs.writeFileSync(path.join(p.home, 'state', 'run.lock'), '999999999');
  lock(p.home)();
});

test('an edit keeps the other fields, and drops the language value YouTube refuses', async () => {
  const { p } = setup();
  await new YouTube(p.config).updateVideo({ id: 'v', snippet: { title: 'T', description: 'old', tags: ['a'], categoryId: '22', defaultLanguage: 'en', defaultAudioLanguage: 'und' } }, { description: 'new' });
  assert.deepEqual(g.updated, { id: 'v', snippet: { title: 'T', description: 'new', tags: ['a'], categoryId: '22', defaultLanguage: 'en' } });
});

test('a used-up daily upload limit stops the run, says so, and the next run posts', { skip }, async () => {
  const { state, go } = setup();
  g.refuse = 'The user has exceeded the number of videos they may upload.';
  const r = await go();
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /daily upload limit/);
  assert.equal(state.posts.length, 0);
  g.refuse = null;
  await go();
  assert.equal(g.videos.length, 2);
});

test('a thumbnail YouTube refused is reported and tried again until it works, then left alone', { skip }, async () => {
  const { p, state, go } = setup();
  p.specs = [long('l1')];
  fs.writeFileSync(path.join(p.home, 'out', 'l1.jpg'), 'jpg');
  const sets = () => g.calls.filter((c) => c.includes('thumbnails/set')).length;
  g.noThumbs = true;
  await go();
  assert.deepEqual(state.posts[0].todo, ['thumbnail']);
  assert.match((await go()).problems.join(), /l1: thumbnail failed.*next run tries again/);
  g.noThumbs = false;
  const r = await go();
  assert.match(r.fixed.join(), /thumbnail added to "Long l1"/);
  assert.equal(r.problems.length, 0, r.problems.join());
  assert.equal(sets(), 3);
  await go();
  assert.equal(sets(), 3);
  assert.equal(g.videos.length, 1);
});
