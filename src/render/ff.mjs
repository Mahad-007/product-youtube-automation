import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

export async function ffmpeg(args) {
  try { await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args.map(String)], { maxBuffer: 1 << 26 }); }
  catch (e) { throw new Error(`ffmpeg: ${(e.stderr || e.message).trim().split('\n').slice(-4).join(' / ')}`); }
}
export function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' }));
  const v = j.streams.find((s) => s.codec_type === 'video') ?? {};
  return { seconds: Number(j.format.duration), width: v.width, height: v.height, audio: j.streams.some((s) => s.codec_type === 'audio') };
}
export const VIDEO = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', '60', '-video_track_timescale', '60000'];
export const AUDIO = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
// Pictures are RGB. Without this ffmpeg converts them with the old SD formula and brand colours shift.
export const HD = 'out_color_matrix=bt709:out_range=tv';
export const PICTURE = `scale=${HD},format=yuva420p`;
