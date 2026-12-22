// Weight trend: exponentially smoothed moving average (Hacker's Diet style),
// with the smoothing scaled for gaps between weigh-ins.
// TODO(#8): move to packages/shared next to the adaptive TDEE.

export type Point = { day: string; weight: number }; // day = YYYY-MM-DD

const DAY = 86_400_000;

export function dailyFirst(rows: { measured_at: Date; weight_kg: number }[], tz = 'America/Bogota'): Point[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const byDay = new Map<string, number>();
  for (const r of [...rows].sort((a, b) => a.measured_at.getTime() - b.measured_at.getTime())) {
    const day = fmt.format(r.measured_at);
    if (!byDay.has(day)) byDay.set(day, r.weight_kg); // first reading of the day
  }
  return [...byDay].map(([day, weight]) => ({ day, weight }));
}

export function ema(points: Point[], alpha = 0.1): (Point & { trend: number })[] {
  const out: (Point & { trend: number })[] = [];
  let trend: number | undefined;
  let prevDay: number | undefined;
  for (const p of points) {
    const t = Date.parse(p.day);
    if (trend === undefined) trend = p.weight;
    else {
      const gap = Math.max(1, Math.round((t - (prevDay as number)) / DAY));
      const a = 1 - Math.pow(1 - alpha, gap); // equivalent smoothing over the gap
      trend = trend + a * (p.weight - trend);
    }
    prevDay = t;
    out.push({ ...p, trend: Math.round(trend * 100) / 100 });
  }
  return out;
}

/**
 * kg/week: the slope of a straight line through the last `days` days of weigh-ins. Null until they span
 * two weeks: day-to-day water swings of ±0.5 kg make anything shorter noise (and the EMA lags, so its
 * first-to-last difference isn't a rate).
 */
export function weeklyRate(series: Point[], days = 28): number | null {
  const last = series.at(-1);
  if (!last) return null;
  const end = Date.parse(last.day);
  const pts = series.map((p) => ({ x: (Date.parse(p.day) - end) / DAY, y: p.weight })).filter((p) => p.x >= -days);
  if (pts.length < 6 || -pts[0].x < 13) return null;
  const mx = pts.reduce((n, p) => n + p.x, 0) / pts.length;
  const my = pts.reduce((n, p) => n + p.y, 0) / pts.length;
  const slope = pts.reduce((n, p) => n + (p.x - mx) * (p.y - my), 0) / pts.reduce((n, p) => n + (p.x - mx) ** 2, 0);
  return Math.round(slope * 7 * 100) / 100;
}
