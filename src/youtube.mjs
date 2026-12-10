// The official YouTube Data API v3 and Analytics API, with plain fetch. Nothing here touches youtube.com as a browser:
// YouTube's terms forbid automating the website, and the API is the allowed way in.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const SCOPES = ['https://www.googleapis.com/auth/youtube.force-ssl', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
const API = process.env.YTA_API_BASE ?? 'https://www.googleapis.com';
const TOKEN_URL = process.env.YTA_TOKEN_URL ?? 'https://oauth2.googleapis.com/token';
const CHUNK = 8 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const expand = (p) => p.replace(/^~(?=\/)/, os.homedir());
export const credentialsDir = (config) => expand(process.env.YTA_CREDENTIALS ?? config.credentials ?? '~/.config/youtube-automation');

export function loadClient(config) {
  if (process.env.YTA_CLIENT_ID) return { client_id: process.env.YTA_CLIENT_ID, client_secret: process.env.YTA_CLIENT_SECRET };
  const file = path.join(credentialsDir(config), 'oauth-client.json');
  if (!fs.existsSync(file)) throw new Error(`No OAuth client at ${file}. See docs/google-setup.md.`);
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  return j.installed ?? j.web ?? j;
}

// Opens a one-off local page for Google to return to (PKCE + state), and stores the refresh token with mode 0600.
export async function authorize(config, { onUrl = (u) => console.log(`Open this link and approve access:\n\n${u}\n`), timeoutMs = 600_000 } = {}) {
  const client = loadClient(config);
  const verifier = crypto.randomBytes(48).toString('base64url');
  const state = crypto.randomBytes(16).toString('hex');
  const server = http.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const redirect = `http://127.0.0.1:${server.address().port}`;
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent select_account',
    state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`;
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no approval within the time limit')), timeoutMs);
    server.on('request', (req, res) => {
      const q = new URL(req.url, redirect).searchParams;
      if (!q.get('code') && !q.get('error')) return res.writeHead(404).end();
      const ok = q.get('state') === state && q.get('code');
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/plain' }).end(ok ? 'Done. You can close this tab.' : 'Not approved.');
      clearTimeout(timer);
      ok ? resolve(q.get('code')) : reject(new Error(q.get('error') ?? 'state mismatch'));
    });
    onUrl(url);
  }).finally(() => server.close());
  const t = await tokenRequest({ ...client, code, code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code' });
  if (!t.refresh_token) throw new Error('Google sent no refresh token. Remove the app at myaccount.google.com/permissions and try again.');
  const dir = credentialsDir(config);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'credentials.json'), JSON.stringify({ refresh_token: t.refresh_token }), { mode: 0o600 });
}

async function tokenRequest(body) {
  const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google sign-in failed: ${j.error ?? res.status}${j.error === 'invalid_grant' ? '. The login expired or was revoked: run "yta auth" again (and check the app is "In production", not "Testing")' : ''}`);
  return j;
}

export class YouTube {
  constructor(config) { this.config = config; }

  async token() {
    if (this.access && Date.now() < this.expires) return this.access;
    const file = path.join(credentialsDir(this.config), 'credentials.json');
    const refresh = process.env.YTA_REFRESH_TOKEN ?? (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).refresh_token : null);
    if (!refresh) throw new Error('Not signed in to YouTube. Run "yta auth".');
    const t = await tokenRequest({ ...loadClient(this.config), refresh_token: refresh, grant_type: 'refresh_token' });
    this.access = t.access_token;
    this.expires = Date.now() + (t.expires_in - 120) * 1000;
    return this.access;
  }

  // Retries rate limits and server errors only. A failed insert is never retried here, so nothing posts twice.
  async request(url, { method = 'GET', body, headers = {}, raw = false, retry = method === 'GET' } = {}) {
    for (let i = 0; ; i++) {
      const res = await fetch(url, { method, body, headers: { authorization: `Bearer ${await this.token()}`, ...headers } });
      if (res.ok || (raw && res.status === 308)) return raw ? res : res.status === 204 ? {} : res.json();
      const text = await res.text();
      if (retry && i < 4 && (res.status === 429 || res.status >= 500)) { await sleep(1000 * 2 ** i); continue; }
      let msg = text.slice(0, 300), reason;
      try { const e = JSON.parse(text).error; msg = e.message; reason = e.errors?.[0]?.reason; } catch {}
      throw Object.assign(new Error(`YouTube ${method} ${new URL(url).pathname}: ${res.status} ${msg.replace(/<[^>]+>/g, '')}`), { status: res.status, reason });
    }
  }
  get(resource, params) { return this.request(`${API}/youtube/v3/${resource}?${new URLSearchParams(params)}`); }
  send(method, resource, params, body) {
    return this.request(`${API}/youtube/v3/${resource}?${new URLSearchParams(params)}`, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  }

  async channel() {
    if (this.ch) return this.ch;
    const { items } = await this.get('channels', { part: 'snippet,statistics,contentDetails,brandingSettings,status', mine: 'true' });
    if (!items?.length) throw new Error('This Google account has no YouTube channel.');
    const want = this.config.channelId;
    if (want && items[0].id !== want) throw new Error(`Signed in to the wrong channel: ${items[0].snippet.title} (${items[0].id}), but channel.json says ${want}. Nothing was posted.`);
    return (this.ch = items[0]);
  }

  // Everything on the channel, newest first, private and scheduled videos included.
  async uploads(max = 200) {
    const list = (await this.channel()).contentDetails.relatedPlaylists.uploads;
    const ids = [];
    let pageToken = '';
    do {
      const r = await this.get('playlistItems', { part: 'contentDetails', playlistId: list, maxResults: '50', ...(pageToken && { pageToken }) })
        .catch((e) => { if (e.status === 404) return { items: [] }; throw e; }); // a channel with no uploads yet
      ids.push(...r.items.map((x) => x.contentDetails.videoId));
      pageToken = r.nextPageToken;
    } while (pageToken && ids.length < max);
    return this.videos(ids);
  }
  async videos(ids, part = 'snippet,status,statistics,contentDetails,processingDetails') {
    const out = [];
    for (let i = 0; i < ids.length; i += 50) out.push(...(await this.get('videos', { part, id: ids.slice(i, i + 50).join(','), maxResults: '50' })).items);
    return out;
  }

  // Resumable upload. publishAt makes it private until that moment, when YouTube publishes it by itself.
  async upload(file, { title, description, tags = [], publishAt, privacy = 'public', categoryId, language, synthetic = false }, onProgress = () => {}) {
    const size = fs.statSync(file).size;
    const start = await this.request(`${API}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=true`, {
      method: 'POST', raw: true,
      headers: { 'content-type': 'application/json', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) },
      body: JSON.stringify({
        snippet: { title, description, tags, categoryId, defaultLanguage: language, defaultAudioLanguage: language },
        status: { privacyStatus: publishAt ? 'private' : privacy, ...(publishAt && { publishAt }), selfDeclaredMadeForKids: false, containsSyntheticMedia: synthetic, embeddable: true, license: 'youtube' },
      }),
    });
    const session = start.headers.get('location');
    const fd = fs.openSync(file, 'r');
    try {
      let at = 0, fails = 0;
      for (;;) {
        const buf = Buffer.alloc(Math.min(CHUNK, size - at));
        fs.readSync(fd, buf, 0, buf.length, at);
        let res;
        try {
          res = await fetch(session, { method: 'PUT', body: buf, headers: { 'content-range': `bytes ${at}-${at + buf.length - 1}/${size}` } });
          if (res.status >= 500) throw new Error(`server ${res.status}`);
        } catch (e) {
          if (++fails > 6) throw new Error(`upload broke off at ${at} of ${size} bytes: ${e.message}`);
          await sleep(1000 * 2 ** fails);
          res = await fetch(session, { method: 'PUT', headers: { 'content-range': `bytes */${size}` } }); // ask how much arrived
          if (res.status >= 500) continue;
        }
        if (res.status === 308) {
          const range = res.headers.get('range');
          at = range ? Number(range.split('-')[1]) + 1 : 0;
          onProgress(at / size);
          continue;
        }
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(`upload refused: ${res.status} ${body.error?.message ?? ''}`), { status: res.status, reason: body.error?.errors?.[0]?.reason });
        onProgress(1);
        return body;
      }
    } finally { fs.closeSync(fd); }
  }

  thumbnail(videoId, file) {
    return this.request(`${API}/upload/youtube/v3/thumbnails/set?videoId=${videoId}`, { method: 'POST', body: fs.readFileSync(file), headers: { 'content-type': file.endsWith('.png') ? 'image/png' : 'image/jpeg' } });
  }
  captions(videoId, file, language) {
    const b = `yta${crypto.randomBytes(8).toString('hex')}`;
    const meta = JSON.stringify({ snippet: { videoId, language, name: '', isDraft: false } });
    const body = `--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\ncontent-type: application/octet-stream\r\n\r\n${fs.readFileSync(file, 'utf8')}\r\n--${b}--`;
    return this.request(`${API}/upload/youtube/v3/captions?uploadType=multipart&part=snippet`, { method: 'POST', body, headers: { 'content-type': `multipart/related; boundary=${b}` } });
  }

  async playlist(title, description = '') {
    this.lists ??= (await this.get('playlists', { part: 'snippet', mine: 'true', maxResults: '50' })).items;
    let p = this.lists.find((x) => x.snippet.title === title);
    if (!p) this.lists.push((p = await this.send('POST', 'playlists', { part: 'snippet,status' }, { snippet: { title, description }, status: { privacyStatus: 'public' } })));
    return p.id;
  }
  async addToPlaylist(title, videoId, description) {
    const playlistId = await this.playlist(title, description);
    const { items } = await this.get('playlistItems', { part: 'id', playlistId, videoId }).catch(() => ({ items: [] }));
    if (!items.length) await this.send('POST', 'playlistItems', { part: 'snippet' }, { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } });
  }

  // Keeps every field it isn't told to change (the API clears what an update leaves out).
  async updateVideo(video, changes) {
    const s = video.snippet;
    const language = (v) => v && v !== 'und'; // YouTube returns "und" (undetermined) but refuses it in an update
    return this.send('PUT', 'videos', { part: 'snippet' }, {
      id: video.id,
      snippet: { title: s.title, description: s.description, tags: s.tags ?? [], categoryId: s.categoryId, ...(language(s.defaultLanguage) && { defaultLanguage: s.defaultLanguage }), ...(language(s.defaultAudioLanguage) && { defaultAudioLanguage: s.defaultAudioLanguage }), ...changes },
    });
  }
  async updateBranding(changes) {
    const ch = await this.channel();
    const channel = { ...ch.brandingSettings.channel, ...changes };
    delete channel.title; // the name can't be changed here
    return this.send('PUT', 'channels', { part: 'brandingSettings' }, { id: ch.id, brandingSettings: { channel } });
  }

  async analytics(params) {
    const url = `${process.env.YTA_ANALYTICS_BASE ?? 'https://youtubeanalytics.googleapis.com'}/v2/reports?${new URLSearchParams({ ids: 'channel==MINE', ...params })}`;
    const r = await this.request(url);
    const names = r.columnHeaders.map((h) => h.name);
    return (r.rows ?? []).map((row) => Object.fromEntries(row.map((v, i) => [names[i], v])));
  }
}
