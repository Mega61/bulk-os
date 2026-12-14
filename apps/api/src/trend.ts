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

/** kg/week from the trend over the last `days` days (null if not enough data). */
export function weeklyRate(series: (Point & { trend: number })[], days = 21): number | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const cutoff = Date.parse(last.day) - days * DAY;
  const first = series.find((p) => Date.parse(p.day) >= cutoff);
  if (!first || first === last) return null;
  const span = (Date.parse(last.day) - Date.parse(first.day)) / DAY;
  if (span < 7) return null;
  return Math.round(((last.trend - first.trend) / span) * 7 * 100) / 100;
}
