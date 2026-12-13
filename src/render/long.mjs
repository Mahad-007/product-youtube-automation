// A 16:9 video built from scenes. Each scene shows one of:
//   { "film": [from, to] }                     the film, full screen
//   { "film": [from, to], "site": [a, b] }     the website (scrolled from a to b, 0..1) next to the film
//   { "site": [a, b] }                         the website in a browser frame
//   { "still": t }                             one frame of the film
//   { "clip": "demo/try1.mp4", "film": [0, 6] } another video instead of the film: a screen recording, a first attempt
//   { "image": "demo/shot.png" }               a picture: a screenshot, a result
//   { "code": "Make a 10 second…" }            a prompt or code, as typed
//   { "card": "Title", "lines": ["…"] }        words
// plus "say" (narration), "text" (a line on screen), "seconds" (minimum length) and "hold".
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { film as filmOf, outFile } from '../config.mjs';
import { esc, page, paint, rich } from './chrome.mjs';
import { AUDIO, HD, PICTURE, VIDEO, ffmpeg, probe } from './ff.mjs';
import { site } from './site.mjs';
import { speak, srt } from './voice.mjs';

const W = 1920, H = 1080;

export async function renderLong(project, spec) {
  const { brand } = project.config;
  const f = filmOf(project, spec.subject);
  const src = probe(f.file);
  const tmp = path.join(project.home, 'out', `.${spec.id}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const parts = [], lines = [];
  let clock = 0;

  for (const [i, s] of spec.scenes.entries()) {
    const own = s.subject ? filmOf(project, s.subject) : f;
    const g = s.clip ? { ...own, file: path.resolve(project.home, s.clip) } : own;
    const voice = await speak(project, s.say);
    const clip = s.film ? s.film[1] - s.film[0] : 0;
    const seconds = Math.max(s.seconds ?? 0, voice ? voice.seconds + (s.hold ?? 0.7) : 0, s.film && !voice ? clip : 0, 1.5);
    const bg = path.join(tmp, `bg${i}.png`), fg = path.join(tmp, `fg${i}.png`), seg = path.join(tmp, `s${i}.mp4`);
    const inputs = [], filters = [];
    let n = 0, last;
    const picture = (file) => { inputs.push('-loop', '1', '-framerate', '60', '-i', file); return n++; };
    const base = async (css, body) => { await paint(page(brand, W, H, `body{background:var(--paper)}${css}`, body), bg, W, H); picture(bg); filters.push(`[0:v]${PICTURE}[bg]`); last = 'bg'; };
    const browser = (x, y, w, h, host) => `<div class="abs frame" style="left:${x - 4}px;top:${y - 56}px;width:${w + 8}px;height:${h + 60}px"><div style="height:52px;border-bottom:4px solid var(--ink);display:flex;align-items:center;padding:0 20px;font-size:24px;font-weight:600;background:var(--paper)">${esc(host)}</div></div>`;
    const put = async (kind, x, y, w, h) => {
      if (kind === 'film') {
        const [a, b] = s.film;
        inputs.push('-ss', a, '-t', Math.max(0.1, b - a), '-i', g.file);
        const slow = Math.min(3, Math.max(1, seconds / (b - a))); // a clip shorter than its narration plays slower, not frozen
        filters.push(`[${n}:v]setpts=${slow.toFixed(4)}*PTS,scale=${w}:${h}:flags=lanczos,fps=60,setsar=1,tpad=stop_mode=clone:stop_duration=120[f]`);
        n++;
      } else {
        const shot = await site(project, g);
        const scaled = Math.round((shot.height * w) / shot.width);
        const [a, b] = s.site.map((v) => Math.round(Math.max(0, scaled - h) * v));
        picture(shot.file);
        filters.push(`[${n - 1}:v]scale=${w}:-2:flags=lanczos:${HD},format=yuv420p,crop=${w}:${h}:0:'${a}+${b - a}*(0.5-0.5*cos(PI*min(1,t/${seconds.toFixed(2)})))',setsar=1[w]`);
      }
      const label = kind === 'film' ? 'f' : 'w';
      filters.push(`[${last}][${label}]overlay=${x}:${y}[o${label}]`);
      last = `o${label}`;
    };
    const host = g.url ? new URL(g.url).host.replace(/^www\./, '') : '';
    const caption = (top, size = 54) => (s.text ? `<div class="abs" style="left:96px;right:96px;top:${top}px;font-size:${size}px;line-height:1.15;font-weight:750;letter-spacing:-.03em;text-wrap:balance">${rich(s.text)}</div>` : '');

    if (s.film && s.site) {
      const w = 840, h = 472, y = 300;
      await base('.l{font-size:30px;font-weight:700;padding:8px 16px}', `${browser(96, y, w, h, host)}<div class="abs frame" style="left:${984 - 4}px;top:${y - 4}px;width:${w + 8}px;height:${h + 8}px"></div><div class="abs tag l" style="left:96px;top:${y + h + 40}px">The website</div><div class="abs tag l" style="left:984px;top:${y + h + 40}px">The film</div>${caption(90, 60)}`);
      await put('site', 96, y, w, h);
      await put('film', 984, y, w, h);
    } else if (s.film) {
      await base('', '');
      await put('film', 0, 0, W, H);
    } else if (s.site) {
      await base('', `${browser(240, 230, 1440, 780, host)}${caption(60, 60)}`);
      await put('site', 240, 230, 1440, 780);
    } else if (s.still !== undefined) {
      await ffmpeg(['-ss', s.still, '-i', g.file, '-frames:v', '1', path.join(tmp, `st${i}.png`)]);
      await base('', `<img class="abs frame" style="left:236px;top:226px;width:1448px;height:818px;object-fit:cover" src="st${i}.png">${caption(60, 60)}`);
    } else if (s.image) {
      const pic = path.resolve(project.home, s.image), i1 = probe(pic), k = Math.min(1600 / i1.width, (s.text ? 800 : 940) / i1.height), w = Math.round(i1.width * k), h = Math.round(i1.height * k);
      await base('', `<img class="abs frame" style="left:${Math.round((W - w) / 2)}px;top:${(s.text ? 220 : 60) + Math.round(((s.text ? 800 : 940) - h) / 2)}px;width:${w}px;height:${h}px" src="${pathToFileURL(pic).href}">${caption(60, 60)}`);
    } else if (s.code !== undefined) {
      const rows = s.code.split('\n'), size = Math.max(24, Math.min(44, Math.floor(700 / (1.5 * rows.reduce((t, l) => t + Math.max(1, Math.ceil(l.length / 62)), 0)))));
      await base(`pre{left:140px;right:140px;top:${s.text ? 230 : 120}px;background:var(--ink);color:var(--paper);border-radius:22px;padding:48px 56px;font:500 ${size}px/1.5 ui-monospace,"DejaVu Sans Mono",Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}`, `<pre class="abs">${rich(s.code)}</pre>${caption(80, 60)}`);
    } else {
      await base('.c{left:140px;right:140px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:44px}h1{font-size:124px;line-height:1;letter-spacing:-.045em;font-weight:850;text-wrap:balance}p{font-size:52px;line-height:1.25;font-weight:600;letter-spacing:-.02em}', `<div class="abs c"><h1>${rich(s.card)}</h1>${(s.lines ?? []).map((l) => `<p>${rich(l)}</p>`).join('')}</div>`);
    }
    if (s.film && !s.site && s.text) { // a line over the full-screen film
      await paint(page(brand, W, H, '.t{left:64px;bottom:60px;max-width:1300px;padding:18px 28px;font-size:46px;line-height:1.15}', `<div class="abs tag t">${rich(s.text)}</div>`), fg, W, H);
      const k = picture(fg);
      filters.push(`[${k}:v]${PICTURE}[fg]`, `[${last}][fg]overlay=0:0[ofg]`);
      last = 'ofg';
    }

    // Sound: the film's own track under every scene, quieter when someone is speaking.
    const bedAt = s.film && !s.clip ? s.film[0] : (clock * 0.999) % Math.max(1, src.seconds - seconds - 1);
    const bedGain = s.film && !voice ? 1 : voice ? 0.16 : 0.45;
    const mix = [];
    const bed = s.clip && !probe(g.file).audio ? own.file : g.file; // a silent recording plays over the film's own music
    if (probe(bed).audio) { inputs.push('-ss', bedAt, '-t', seconds, '-i', bed); filters.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${bedGain},afade=t=in:d=0.12,afade=t=out:st=${Math.max(0, seconds - 0.18).toFixed(2)}:d=0.18,apad[m]`); mix.push('[m]'); n++; }
    else { inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'); mix.push(`[${n}:a]`); n++; }
    if (voice) { inputs.push('-i', voice.file); filters.push(`[${n}:a]adelay=150:all=1[v]`); mix.push('[v]'); lines.push({ from: clock + 0.15, to: clock + 0.15 + voice.seconds, text: s.say }); n++; }
    filters.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:duration=longest[a]`);
    const frames = Math.round(seconds * 60);
    await ffmpeg([...inputs, '-filter_complex', filters.join(';'), '-map', `[${last}]`, '-map', '[a]', '-frames:v', frames, '-t', (frames / 60).toFixed(4), ...VIDEO, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', seg.replace('.mp4', '.mov')]);
    parts.push({ file: seg.replace('.mp4', '.mov'), at: clock, title: s.chapter });
    clock += frames / 60;
  }

  const list = path.join(tmp, 'list.txt');
  fs.writeFileSync(list, parts.map((p) => `file '${p.file}'`).join('\n'));
  const out = outFile(project, spec.id, 'mp4');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', '-af', `loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=out:st=${(clock - 0.5).toFixed(2)}:d=0.5`, ...AUDIO, '-movflags', '+faststart', out]);
  if (lines.length) fs.writeFileSync(outFile(project, spec.id, 'srt'), srt(lines));
  fs.rmSync(tmp, { recursive: true, force: true });
  const marks = parts.filter((p) => p.title).map((p) => ({ at: p.at, title: p.title }));
  fs.writeFileSync(outFile(project, spec.id, 'chapters.json'), JSON.stringify(marks));
  return { out, seconds: clock, chapters: marks };
}

// Big enough to read in a feed, small enough that the longest line stays on one line.
export const thumbSize = (text) => Math.max(56, Math.min(150, Math.floor(480 / (Math.max(...text.replaceAll('*', '').split('\n').map((l) => l.length)) * 0.56))));

// thumb: { "text": "*Website* in.\nFilm out.", "at": 12.5 }
export async function renderThumb(project, spec) {
  if (!spec.thumb) return null;
  const f = filmOf(project, spec.subject);
  const dir = path.join(project.home, 'out');
  if (spec.thumb.person) return personThumb(project, spec, f);
  const still = path.join(dir, `.${spec.id}-still.png`), png = path.join(dir, `.${spec.id}-thumb.png`), jpg = outFile(project, spec.id, 'jpg');
  await ffmpeg(['-ss', spec.thumb.at ?? 1, '-i', spec.file ? path.resolve(project.home, spec.file) : f.file, '-frames:v', '1', still]);
  await paint(page(project.config.brand, 1280, 720, `body{background:var(--accent)}h1{left:56px;top:0;bottom:0;width:520px;display:flex;align-items:center;white-space:nowrap;font-size:${thumbSize(spec.thumb.text)}px;line-height:1.14;letter-spacing:-.05em;font-weight:850;color:var(--on-accent)}mark{background:var(--ink);color:var(--paper)}img{left:560px;top:130px;width:820px;height:461px;object-fit:cover;transform:rotate(-3deg)}`, `<h1 class="abs"><span>${rich(spec.thumb.text)}</span></h1><img class="abs frame" src="${path.basename(still)}">`), png, 1280, 720);
  await ffmpeg(['-i', png, '-q:v', '2', jpg]);
  fs.rmSync(still, { force: true });
  fs.rmSync(png, { force: true });
  return jpg;
}

// thumb: { "text": "Website in.\\n*Film out.*", "person": "smile", "at": 12.5, "crop": [x, y, w, h], "site": true, "background": "dark" }
// A person from channel.json "people" on the right, big words top left, one real object under them: a part of the film
// (crop, as fractions of the frame), optionally with the website before it, or "object": a cut-out picture.
// The bottom right stays free of anything to read, because YouTube puts the video's length there.
async function personThumb(project, spec, f) {
  const t = spec.thumb, dir = path.join(project.home, 'out'), jpg = outFile(project, spec.id, 'jpg');
  const who = project.config.people?.[t.person];
  if (!who) throw new Error(`thumb.person "${t.person}" is not in channel.json "people"`);
  const uri = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  const cut = path.resolve(project.home, who.file), size = probe(cut), still = path.join(dir, `.${spec.id}-still.png`), png = path.join(dir, `.${spec.id}-thumb.png`);
  const scale = 385 / ((who.head[1] - who.head[0]) * size.height), w = size.width * scale, left = 1000 - who.center * w, top = 62 - who.head[0] * size.height * scale;
  const dark = t.background !== 'accent', temp = [still, png];
  let things;
  if (t.object) things = `<img class="abs object" src="${uri(path.resolve(project.home, t.object))}">`;
  else {
    const [x, y, cw, ch] = t.crop ?? [0, 0, 1, 1];
    await ffmpeg(['-ss', t.at ?? 1, '-i', t.clip || spec.file ? path.resolve(project.home, t.clip ?? spec.file) : f.file, '-frames:v', '1', '-vf', `crop=iw*${cw}:ih*${ch}:iw*${x}:ih*${y}`, still]);
    things = `<img class="abs shot ${t.site ? 'after' : 'only'}" src="${uri(still)}">`;
    if (t.site) {
      const web = path.join(dir, `.${spec.id}-site.png`);
      temp.push(web);
      await ffmpeg(['-i', (await site(project, f)).file, '-frames:v', '1', '-vf', 'crop=iw:iw*0.8:0:0', web]);
      things = `<img class="abs shot before" src="${uri(web)}">${things}<svg class="abs arrow" viewBox="0 0 100 70"><path d="M4 26h52V4l40 31-40 31V44H4z"/></svg>`;
    }
  }
  const css = `body{background:${dark ? 'radial-gradient(circle at 78% 40%,color-mix(in srgb,var(--accent) 72%,#c2410c) 0,color-mix(in srgb,var(--accent) 22%,#1a0f06) 34%,#0d0c0a 62%)' : 'var(--accent)'}}
h1{left:48px;top:40px;white-space:nowrap;font-size:${Math.min(156, thumbSize(t.text) * 1.5)}px;line-height:1.13;letter-spacing:-.05em;font-weight:880;color:${dark ? '#fff' : 'var(--on-accent)'}}
mark{background:${dark ? 'var(--accent)' : 'var(--ink)'};color:${dark ? 'var(--on-accent)' : '#fff'}}
.person{left:${left}px;top:${top}px;width:${w}px;filter:contrast(1.06) saturate(1.08) drop-shadow(3px 0 0 #fff) drop-shadow(-3px 0 0 #fff) drop-shadow(0 -3px 0 #fff) drop-shadow(0 0 26px rgba(0,0,0,.45))}
.shot{border:6px solid #fff;border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.5)}
.only{left:44px;top:412px;width:670px;transform:rotate(-3deg)}
.before{left:34px;top:400px;width:330px;transform:rotate(-4deg)}.after{left:398px;top:408px;width:400px;transform:rotate(3deg)}
.arrow{left:312px;top:478px;width:130px;fill:var(--accent);stroke:#111;stroke-width:5;stroke-linejoin:round}
.object{left:330px;top:338px;height:400px;transform:rotate(9deg);filter:drop-shadow(0 0 2px #fff) drop-shadow(0 0 40px rgba(249,212,58,.55))}`;
  await paint(page(project.config.brand, 1280, 720, css, `${things}<img class="abs person" src="${uri(cut)}"><h1 class="abs">${rich(t.text)}</h1>`), png, 1280, 720);
  await ffmpeg(['-i', png, '-q:v', '2', jpg]);
  for (const x of temp) fs.rmSync(x, { force: true });
  return jpg;
}
