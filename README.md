<p align="center">
  <img src="assets/banner.png" alt="Your demo video and your website go in. A scheduled YouTube channel comes out." width="860">
</p>

<p align="center">
  <strong>Put your product's YouTube channel on a schedule.</strong><br>
  Makes Shorts and long videos from your demo and your website. Uploads through YouTube's official API. Free.
</p>

<p align="center">
  <a href="https://github.com/Mahad-007/product-youtube-automation/stargazers"><img src="https://img.shields.io/github/stars/Mahad-007/product-youtube-automation?style=flat-square&color=c98a00" alt="Stars"></a>
  <a href="https://github.com/Mahad-007/product-youtube-automation/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/Mahad-007/product-youtube-automation/test.yml?style=flat-square&label=tests" alt="Tests"></a>
  <img src="https://img.shields.io/badge/npm_dependencies-0-1d2226?style=flat-square" alt="No npm dependencies">
  <a href="skills/youtube-automation/SKILL.md"><img src="https://img.shields.io/badge/agent_skill-Claude_Code_·_Codex_·_Cursor-1d2226?style=flat-square" alt="Agent skill"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#what-it-makes">What it makes</a> · <a href="GUIDELINES.md">The guidelines</a> · <a href="docs/specs.md">Video specs</a> · <a href="docs/google-setup.md">Connect YouTube</a>
</p>

---

<p align="center">
  <img src="assets/demo.gif" alt="A Short made by the tool: the product film on top, its website scrolling below, captions in between" width="300">
</p>

You built a product, and you know it should be on YouTube. But most YouTube automation is made for faceless channels: AI
scripts over stock clips, ten uploads a day. YouTube now refuses ad money to videos that look mass-produced, and a buyer
learns nothing about your product from them.

This does the opposite. You give it a demo video you already have. It puts that next to your real website, adds your
captions and an optional voice, and posts five different videos a week. Every long video carries a link you can trace to a
sale.

It runs [our own channel](https://www.youtube.com/@launchvideosapp), which started at 0 subscribers on
10 December 2026. We'll post the numbers here, good or bad.

## What it makes

| | |
|---|---|
| **Shorts** | Your whole 16:9 demo on screen, not cropped, with the website it came from scrolling below |
| **Long videos** | Scenes: demo, website and demo side by side, still frames, cards. With chapters and a thumbnail |
| **Captions and voice** | On-screen lines from your script, plus a free voice that runs on your computer |
| **A schedule** | 2 long videos and 3 Shorts a week by default. YouTube publishes on time even if your machine is off |
| **A report** | Views, how much people watched, what they searched for, and what to make next |

## What it won't do

These are in the code, with tests, because automation goes wrong quietly:

- **Post twice.** If a connection drops mid-upload, it checks your channel before trying again.
- **Post near-copies.** It compares each description with your earlier ones and rests each product between Shorts.
- **Post to the wrong channel.** It checks the channel ID before every upload.
- **Post someone's product without permission.** Nothing goes out unless you marked that film `"publish": true`.
- **Fill an empty slot with junk.** It skips the slot and tells you.

## Quick start

You need Node 22+, [ffmpeg](https://ffmpeg.org/download.html) and Chrome or Chromium.

```bash
git clone https://github.com/Mahad-007/product-youtube-automation.git
cd product-youtube-automation && npm link

yta init ~/my-channel && cd ~/my-channel
```

Put your demo in `films/demo.mp4`, fill in `channel.json` and `library.json`, then:

```bash
yta render all      # make the two example videos, no YouTube account needed
                    # (they're drafts: delete "draft" from a spec once it says what you want)
yta doctor          # what's left to set up
yta auth            # connect your channel: docs/google-setup.md, about 10 minutes
yta sync            # learn what's already on the channel
yta plan            # see what will go out, and when
yta install-timer   # run it every day (Linux). Or use cron, or GitHub Actions
```

**No server?** [`templates/github-actions.yml`](templates/github-actions.yml) runs the daily job on GitHub.

### Let your agent do the writing

```bash
npx skills add Mahad-007/product-youtube-automation
```

Then ask Claude Code, Codex or Cursor:

> Set up YouTube for my product. The demo video is in ~/demo.mp4 and the site is mysite.com

> Look at last week's report and write next week's videos

## One file, one video

```json
{
  "kind": "short",
  "subject": "demo",
  "title": "Your launch video is too slow. Start here.",
  "description": "SmartForm's film shows the product working 1.4 seconds in, before any logo.",
  "hook": "The product works in the first *1.4 seconds*",
  "beats": [
    { "at": 0, "text": "No logo. No hello.", "say": "Most launch videos open with a logo. This one doesn't." },
    { "at": 4, "text": "One endpoint. *Done.*", "say": "One link goes into a form, and the form works." },
    { "at": 9, "text": "Open on the *action*", "say": "So open on the action. Save the logo for the end." }
  ]
}
```

All the fields: [docs/specs.md](docs/specs.md).

## Why this schedule

We read the studies before we built it. A few that changed our plan:

| What people say | What we found |
|---|---|
| Post a Short every day | Channels with about 5 Shorts a month had twice the long-video views of channels with none. At 35+, no difference ([Metricool](https://metricool.com/youtube-trends/), 799,718 videos) |
| You need big view counts | One founder got 3 customers from a 370-view tutorial ([case study](https://superframeworks.com/case-study/bulkmockup)) |
| Put your link in the Short | It can't be clicked. Only the Related video link can ([YouTube](https://support.google.com/youtube/answer/13748639)) |
| API uploads get stuck on private | Not since [2 November 2026](https://developers.google.com/youtube/v3/revision_history) |

The studies show what goes together, not what causes what, and [GUIDELINES.md](GUIDELINES.md) rates each one. It also
lists the popular advice we found no data for.

## Good to know

- **Related videos on Shorts are set by hand.** YouTube's API can't do it. `yta report` lists the ones to do.
- **It uses the API, not a browser robot.** YouTube's terms forbid automating the website, so tools that click through
  Studio put your channel at risk.
- **Your key stays with you.** You make your own free Google app. There is no server of ours in between.
- **It can't make a boring demo interesting.** Start with a film you'd send to a customer.

## Help out

Useful next: more scene types, more caption scripts (right-to-left has only been tested inside films), and macOS and
Windows timers. Tests run with `npm test` and need no YouTube account. If a guideline is wrong, open an issue with a source.

## License

MIT. Made by the people behind [Launch Videos](https://launchvideos.app/?utm_source=github&utm_medium=readme&utm_campaign=product-youtube-automation),
who turn a website into a launch film. If you don't have a demo video yet, that's one way to get one.
