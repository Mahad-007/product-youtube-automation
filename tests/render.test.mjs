import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chromePath } from '../src/render/chrome.mjs';
import { probe } from '../src/render/ff.mjs';
import { render } from '../src/render/index.mjs';
import { clip, has, long, project, short } from './helpers.mjs';

let skip = has('ffmpeg') ? false : 'needs ffmpeg';
try { chromePath(); } catch { skip = 'needs Chrome'; }

test('renders a vertical Short with the website under the film', { skip, timeout: 240_000 }, async () => {
  const p = project();
  clip(path.join(p.home, 'demo.mp4'), { seconds: 4, size: '640x360' });
  fs.writeFileSync(path.join(p.home, 'page.html'), '<body style="margin:0"><h1>Acme</h1><div style="height:3000px;background:linear-gradient(#fd3,#36f)"></div><div style="position:fixed;bottom:0;height:200px;width:100%;background:red">cookies</div>');
  p.config.brand.paper = '#f9d43a';
  p.library[0].url = `file://${p.home}/page.html`;
  const r = await render(p, short('s', { seconds: 4 }));
  const v = probe(r.out);
  assert.deepEqual([v.width, v.height, v.audio], [1080, 1920, true]);
  assert.ok(Math.abs(v.seconds - 5.3) < 0.2, `${v.seconds} s`); // last line at 2 s + 2.5 s reading time + 0.8 s
  const rgb = [...execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', '1', '-i', r.out, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709,format=rgb24,crop=1:1:20:1800', '-f', 'rawvideo', '-'])];
  assert.ok(rgb.every((v, i) => Math.abs(v - [249, 212, 58][i]) <= 3), `brand colour came out as ${rgb}`);
  assert.ok(probe(path.join(p.home, 'sites', 'demo.png')).height > 2900);
});

test('renders a long video from scenes, with a thumbnail and chapters', { skip, timeout: 240_000 }, async () => {
  const p = project();
  clip(path.join(p.home, 'demo.mp4'), { seconds: 4, size: '640x360' });
  const r = await render(p, long('l', { thumb: { text: '*Hi*', at: 1 }, scenes: [{ film: [0, 2], text: 'Film', chapter: 'One' }, { still: 1, text: 'Still', seconds: 1.5 }, { card: 'Card', lines: ['a'], seconds: 1.5, chapter: 'Two' }] }));
  const v = probe(r.out);
  assert.deepEqual([v.width, v.height, v.audio], [1920, 1080, true]);
  assert.ok(Math.abs(v.seconds - 5) < 0.2, `${v.seconds} s`);
  assert.deepEqual(r.chapters.map((c) => [Math.round(c.at * 10) / 10, c.title]), [[0, 'One'], [3.5, 'Two']]);
  assert.deepEqual([probe(path.join(p.home, 'out', 'l.jpg')).width, probe(path.join(p.home, 'out', 'l.jpg')).height], [1280, 720]);
});

test('a thumbnail with a person needs that person, and renders at 1280x720', { skip, timeout: 120_000 }, async () => {
  const { renderThumb } = await import('../src/render/long.mjs');
  const p = project();
  p.library[0].file = clip(path.join(p.home, 'demo.mp4'));
  const spec = long('t1', { thumb: { text: 'One.\n*Two.*', person: 'me', at: 0.5, crop: [0, 0, 0.5, 0.5] } });
  await assert.rejects(renderThumb(p, spec), /not in channel.json/);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=300x600', '-frames:v', '1', path.join(p.home, 'me.png')]);
  p.config.people = { me: { file: 'me.png', head: [0, 0.3], center: 0.5 } };
  const info = probe(await renderThumb(p, spec));
  assert.deepEqual([info.width, info.height], [1280, 720]);
});

test('a silent screen recording plays over the film\'s own sound', { skip, timeout: 240_000 }, async () => {
  const p = project();
  clip(path.join(p.home, 'demo.mp4'));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-pix_fmt', 'yuv420p', path.join(p.home, 'silent.mp4')]);
  const r = await render(p, long('c1', { scenes: [{ clip: 'silent.mp4', film: [0, 2], text: 'A screen recording' }] }));
  const v = probe(r.out);
  assert.ok(v.audio && Math.abs(v.seconds - 2) < 0.3, `${v.seconds} s, audio ${v.audio}`);
});

test('a person thumbnail can take its frame from another recording', { skip, timeout: 120_000 }, async () => {
  const { renderThumb } = await import('../src/render/long.mjs');
  const p = project();
  const color = (c, f) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${c}:s=640x360:d=2`, '-pix_fmt', 'yuv420p', path.join(p.home, f)]);
  color('blue', 'demo.mp4'); color('lime', 'try.mp4');
  p.library[0].file = path.join(p.home, 'demo.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=300x600', '-frames:v', '1', path.join(p.home, 'me.png')]);
  p.config.people = { me: { file: 'me.png', head: [0, 0.3], center: 0.5 } };
  const jpg = await renderThumb(p, long('t2', { thumb: { text: 'A', person: 'me', at: 0.5, clip: 'try.mp4' } }));
  const [r, g, b] = [...execFileSync('ffmpeg', ['-loglevel', 'error', '-i', jpg, '-vf', 'crop=1:1:380:560,format=rgb24', '-f', 'rawvideo', '-'])];
  assert.ok(g > 180 && r < 80 && b < 80, `expected the clip's green, got ${[r, g, b]}`);
});

test('a how-to video can show prompts, pictures and other recordings', { skip, timeout: 240_000 }, async () => {
  const p = project();
  clip(path.join(p.home, 'demo.mp4'));
  clip(path.join(p.home, 'try1.mp4'), { size: '640x360' });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=800x1200', '-frames:v', '1', path.join(p.home, 'shot.png')]);
  const r = await render(p, long('h1', { scenes: [{ code: 'Make a *10 second* film.\nOne idea only.', text: 'The prompt', seconds: 2 }, { clip: 'try1.mp4', film: [0, 2], text: 'First try' }, { image: 'shot.png', text: 'The result', seconds: 2 }] }));
  assert.ok(Math.abs(probe(r.out).seconds - 6) < 0.3);
});
