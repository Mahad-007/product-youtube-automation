// Narration. engine: "none", "kokoro" (free, local, Apache 2.0: npm i kokoro-js in the project) or "command" (any TTS
// you like: voice.command gets the text on stdin and writes a WAV to $OUT). Lines are cached by their text.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ffmpeg, probe } from './ff.mjs';

let tts;
async function kokoro(home) {
  if (tts) return tts;
  let mod;
  try { mod = await import(pathToFileURL(createRequire(path.join(home, 'x.js')).resolve('kokoro-js')).href); }
  catch { throw new Error('voice.engine is "kokoro" but kokoro-js isn\'t installed. Run "npm install kokoro-js" in the project folder.'); }
  return (tts = await mod.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' }));
}

export async function speak(project, text) {
  const { voice } = project.config;
  if (!text || voice.engine === 'none') return null;
  let say = text.replace(/\*/g, '');
  for (const [word, sound] of Object.entries(voice.pronounce)) say = say.replaceAll(word, sound);
  const dir = path.join(project.home, 'out', '.voice');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${crypto.createHash('sha1').update(JSON.stringify([voice.engine, voice.name, voice.command, say])).digest('hex')}.wav`);
  if (!fs.existsSync(file)) {
    const raw = `${file}.raw.wav`;
    if (voice.engine === 'kokoro') fs.writeFileSync(raw, Buffer.from((await (await kokoro(project.home)).generate(say, { voice: voice.name })).toWav()));
    else if (voice.engine === 'command') execFileSync('/bin/sh', ['-c', voice.command], { input: say, env: { ...process.env, OUT: raw }, timeout: 120_000 });
    else throw new Error(`unknown voice.engine "${voice.engine}"`);
    // trim the silence at both ends and level every line the same
    const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03';
    await ffmpeg(['-i', raw, '-af', `${trim},areverse,${trim},areverse,loudnorm=I=-16:TP=-1.5:LRA=7`, '-ar', '48000', '-ac', '2', file]);
    fs.rmSync(raw, { force: true });
  }
  return { file, seconds: probe(file).seconds };
}

// Places lines one after another: each starts at its own time, or once the line before has finished.
export function schedule(items, gap = 0.25) {
  let free = 0;
  return items.map((x) => {
    const at = Math.max(x.at ?? 0, x.voice ? free : 0);
    if (x.voice) free = at + x.voice.seconds + gap;
    return { ...x, at };
  });
}

const stamp = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
export function srt(lines) {
  return lines.map((l, i) => `${i + 1}\n${stamp(l.from)} --> ${stamp(l.to)}\n${l.text.replace(/\*/g, '').replace(/\n/g, ' ')}\n`).join('\n');
}
