# Writing a video spec

One JSON file in `specs/` is one video. The file name is its id, its place in the queue and its `utm_campaign`.

## Both kinds

| Field | |
|---|---|
| `kind` | `"short"` or `"long"` |
| `subject` | the `slug` of a film in `library.json` |
| `title`, `description`, `tags` | `{link}` becomes your tracked site link, `{watch}` the film's own page, `{chapters}` the timestamps |
| `file` | a finished video to post as it is (skips rendering) |
| `notBefore` | a date, for launches and embargoes |
| `draft` | `true` keeps it out of the queue |
| `synthetic` | `true` labels realistic AI footage |
| `playlist` | overrides the playlist in `channel.json` |

`*stars*` highlight words on screen. `say` is spoken when a voice is set up, and becomes the captions.

## Shorts

```json
{
  "kind": "short",
  "subject": "demo",
  "layout": "split",
  "from": 0,
  "hook": "The product works in the first *1.4 seconds*",
  "beats": [
    { "at": 0, "text": "No logo. No hello.", "say": "Most launch videos open with a logo. This one doesn't." },
    { "at": 4, "text": "One endpoint. *Done.*", "say": "One link goes into a form, and the form works." },
    { "at": 9, "text": "Open on the *action*", "say": "So open on the action, and save the logo for the end." }
  ]
}
```

`layout: "split"` puts the film over its website. `"solo"` leaves the website out and makes the words bigger. `at` is the
earliest second a line may start; a line waits until the one before it has been spoken.

## Long videos

`scenes` play in order. Each shows one thing:

| Scene | Shows |
|---|---|
| `"film": [from, to]` | the film, full screen |
| `"film": [from, to], "site": [a, b]` | website and film side by side; the site scrolls from `a` to `b` (0 is the top, 1 the bottom) |
| `"site": [a, b]` | the website |
| `"still": 12.5` | one frame |
| `"clip": "demo/try1.mp4", "film": [0, 6]` | another video in place of the film: a screen recording, a first attempt |
| `"image": "demo/shot.png"` | a picture: a screenshot, a result |
| `"code": "Make a 10 second…"` | a prompt or code, as typed (`*stars*` highlight) |
| `"card": "Title", "lines": ["…"]` | words |

Add `say`, `text`, `chapter`, `seconds` (shortest length) or `hold` (seconds to wait after speaking). A scene lasts as long
as its narration, or as long as its clip when nobody is speaking. A clip that is shorter than its narration is slowed down
to fit, up to three times, so pick clips that can take it.

`"thumb": { "text": "Four words.\n*Big ones.*", "at": 12.5 }` makes the thumbnail from a frame of the film.

### A thumbnail with a person

Put a cut-out photo (PNG, transparent background) in your project and describe it in `channel.json`. `head` is where the
hair starts and the chin ends, `center` the middle of the face, all as fractions of the picture:

```json
"people": { "smile": { "file": "people/smile.png", "head": [0.01, 0.22], "center": 0.45 } }
```

Then: `"thumb": { "text": "Website in.\n*Film out.*", "person": "smile", "at": 35, "crop": [0.17, 0.14, 0.67, 0.72], "site": true, "background": "dark" }`.
`crop` picks a part of the film frame (x, y, width, height as fractions), `site` puts the website before it with an arrow,
`"clip": "demo/try3.mp4"` takes the frame from another recording (a screen recording, the final attempt) instead of the film, and `"object": "bottle.png"` shows a cut-out picture instead. `background` is `"dark"` or `"accent"`. Only use photos of
people who agreed to it.

## Narration

In `channel.json`:

- `"voice": { "engine": "none" }`: no narration, captions on screen only.
- `"voice": { "engine": "kokoro", "name": "am_michael" }`: free, runs on your computer. Run `npm install kokoro-js` in
  the project folder first (about 700 MB). The first run downloads the voice model.
- `"voice": { "engine": "command", "command": "my-tts --out \"$OUT\"" }`: any other voice. The text arrives on standard
  input; write a WAV to `$OUT`.

`"pronounce": { "acme.io": "acme dot I O" }` fixes names the voice gets wrong.
