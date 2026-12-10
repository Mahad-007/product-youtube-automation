// Screenshots with the Chrome you already have: no browser driver to install.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
const run = promisify(execFile);

// Chrome's helpers can outlive it for a moment and still write here. A leftover temp folder is never worth an error.
export async function discard(dir) {
  try { await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}

let found;
export function chromePath() {
  if (found) return found;
  const names = [process.env.CHROME_PATH, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  for (const n of names) {
    try { execFileSync(n, ['--version'], { stdio: 'ignore' }); return (found = n); } catch {}
  }
  throw new Error('Chrome or Chromium not found. Install it, or set CHROME_PATH.');
}

export async function screenshot(url, out, { width, height, wait = 0 }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'yta-chrome-'));
  try {
    await run(chromePath(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', ...(process.env.CI || process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${profile}`, '--force-device-scale-factor=1', '--default-background-color=00000000', `--window-size=${width},${height}`, ...(wait ? [`--virtual-time-budget=${wait}`] : []), `--screenshot=${out}`, url], { timeout: 90_000 });
  } finally { await discard(profile); }
  if (!fs.existsSync(out)) throw new Error(`Chrome made no picture of ${url}`);
  return out;
}

// HTML to a PNG with a transparent background.
export async function paint(html, out, width, height) {
  const file = `${out}.html`;
  fs.writeFileSync(file, html);
  try { return await screenshot(pathToFileURL(file).href, out, { width, height }); } finally { fs.rmSync(file, { force: true }); }
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// *word* becomes a highlighted word
export const rich = (s) => esc(s).replace(/\*([^*]+)\*/g, '<mark>$1</mark>').replace(/\n/g, '<br>');

export function page(brand, width, height, css, body) {
  const face = brand.fontFile ? `@font-face{font-family:Brand;font-weight:100 900;src:url(data:font/woff2;base64,${fs.readFileSync(brand.fontFile.replace(/^~(?=\/)/, os.homedir())).toString('base64')})}` : '';
  return `<!doctype html><meta charset="utf-8"><style>${face}
*{box-sizing:border-box;margin:0}html,body{width:${width}px;height:${height}px;overflow:hidden}
body{--paper:${brand.paper};--ink:${brand.ink};--accent:${brand.accent};--on-accent:${brand.onAccent};font-family:${brand.fontFile ? 'Brand,' : ''}${brand.font};color:var(--ink);position:relative;-webkit-font-smoothing:antialiased}
mark{background:var(--accent);color:var(--on-accent);padding:0 .14em;margin:0 -.04em;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.abs{position:absolute}.tag{background:var(--ink);color:var(--paper);font-weight:700;letter-spacing:-.01em}
.frame{border:4px solid var(--ink);background:#fff;box-shadow:12px 12px 0 var(--ink)}
${css}</style><body>${body}`;
}
