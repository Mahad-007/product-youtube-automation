// A full-page picture of a live website, over Chrome's own debugging protocol (no driver). It uses a normal window so
// full-height sections keep their size, scrolls so lazy parts load, and hides pop-ups, cookie bars and chat buttons.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromePath, discard } from './chrome.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SCROLL = `(async () => {
  const step = innerHeight * 0.7, max = Math.min(document.documentElement.scrollHeight, MAX);
  for (let y = 0; y < max; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 350)); }
  scrollTo(0, 0); await new Promise((r) => setTimeout(r, 700));
})()`;
const CLEAN = `(() => {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  for (const e of document.querySelectorAll('body *')) {
    const s = getComputedStyle(e);
    if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    if (s.position === 'sticky') { e.style.setProperty('position', 'relative', 'important'); e.style.setProperty('top', 'auto', 'important'); continue; }
    const r = e.getBoundingClientRect();
    const header = r.top <= 24 && r.height < 160 && r.width > innerWidth * 0.5 && !/cookie|consent/i.test(e.className + e.id);
    const background = Number(s.zIndex) < 0 || s.pointerEvents === 'none' && r.height >= innerHeight && !e.innerText?.trim();
    if (header) { e.style.setProperty('position', 'absolute', 'important'); e.style.width = r.width + 'px'; }
    else if (!background) e.style.setProperty('display', 'none', 'important');
  }
  for (const e of [document.documentElement, document.body, ...document.body.children]) { e.style.setProperty('overflow', 'visible', 'important'); e.style.filter = 'none'; }
  return document.documentElement.scrollHeight;
})()`;

export async function capture(url, out, { width = 1440, height = 900, max = 3600 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'yta-site-'));
  const chrome = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=0', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !(fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('\n')); i++) await sleep(100);
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not talk to Chrome')); });
    let id = 0;
    const waiting = new Map();
    let loaded;
    const load = new Promise((r) => (loaded = r));
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method === 'Page.loadEventFired') loaded();
      const w = waiting.get(d.id);
      if (w) { waiting.delete(d.id); d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); }
    };
    const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => waiting.delete(id) && no(new Error(`${method} timed out`)), 60_000).unref(); });
    const js = async (expression, tries = 3) => {
      try { return (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value; }
      catch (e) { if (tries > 1 && /navigated|context/i.test(e.message)) { await sleep(4000); return js(expression, tries - 1); } throw e; } // the site reloaded itself
    };
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const nav = await send('Page.navigate', { url });
    if (nav.errorText) throw new Error(`${url} didn't load: ${nav.errorText}`);
    await Promise.race([load, sleep(30_000)]);
    await sleep(2500);
    await js(SCROLL.replace('MAX', String(max)));
    const full = await js(CLEAN);
    await sleep(400);
    const h = Math.min(Math.max(full ?? height, height), max);
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: h, scale: 1 } });
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    return out;
  } finally {
    const gone = chrome.exitCode !== null ? Promise.resolve() : new Promise((r) => chrome.once('exit', r));
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 1e6, method: 'Browser.close' }));
    await Promise.race([gone, sleep(5000)]);
    ws?.close();
    chrome.kill('SIGKILL');
    await discard(profile);
  }
}
