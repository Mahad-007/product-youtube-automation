// One tall picture of a product's website, for the "from this page" half of a video. Cached in sites/<slug>.png.
import fs from 'node:fs';
import path from 'node:path';
import { capture } from './capture.mjs';
import { probe } from './ff.mjs';

export async function site(project, film, { fresh = false } = {}) {
  const file = film.siteShot ? path.resolve(project.home, film.siteShot) : path.join(project.home, 'sites', `${film.slug}.png`);
  if (!fs.existsSync(file) || (fresh && !film.siteShot)) {
    if (!film.url) throw new Error(`${film.slug} has no url in library.json, so its website can't be shown`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await capture(film.url, file, { max: film.siteHeight ?? 3600 });
  }
  const { width, height } = probe(file);
  return { file, width, height };
}
