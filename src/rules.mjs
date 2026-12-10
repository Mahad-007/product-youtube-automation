// The guidelines that can be checked by a machine. A video that breaks one is never uploaded.
import { fillDescription } from './config.mjs';

const words = (s) => s.toLowerCase().replace(/https?:\/\/\S+/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? [];
const grams = (s) => {
  const w = words(s);
  return new Set(w.slice(0, -2).map((_, i) => w.slice(i, i + 3).join(' ')));
};
export function similarity(a, b) {
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let same = 0;
  for (const g of A) if (B.has(g)) same++;
  return same / Math.min(A.size, B.size);
}

// info: { seconds, width, height } of the rendered file, when it exists
export function lint(project, spec, { posts = [], info } = {}) {
  const { config } = project;
  const errors = [], warnings = [];
  const title = spec.title ?? '';
  const description = fillDescription(project, spec);
  const f = spec.subject ? project.library.find((x) => x.slug === spec.subject) : undefined;

  if (!['short', 'long'].includes(spec.kind)) errors.push('kind must be "short" or "long"');
  if (!title) errors.push('no title');
  if (title.length > 100) errors.push(`title is ${title.length} characters; YouTube allows 100`);
  else if (title.length > 70) warnings.push(`title is ${title.length} characters; search results cut it at about 70`);
  if (/[<>]/.test(title + description)) errors.push('YouTube rejects < and > in titles and descriptions');
  if (Buffer.byteLength(description) > 5000) errors.push('description is over 5,000 bytes');
  if (/\{[^}]*\}|\bTODO\b|lorem ipsum/i.test(title + description)) errors.push('unfilled placeholder in the title or description');
  if ((spec.tags ?? []).join(',').length > 480) errors.push('tags are over 500 characters');
  if (spec.subject && !f) errors.push(`subject "${spec.subject}" is not in library.json`);
  if (f && f.publish !== true) errors.push(`"${spec.subject}" has no permission to be published (publish is not true in library.json)`);
  if (f?.avoid?.includes(spec.kind)) errors.push(`library.json says not to use "${spec.subject}" for a ${spec.kind}`);

  if (spec.kind === 'long' && !description.split('\n').slice(0, 4).join('\n').includes('utm_campaign=')) errors.push('a long video needs a tracked {link} or {watch} in its first 4 description lines (the only lines shown before "more")');
  if (spec.kind === 'short') {
    if (/https?:\/\//.test(description)) warnings.push("links in a Short's description aren't clickable");
    if (!spec.file && (spec.beats ?? []).length < 3) errors.push('a Short needs at least 3 beats: something new said about the film, not a bare clip');
  }
  if (info && spec.kind === 'short') {
    if (info.seconds > config.rules.maxShortSeconds) errors.push(`Short is ${info.seconds.toFixed(1)} s; the limit is ${config.rules.maxShortSeconds} s`);
    if (info.width > info.height) errors.push('a Short must be vertical or square');
  }
  if (info && spec.kind === 'long' && info.height >= info.width && info.seconds <= 180) errors.push('a vertical video of 3 minutes or less becomes a Short');

  for (const p of posts) {
    if (p.id === spec.id) continue;
    if (p.title?.trim().toLowerCase() === title.trim().toLowerCase()) errors.push(`same title as ${p.id}`);
    const s = similarity(description, p.description ?? '');
    if (s > config.rules.maxSimilarity) errors.push(`description is ${Math.round(s * 100)}% the same as ${p.id}`);
  }
  return { ok: !errors.length, errors, warnings };
}

const DONE = new Set(['scheduled', 'published', 'uploading']);

// The next video for a slot: the first unposted spec of that kind whose subject has rested long enough.
export function pick(project, posts, slot) {
  const { rules } = project.config;
  const used = new Set(posts.map((p) => p.id));
  const why = [];
  for (const spec of project.specs) {
    if (spec.kind !== slot.kind || used.has(spec.id) || spec.draft) continue;
    if (spec.notBefore && slot.at < new Date(spec.notBefore).toISOString()) { why.push(`${spec.id}: not before ${spec.notBefore}`); continue; }
    const rest = (spec.kind === 'short' ? rules.shortSubjectCooldownDays : rules.longSubjectCooldownDays) * 864e5;
    const near = spec.subject && posts.find((p) => DONE.has(p.status) && p.kind === spec.kind && p.subject === spec.subject && Math.abs(new Date(slot.at) - new Date(p.slot)) < rest);
    if (near) { why.push(`${spec.id}: ${spec.subject} was used on ${near.slot.slice(0, 10)}`); continue; }
    const r = lint(project, spec, { posts });
    if (!r.ok) { why.push(`${spec.id}: ${r.errors.join('; ')}`); continue; }
    return { spec, why };
  }
  return { spec: null, why };
}
