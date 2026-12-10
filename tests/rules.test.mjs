import assert from 'node:assert/strict';
import test from 'node:test';
import { slots } from '../src/calendar.mjs';
import { fillDescription } from '../src/config.mjs';
import { schedule, srt } from '../src/render/voice.mjs';
import { lint, pick, similarity } from '../src/rules.mjs';
import { long, project, short } from './helpers.mjs';

const at = (d) => new Date(d);

test('calendar times are local times, in any timezone', () => {
  const [s] = slots([{ day: 'fri', time: '18:00', kind: 'long' }], 'Asia/Karachi', at('2026-12-10T00:00Z'), at('2026-12-12T00:00Z'));
  assert.deepEqual(s, { at: '2026-12-11T13:00:00.000Z', kind: 'long' });
});

test('a slot keeps its local hour when the clocks change', () => {
  const s = slots([{ day: 'sun', time: '18:00', kind: 'long' }], 'America/New_York', at('2026-10-24T00:00Z'), at('2026-11-03T00:00Z'));
  assert.deepEqual(s.map((x) => x.at), ['2026-10-25T22:00:00.000Z', '2026-11-01T23:00:00.000Z']);
});

test('a bad calendar entry is an error, not a silent gap', () => {
  assert.throws(() => slots([{ day: 'friday', time: '18:00', kind: 'long' }], 'UTC', at('2026-12-10'), at('2026-12-12')), /bad calendar/);
});

test('links carry the video id, so a sale can be traced to a video', () => {
  const d = fillDescription(project(), long('a1', { description: '{link} {watch}' }));
  assert.match(d, /^https:\/\/acme\.test\/\?utm_source=youtube&utm_medium=video&utm_campaign=a1 https:\/\/acme\.test\/demo\?utm_source/);
});

test('a product without permission is never posted', () => {
  const p = project();
  assert.match(lint(p, short('x', { subject: 'secret' })).errors.join(), /no permission/);
  p.specs = [short('x', { subject: 'secret' }), short('y')];
  assert.equal(pick(p, [], { at: '2026-12-14T13:00:00.000Z', kind: 'short' }).spec.id, 'y');
});

test('lint catches what YouTube or its policies would punish', () => {
  const p = project(), bad = (s, o) => lint(p, s, o).errors.join(' | ');
  assert.match(bad(short('a', { title: 'x'.repeat(101) })), /allows 100/);
  assert.match(bad(short('a', { title: 'a < b' })), /rejects </);
  assert.match(bad(long('a', { description: 'No link here' })), /tracked/);
  assert.match(bad(long('a', { description: '{link} {oops}' })), /placeholder/);
  assert.match(bad(short('a', { beats: [] })), /at least 3 beats/);
  assert.match(bad(short('a'), { info: { seconds: 61, width: 1080, height: 1920 } }), /limit is 58/);
  assert.match(bad(short('a'), { info: { seconds: 20, width: 1920, height: 1080 } }), /vertical/);
  assert.equal(bad(long('a')), '');
});

test('near-copies are refused', () => {
  const text = 'We turned this website into a launch film using one song and nothing else at all';
  assert.equal(similarity(text, text), 1);
  assert.equal(similarity(text, 'Completely different words about gardening tools and winter soil care'), 0);
  const p = project();
  const posts = [{ id: 'old', title: 'Old', description: text }];
  assert.match(lint(p, short('new', { description: `${text} today` }), { posts }).errors.join(), /the same as old/);
  assert.match(lint(p, short('new', { title: 'old' }), { posts }).errors.join(), /same title/);
});

test('the same product rests between Shorts', () => {
  const p = project();
  p.specs = [short('a'), short('b', { subject: 'other' })];
  const posts = [{ id: 'z', kind: 'short', subject: 'demo', status: 'published', slot: '2026-12-10T13:00:00.000Z', title: 'Z', description: 'zz' }];
  assert.equal(pick(p, posts, { at: '2026-12-14T13:00:00.000Z', kind: 'short' }).spec.id, 'b');
  assert.equal(pick(p, posts, { at: '2026-12-21T13:00:00.000Z', kind: 'short' }).spec.id, 'a');
});

test('spoken lines never overlap', () => {
  const r = schedule([{ at: 0, voice: { seconds: 3 } }, { at: 2, voice: { seconds: 1 } }, { at: 9, voice: { seconds: 1 } }]);
  assert.deepEqual(r.map((x) => x.at), [0, 3.25, 9]);
  assert.equal(srt([{ from: 0, to: 1.5, text: '*Hi* there' }]), '1\n00:00:00,000 --> 00:00:01,500\nHi there\n');
});
