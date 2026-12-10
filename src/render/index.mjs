import fs from 'node:fs';
import path from 'node:path';
import { renderLong, renderThumb } from './long.mjs';
import { renderShort } from './short.mjs';

// Makes out/<id>.mp4 (and .srt, .jpg). A spec with "file" is already a finished video: only its thumbnail is made.
export async function render(project, spec) {
  fs.mkdirSync(path.join(project.home, 'out'), { recursive: true });
  let r = { out: spec.file };
  if (!spec.file) r = spec.kind === 'short' ? await renderShort(project, spec) : await renderLong(project, spec);
  if (spec.kind === 'long') await renderThumb(project, spec);
  return r;
}
