// state/posts.json: one record per video that was uploaded or is being uploaded. Written before and after each upload.
import fs from 'node:fs';
import path from 'node:path';

export function openState(home) {
  const dir = path.join(home, 'state');
  const file = path.join(dir, 'posts.json');
  fs.mkdirSync(dir, { recursive: true });
  const posts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const save = () => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(posts, null, 2) + '\n');
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    posts,
    save,
    put(record) {
      const i = posts.findIndex((p) => p.id === record.id);
      if (i < 0) posts.push(record);
      else posts[i] = { ...posts[i], ...record };
      save();
    },
    drop(id) {
      const i = posts.findIndex((p) => p.id === id);
      if (i >= 0) { posts.splice(i, 1); save(); }
    },
  };
}

// One run at a time. A lock left by a process that no longer exists is taken over.
export function lock(home) {
  const file = path.join(home, 'state', 'run.lock');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      return () => fs.rmSync(file, { force: true });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = Number(fs.readFileSync(file, 'utf8'));
      try { process.kill(pid, 0); } catch (x) { if (x.code === 'ESRCH') { fs.rmSync(file, { force: true }); continue; } }
      throw new Error(`another run is going (pid ${pid})`);
    }
  }
  throw new Error('could not take the lock');
}
