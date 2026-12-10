// A 9:16 Short that keeps the whole 16:9 film on screen: the film on top, what it was made from below, and timed lines
// that say something about it. layout "split" shows the website; "solo" gives the space to the words.
import fs from 'node:fs';
import path from 'node:path';
import { film as filmOf, outFile } from '../config.mjs';
import { esc, page, paint, rich } from './chrome.mjs';
import { AUDIO, HD, PICTURE, VIDEO, ffmpeg, probe } from './ff.mjs';
import { site } from './site.mjs';
import { schedule, speak, srt } from './voice.mjs';

const W = 1080, H = 1920, X = 44, FW = 984, FH = 554;

export async function renderShort(project, spec) {
  const { brand, product, rules } = project.config;
  const f = filmOf(project, spec.subject);
  const split = (spec.layout ?? 'split') === 'split';
  const tmp = path.join(project.home, 'out', `.${spec.id}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  const spoken = [];
  for (const b of spec.beats) spoken.push({ ...b, voice: await speak(project, b.say) });
  const beats = schedule(spoken);
  const from = spec.from ?? 0;
  const src = probe(f.file);
  const talk = Math.max(0, ...beats.map((b) => b.at + (b.voice?.seconds ?? 2.5))) + 0.8;
  const seconds = Math.min(Math.max(spec.seconds ?? 0, talk), rules.maxShortSeconds);
  if (talk > rules.maxShortSeconds) throw new Error(`the narration runs ${talk.toFixed(1)} s, over the ${rules.maxShortSeconds} s limit`);
  // Keep clear of the Shorts interface: the title and buttons cover about the bottom 340 px.
  const y = split ? { film: 380, text: 972, site: 1180 } : { film: 560, text: 1180 };
  const siteH = 400;
  const domain = f.url ? new URL(f.url).host.replace(/^www\./, '') : '';
  await paint(page(brand, W, H, `body{background:var(--paper)}
    .hook{left:${X}px;right:${X}px;top:${split ? 96 : 190}px;height:${split ? 250 : 330}px;display:flex;align-items:flex-end;font-size:${spec.hook.length > 44 ? 72 : 84}px;line-height:1.04;font-weight:800;letter-spacing:-.035em;text-wrap:balance}
    .film{left:${X - 4}px;top:${y.film - 4}px;width:${FW + 8}px;height:${FH + 8}px}
    .site{left:${X - 4}px;top:${(y.site ?? 0) - 56}px;width:${FW + 8}px;height:${siteH + 60}px}
    .bar{height:52px;border-bottom:4px solid var(--ink);display:flex;align-items:center;gap:10px;padding:0 18px;font-size:26px;font-weight:600;background:var(--paper)}
    .bar i{width:16px;height:16px;border:3px solid var(--ink);border-radius:50%}.bar b{margin-left:12px;font-weight:600}
  `, `<div class="abs hook"><span>${rich(spec.hook)}</span></div><div class="abs frame film"></div>${split ? `<div class="abs frame site"><div class="bar"><i></i><i></i><i></i><b>${esc(domain)}</b></div></div>` : ''}`), path.join(tmp, 'bg.png'), W, H);

  const inputs = ['-loop', '1', '-framerate', '60', '-i', path.join(tmp, 'bg.png'), '-ss', from, '-t', Math.min(seconds, src.seconds - from), '-i', f.file];
  const filters = [`[1:v]scale=${FW}:${FH}:flags=lanczos,fps=60,tpad=stop_mode=clone:stop_duration=60,setsar=1[film]`, `[0:v]${PICTURE}[bg]`, `[bg][film]overlay=${X}:${y.film}[v0]`];
  let n = 2, last = 'v0';
  if (split) {
    const s = await site(project, f);
    const scaled = Math.round((s.height * FW) / s.width);
    const travel = Math.max(0, Math.min(scaled - siteH, siteH * 3.2));
    inputs.push('-loop', '1', '-framerate', '60', '-i', s.file);
    filters.push(`[${n}:v]scale=${FW}:-2:flags=lanczos:${HD},format=yuv420p,crop=${FW}:${siteH}:0:'${travel}*(0.5-0.5*cos(PI*min(1,max(0,(t-1)/${(seconds - 2).toFixed(2)}))))',setsar=1[site]`, `[${last}][site]overlay=${X}:${y.site}[v1]`);
    last = 'v1';
    n++;
  }
  for (const [i, b] of beats.entries()) {
    const png = path.join(tmp, `b${i}.png`);
    const h = split ? 140 : 360;
    await paint(page(brand, W, H, `div{position:absolute;left:${X}px;top:${y.text}px;width:${FW}px;height:${h}px;display:flex;align-items:${split ? 'center' : 'flex-start'};font-size:${split ? (b.text.length > 62 ? 40 : 48) : 64}px;line-height:1.14;font-weight:700;letter-spacing:-.025em;text-wrap:balance}`, `<div><span>${rich(b.text)}</span></div>`), png, W, H); // a full canvas: Chrome refuses very short windows
    const end = beats[i + 1]?.at ?? seconds;
    inputs.push('-loop', '1', '-framerate', '60', '-i', png);
    filters.push(`[${n}:v]${PICTURE}[p${i}]`, `[${last}][p${i}]overlay=0:0:enable='between(t,${b.at.toFixed(3)},${(end - 0.001).toFixed(3)})'[t${i}]`);
    last = `t${i}`;
    n++;
  }

  const voices = beats.filter((b) => b.voice);
  const music = voices.length ? (spec.musicGain ?? 0.32) : 1;
  const mix = [];
  if (src.audio) { filters.push(`[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${music},apad[m]`); mix.push('[m]'); }
  for (const [i, b] of voices.entries()) {
    inputs.push('-i', b.voice.file);
    filters.push(`[${n}:a]adelay=${Math.round(b.at * 1000)}:all=1[s${i}]`);
    mix.push(`[s${i}]`);
    n++;
  }
  const audio = mix.length ? [`${mix.join('')}amix=inputs=${mix.length}:normalize=0:duration=longest,loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=out:st=${(seconds - 0.6).toFixed(2)}:d=0.6[a]`] : [];
  const out = outFile(project, spec.id, 'mp4');
  await ffmpeg([...inputs, '-filter_complex', [...filters, ...audio].join(';'), '-map', `[${last}]`, ...(audio.length ? ['-map', '[a]'] : []), '-t', seconds.toFixed(3), ...VIDEO, ...AUDIO, '-movflags', '+faststart', out]);
  if (voices.length) fs.writeFileSync(outFile(project, spec.id, 'srt'), srt(voices.map((b) => ({ from: b.at, to: b.at + b.voice.seconds, text: b.say }))));
  fs.rmSync(tmp, { recursive: true, force: true });
  return { out, seconds, product: product.name };
}
