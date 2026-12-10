# For coding agents

- **Setting this up for someone:** follow `skills/youtube-automation/SKILL.md`.
- **Changing the code:** plain JavaScript modules, Node 22+, no npm dependencies. `bin/yta.mjs` is the command line,
  `src/run.mjs` the daily job, `src/rules.mjs` the checks, `src/youtube.mjs` the API, `src/render/` the videos.
- Run `npm test` before you finish. It needs ffmpeg and Chrome but no YouTube account: `tests/helpers.mjs` has a stand-in
  for Google's servers.
- An upload can't be taken back quietly. Any change to `run.mjs` or `state.mjs` needs a test for what happens when the
  connection drops halfway.
- A new rule in `GUIDELINES.md` needs a source and a rating.
