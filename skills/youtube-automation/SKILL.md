---
name: youtube-automation
description: Run a product's YouTube channel on a schedule - plan, script, render, upload and improve videos with the yta command and evidence-rated rules. Use when someone wants to automate YouTube for a product, SaaS, app, shop or service; make Shorts or explainer videos from a demo video or website; schedule or upload YouTube videos through the official API; write YouTube titles and descriptions; or find out what their channel should post next.
---

# YouTube for a product

`yta` renders, checks, uploads and reports. You choose the topics and write the specs. Its rules are in `GUIDELINES.md`
at the root of <https://github.com/Mahad-007/product-youtube-automation>: read that file before planning anything.

## Set up (once)

1. Clone the repo, then `node bin/yta.mjs init <folder>`. Needs Node 22+, ffmpeg and Chrome or Chromium.
2. Fill in `channel.json` (product, time zone, colours) and `library.json` (the person's demo films). Ask which films they
   have the right to publish: only those get `"publish": true`. Never set it yourself for someone else's product.
3. `yta doctor`, and fix what it lists.
4. Walk them through `docs/google-setup.md`. The Google approval is theirs to give, so let them click it. Then
   `yta auth`, put `channelId` in `channel.json`, and `yta sync`.
5. Schedule the daily job: `yta install-timer`, cron, or `templates/github-actions.yml`.

## Plan and make videos

1. `yta report`. Use the search terms and the videos that brought visits or orders. With no data yet, use the questions
   customers ask before they buy.
2. Write specs in `specs/` (format: `docs/specs.md`). File names sort in posting order.
   - **Long:** answers one search. Result first, steps after, one link to the product. Useful even to someone who never buys.
   - **Short:** one point, three or more lines, different from every earlier Short.
3. Use only facts you can point to: the product's site, or what the owner told you. No invented numbers, customers or
   quotes. When a film shows made-up data, say so in the description.
4. `yta render all`, then look at frames from every video and at each thumbnail. Fix clipped words and empty frames.
5. `yta lint`, then `yta plan`. Show the plan to the person before the first real run.

## Every week

Keep one to two weeks of videos queued. Read `yta report` and the site's own analytics (links carry
`utm_source=youtube` and `utm_campaign=<spec id>`), write down what worked with numbers, and plan the next week from it.
Pass on the "By hand" items: the API can't set a Short's Related video.

## Never

- Automate youtube.com or YouTube Studio in a browser, buy views or subscribers, or post comments as other people.
- Raise the schedule above 4 Shorts and 3 long videos a week to look busy.
- Delete and re-upload a video because it did badly.
- Change rules in `channel.json` to get a rejected video through. Fix the video.
