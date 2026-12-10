// Turns "mon 18:00 in Asia/Karachi" into exact moments, with no date library.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function parts(date, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return { y: +p.year, m: +p.month, d: +p.day, asUtc: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
}

export function zoned(y, m, d, time, tz) {
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let t = wall;
  for (let i = 0; i < 3; i++) t = wall - (parts(new Date(t), tz).asUtc - t); // converges across clock changes
  return new Date(t);
}

// Every calendar slot between two moments, oldest first.
export function slots(calendar, tz, from, to) {
  const out = [];
  for (const s of calendar) if (!DAYS.includes(s.day) || !/^\d{1,2}:\d{2}$/.test(s.time)) throw new Error(`bad calendar entry: ${JSON.stringify(s)}`);
  const p = parts(new Date(from.getTime() - 864e5), tz);
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    if (day.getTime() > to.getTime() + 2 * 864e5) break;
    for (const s of calendar) {
      if (DAYS[day.getUTCDay()] !== s.day) continue;
      const at = zoned(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), s.time, tz);
      if (at >= from && at <= to) out.push({ at: at.toISOString(), kind: s.kind });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
