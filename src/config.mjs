// Loads a project folder: channel.json (settings), library.json (your source films) and specs/*.json (videos to make).
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULTS = {
  timezone: 'UTC',
  // Two long videos and three Shorts a week. GUIDELINES.md explains why this and not "post daily".
  calendar: [
    { day: 'mon', time: '13:00', kind: 'short' },
    { day: 'tue', time: '13:00', kind: 'long' },
    { day: 'wed', time: '13:00', kind: 'short' },
    { day: 'fri', time: '13:00', kind: 'long' },
    { day: 'sat', time: '13:00', kind: 'short' },
  ],
  leadHours: 36,
  rules: {
    shortSubjectCooldownDays: 10, // the same product film isn't cut into another Short sooner than this
    longSubjectCooldownDays: 21,
    maxShortSeconds: 58, // claimed Shorts over 60 s are blocked worldwide
    maxSimilarity: 0.6, // description overlap with any recent post, 0..1
  },
  brand: { paper: '#f7f6f2', ink: '#111111', accent: '#ffd335', onAccent: '#111111', font: 'Inter, "Helvetica Neue", Arial, sans-serif' },
  voice: { engine: 'none', name: 'am_michael', pronounce: {} },
  utm: { source: 'youtube', medium: 'video' },
  playlists: {},
  categoryId: '28',
  language: 'en',
};

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`${file} is missing. Run "yta init" to create a project.`);
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
};

const merge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && !Array.isArray(a[k]) ? merge(a[k], v) : v;
  return out;
};

export function loadProject(dir) {
  const home = path.resolve(dir);
  const config = merge(DEFAULTS, readJson(path.join(home, 'channel.json')));
  for (const key of ['name', 'url']) if (!config.product?.[key]) throw new Error(`channel.json: product.${key} is required`);
  const library = readJson(path.join(home, 'library.json')).films ?? [];
  const specDir = path.join(home, 'specs');
  const specs = (fs.existsSync(specDir) ? fs.readdirSync(specDir) : [])
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ id: f.slice(0, -5), ...readJson(path.join(specDir, f)) }));
  return { home, config, library, specs };
}

export const film = (project, slug) => {
  const f = project.library.find((x) => x.slug === slug);
  if (!f) throw new Error(`"${slug}" is not in library.json`);
  return { ...f, file: path.resolve(project.home, f.file) };
};

export const outFile = (project, id, ext) => path.join(project.home, 'out', `${id}.${ext}`);

// A link to your site that your analytics can tie to this one video.
export function trackedUrl(config, url, id) {
  const u = new URL(url);
  u.searchParams.set('utm_source', config.utm.source);
  u.searchParams.set('utm_medium', config.utm.medium);
  u.searchParams.set('utm_campaign', id);
  return u.href;
}

// "0:00 Title" lines for the description. YouTube needs at least three, the first at 0:00, each 10 s or longer.
export function chapters(project, id) {
  const file = outFile(project, id, 'chapters.json');
  const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  if (list.length < 3 || list[0].at !== 0 || list.some((c, i) => i && c.at - list[i - 1].at < 10)) return '';
  return list.map((c) => `${Math.floor(c.at / 60)}:${String(Math.floor(c.at % 60)).padStart(2, '0')} ${c.title}`).join('\n');
}

// {link} = tracked product link, {watch} = the film's own page, tracked, {chapters} = timestamps from the render.
// Anything else in braces is a mistake lint catches.
export function fillDescription(project, spec) {
  const f = spec.subject ? project.library.find((x) => x.slug === spec.subject) : undefined;
  const link = trackedUrl(project.config, project.config.product.url, spec.id);
  return String(spec.description ?? '')
    .replaceAll('{chapters}', chapters(project, spec.id))
    .replaceAll('{link}', link)
    .replaceAll('{watch}', f?.watchUrl ? trackedUrl(project.config, f.watchUrl, spec.id) : link);
}
