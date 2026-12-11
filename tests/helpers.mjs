import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function project(extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yta-test-'));
  fs.mkdirSync(path.join(home, 'out'));
  return {
    home,
    config: {
      product: { name: 'Acme', url: 'https://acme.test/' }, timezone: 'UTC', leadHours: 36, categoryId: '28', language: 'en', channelId: 'UC_mine',
      calendar: [{ day: 'mon', time: '13:00', kind: 'short' }, { day: 'tue', time: '13:00', kind: 'long' }],
      rules: { shortSubjectCooldownDays: 10, longSubjectCooldownDays: 21, maxShortSeconds: 58, maxSimilarity: 0.6 },
      brand: { paper: '#fff', ink: '#111', accent: '#fd3', onAccent: '#111', font: 'Arial' }, voice: { engine: 'none', pronounce: {} },
      utm: { source: 'youtube', medium: 'video' }, playlists: {},
    },
    library: [{ slug: 'demo', name: 'Demo', file: 'demo.mp4', publish: true, watchUrl: 'https://acme.test/demo' }, { slug: 'other', name: 'Other', file: 'demo.mp4', publish: true }, { slug: 'secret', name: 'Secret', file: 'demo.mp4' }],
    specs: [],
    ...extra,
  };
}
const beats = [{ at: 0, text: 'a' }, { at: 1, text: 'b' }, { at: 2, text: 'c' }];
export const short = (id, o = {}) => ({ id, kind: 'short', subject: 'demo', title: `Short ${id}`, description: `Only ${id} says this, in its own ${id} words.`, hook: 'Look', beats, ...o });
export const long = (id, o = {}) => ({ id, kind: 'long', subject: 'demo', title: `Long ${id}`, description: `About ${id} in particular.\n{link}`, ...o });

export function clip(file, { seconds = 2, size = '320x180' } = {}) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=60:d=${seconds}`, '-f', 'lavfi', '-i', `sine=440:d=${seconds}`, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file]);
  return file;
}
export const has = (cmd) => { try { execFileSync(cmd, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } };

// A small stand-in for Google's servers. It keeps videos the way YouTube does, and can be told to break.
export async function fakeYouTube() {
  const g = { videos: [], calls: [], channelId: 'UC_mine', breakUpload: null, chunks: 0 };
  const server = http.createServer((req, res) => {
    const body = [];
    req.on('data', (d) => body.push(d));
    req.on('end', () => {
      const raw = Buffer.concat(body), u = new URL(req.url, 'http://x'), q = u.searchParams;
      g.calls.push(`${req.method} ${u.pathname}`);
      const send = (o, code = 200, h = {}) => res.writeHead(code, { 'content-type': 'application/json', ...h }).end(JSON.stringify(o));
      if (u.pathname === '/token') return send({ access_token: 't', expires_in: 3600 });
      if (u.pathname.endsWith('/v3/channels')) return send({ items: [{ id: g.channelId, snippet: { title: 'Acme' }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU' } }, brandingSettings: { channel: { title: 'Acme', description: 'old' } } }] });
      if (u.pathname.endsWith('/v3/playlistItems') && q.get('playlistId') === 'UU') return send({ items: [...g.videos].reverse().map((v) => ({ contentDetails: { videoId: v.id } })) });
      if (u.pathname === '/youtube/v3/videos' && req.method === 'PUT') { const b = JSON.parse(raw); if (b.snippet.defaultAudioLanguage === 'und') return send({ error: { message: 'invalid metadata' } }, 400); g.updated = b; return send(b); }
      if (u.pathname === '/youtube/v3/videos') return send({ items: g.videos.filter((v) => q.get('id').split(',').includes(v.id)) });
      if (u.pathname === '/upload/youtube/v3/videos') {
        if (g.refuse) return send({ error: { message: g.refuse, errors: [{ reason: 'invalid' }] } }, 400);
        g.pending = JSON.parse(raw); g.got = 0;
        return send({}, 200, { location: `${g.base}/session` });
      }
      if (u.pathname === '/session') {
        const m = req.headers['content-range'].match(/bytes (?:(\d+)-(\d+)|\*)\/(\d+)/);
        if (m[1] !== undefined) {
          g.chunks++;
          if (g.breakUpload === 'once') { g.breakUpload = null; return send({}, 503); }
          if (Number(m[1]) !== g.got) return send({ error: { message: 'wrong offset' } }, 400);
          g.got = Number(m[2]) + 1;
        }
        if (g.got < Number(m[3])) return res.writeHead(308, g.got ? { range: `bytes=0-${g.got - 1}` } : {}).end();
        const v = { id: `vid${g.videos.length + 1}`, snippet: { ...g.pending.snippet, publishedAt: new Date().toISOString() }, status: { uploadStatus: 'uploaded', ...g.pending.status }, statistics: { viewCount: '0' }, contentDetails: { duration: 'PT20S' } };
        g.videos.push(v);
        if (g.breakUpload === 'after') { g.breakUpload = null; return req.socket.destroy(); } // it arrived, but we never hear back
        return send(v);
      }
      if (u.pathname.endsWith('/channels') && req.method === 'PUT') return send({});
      if (u.pathname.endsWith('/thumbnails/set')) return g.noThumbs ? send({ error: { message: 'no permission for custom thumbnails' } }, 403) : send({ items: [{}] });
      return send({ items: [], id: 'x' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  g.base = `http://127.0.0.1:${server.address().port}`;
  g.close = () => { server.closeAllConnections(); server.close(); };
  return g;
}
