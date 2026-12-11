// What happened on the channel, in numbers the guidelines can act on.
const day = (d) => d.toISOString().slice(0, 10);

// Watch hours a new channel needs for ad income. https://support.google.com/youtube/answer/12843009
const PARTNER = [{ from: '2000-01-01', hours: 4000 }, { from: '2027-02-01', hours: 8000 }];

export async function buildReport(project, state, yt, days = 28, now = new Date()) {
  const ch = await yt.channel();
  const videos = await yt.uploads(200);
  const range = { startDate: day(new Date(now - days * 864e5)), endDate: day(now) };
  const notes = [];
  const ask = async (what, params) => { try { return await yt.analytics({ ...range, ...params }); } catch (e) { notes.push(`${what}: ${e.message}`); return []; } };
  const [total = {}] = await ask('totals', { metrics: 'views,estimatedMinutesWatched,averageViewPercentage,subscribersGained,subscribersLost' });
  const perVideo = await ask('per video', { metrics: 'views,estimatedMinutesWatched,averageViewPercentage,subscribersGained', dimensions: 'video', sort: '-views', maxResults: '50' });
  const sources = await ask('traffic', { metrics: 'views', dimensions: 'insightTrafficSourceType', sort: '-views' });
  const searches = await ask('searches', { metrics: 'views', dimensions: 'insightTrafficSourceDetail', filters: 'insightTrafficSourceType==YT_SEARCH', sort: '-views', maxResults: '15' });

  // Who is still there at 30 seconds, for the most watched long videos. YouTube gives no curve below a certain number of views.
  const length = (v) => (v.contentDetails?.duration?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) ?? []).slice(1).reduce((t, x) => t * 60 + Number(x ?? 0), 0);
  const at30 = {};
  for (const a of perVideo.slice(0, 10)) {
    const v = videos.find((x) => x.id === a.video);
    if (!v || length(v) < 60) continue;
    const curve = await ask(`retention of ${a.video}`, { metrics: 'audienceWatchRatio', dimensions: 'elapsedVideoTimeRatio', filters: `video==${a.video}` });
    const p = curve.filter((x) => x.elapsedVideoTimeRatio * length(v) >= 30)[0];
    if (p) at30[a.video] = p.audienceWatchRatio * 100;
  }
  const [year = {}] = await ask('watch hours, 12 months', { startDate: day(new Date(now - 365 * 864e5)), metrics: 'estimatedMinutesWatched' });
  const partner = PARTNER.findLast((x) => day(now) >= x.from);

  const rows = videos.map((v) => {
    const a = perVideo.find((x) => x.video === v.id) ?? {};
    const post = state.posts.find((p) => p.videoId === v.id);
    return { id: post?.id ?? v.id, kind: post?.kind ?? 'long', title: v.snippet.title, url: `https://youtu.be/${v.id}`, published: v.snippet.publishedAt.slice(0, 10), privacy: v.status.privacyStatus, lifetimeViews: Number(v.statistics?.viewCount ?? 0), likes: Number(v.statistics?.likeCount ?? 0), comments: Number(v.statistics?.commentCount ?? 0), views: a.views ?? 0, minutes: a.estimatedMinutesWatched ?? 0, averageViewed: a.averageViewPercentage ?? null, subscribers: a.subscribersGained ?? 0, at30: at30[v.id] ?? null };
  });
  const left = (kind) => project.specs.filter((s) => s.kind === kind && !s.draft && !state.posts.some((p) => p.id === s.id)).length;
  const perWeek = (kind) => project.config.calendar.filter((c) => c.kind === kind).length;
  const queue = { short: left('short'), long: left('long') };
  const todo = [];
  for (const k of ['short', 'long']) if (perWeek(k) && queue[k] < perWeek(k)) todo.push(`Write ${perWeek(k) - queue[k]} more ${k} spec(s): ${queue[k]} left, and the calendar uses ${perWeek(k)} a week.`);
  // The API has no call for these two, so they're listed for a person.
  for (const p of state.posts.filter((p) => p.kind === 'short' && p.status === 'published' && !p.imported && !p.relatedSet).slice(-5)) todo.push(`By hand in YouTube Studio: set the "Related video" on "${p.title}" (${p.url}). It is the only clickable link a Short can have.`);

  const data = { date: day(now), days, channel: { title: ch.snippet.title, subscribers: Number(ch.statistics.subscriberCount), lifetimeViews: Number(ch.statistics.viewCount), videos: Number(ch.statistics.videoCount) }, total, partner: { hours: Math.round((year.estimatedMinutesWatched ?? 0) / 60), needHours: partner.hours, needSubscribers: 1000 }, sources, searches, videos: rows, queue, todo, notes };
  const top = [...rows].sort((a, b) => b.views - a.views || b.lifetimeViews - a.lifetimeViews).slice(0, 8);
  const text = [
    `# ${data.channel.title}, last ${days} days (${data.date})`, '',
    `Subscribers ${data.channel.subscribers} (+${total.subscribersGained ?? 0} -${total.subscribersLost ?? 0}). Views ${total.views ?? 0}. Watch time ${total.estimatedMinutesWatched ?? 0} min. Average viewed ${Math.round(total.averageViewPercentage ?? 0)}%.`,
    `Towards ad income: ${data.channel.subscribers} of 1,000 subscribers, at most ${data.partner.hours} of ${partner.hours.toLocaleString('en')} watch hours in 12 months (Shorts watched in the feed are in our number but don't count for YouTube).`,
    `Queue: ${queue.long} long, ${queue.short} Shorts ready.`, '', '## Videos',
    ...top.map((v) => `- ${v.views} views (${v.lifetimeViews} all time), ${v.averageViewed === null ? 'no retention data' : `${Math.round(v.averageViewed)}% viewed`}${v.at30 === null ? '' : `, ${Math.round(v.at30)}% left at 30 s`}, +${v.subscribers} subs: ${v.title} ${v.url}`),
    '', '## Where views came from', ...(sources.length ? sources.map((s) => `- ${s.insightTrafficSourceType}: ${s.views}`) : ['- no data yet']),
    '', '## What people searched on YouTube', ...(searches.length ? searches.map((s) => `- ${s.insightTrafficSourceDetail}: ${s.views}`) : ['- no data yet']),
    '', '## To do', ...(todo.length ? todo.map((t) => `- ${t}`) : ['- nothing']),
    ...(notes.length ? ['', '## Missing data', ...notes.map((n) => `- ${n}`)] : []),
  ].join('\n');
  return { data, text };
}
