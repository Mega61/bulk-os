import type { SQLiteDatabase } from 'expo-sqlite';
import {
  aggregateRecord,
  getGrantedPermissions,
  initialize,
  readRecords,
  requestPermission,
  SleepStageType,
  type Permission,
} from 'react-native-health-connect';

import { API_URL, getMeta, setMeta } from './api';
import { apiToken } from './profile';

// Samsung Health writes sleep, steps and heart rate into Health Connect (Samsung Health → Settings →
// Health Connect). It does NOT share resting HR or HRV; we ask anyway in case another source does.
const READ: Permission[] = (['SleepSession', 'Steps', 'HeartRate', 'RestingHeartRate', 'HeartRateVariabilityRmssd'] as const).map((recordType) => ({
  accessType: 'read',
  recordType,
}));

export type HealthDay = {
  day: string;
  steps: number | null;
  hr_min: number | null;
  hr_avg: number | null;
  hr_max: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
};
export type Sleep = {
  id: string;
  start_at: string;
  end_at: string;
  wake_day: string;
  asleep_min: number;
  deep_min: number | null;
  light_min: number | null;
  rem_min: number | null;
  awake_min: number | null;
  hr_avg: number | null;
  hr_min: number | null;
  source: string | null;
};
export type HealthSummary = { night: Sleep | null; today: HealthDay | null; synced_at: string };

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const between = (a: Date, b: Date) => ({ operator: 'between' as const, startTime: a.toISOString(), endTime: b.toISOString() });
const orNull = (n: number | undefined) => (n ? Math.round(n * 10) / 10 : null);

async function ready() {
  try {
    return await initialize();
  } catch {
    return false;
  }
}

/** True when Health Connect is available and at least sleep or steps can be read. */
export async function healthConnected() {
  if (!(await ready())) return false;
  const granted = await getGrantedPermissions().catch(() => []);
  return granted.some((p) => p.recordType === 'SleepSession' || p.recordType === 'Steps');
}

/** Opens Health Connect's permission screen. History lets the first sync go past 30 days. */
export async function connectHealth() {
  if (!(await ready())) throw new Error('Health Connect is not available on this phone');
  await requestPermission([...READ, { accessType: 'read', recordType: 'ReadHealthDataHistory' }]);
  return healthConnected();
}

async function dayStats(start: Date): Promise<HealthDay> {
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const range = between(start, end);
  const [steps, hr, rhr, hrv] = await Promise.all([
    aggregateRecord({ recordType: 'Steps', timeRangeFilter: range }).catch(() => null),
    aggregateRecord({ recordType: 'HeartRate', timeRangeFilter: range }).catch(() => null),
    aggregateRecord({ recordType: 'RestingHeartRate', timeRangeFilter: range }).catch(() => null),
    readRecords('HeartRateVariabilityRmssd', { timeRangeFilter: range }).catch(() => null),
  ]);
  const hrvs = hrv?.records.map((r) => r.heartRateVariabilityMillis) ?? [];
  const hasHr = !!hr?.MEASUREMENTS_COUNT;
  return {
    day: dayKey(start),
    steps: steps ? steps.COUNT_TOTAL : null,
    hr_min: hasHr ? orNull(hr!.BPM_MIN) : null,
    hr_avg: hasHr ? orNull(hr!.BPM_AVG) : null,
    hr_max: hasHr ? orNull(hr!.BPM_MAX) : null,
    resting_hr: orNull(rhr?.BPM_AVG),
    hrv_ms: hrvs.length ? orNull(hrvs.reduce((a, b) => a + b, 0) / hrvs.length) : null,
  };
}

const mins = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 60_000;

async function sleeps(from: Date, to: Date): Promise<Sleep[]> {
  const out: Sleep[] = [];
  let pageToken: string | undefined;
  do {
    const res = await readRecords('SleepSession', { timeRangeFilter: between(from, to), pageToken });
    for (const s of res.records) {
      const by = (stage: number) => (s.stages ?? []).filter((x) => x.stage === stage).reduce((n, x) => n + mins(x.startTime, x.endTime), 0);
      const staged = !!s.stages?.length;
      const awake = by(SleepStageType.AWAKE) + by(SleepStageType.OUT_OF_BED);
      // Heart rate while asleep: its minimum is the closest thing to resting HR Samsung shares.
      const hr = await aggregateRecord({ recordType: 'HeartRate', timeRangeFilter: { operator: 'between', startTime: s.startTime, endTime: s.endTime } }).catch(
        () => null,
      );
      out.push({
        id: s.metadata?.id ?? `${s.startTime}`,
        start_at: s.startTime,
        end_at: s.endTime,
        wake_day: dayKey(new Date(s.endTime)),
        asleep_min: Math.round(mins(s.startTime, s.endTime) - awake),
        deep_min: staged ? Math.round(by(SleepStageType.DEEP)) : null,
        light_min: staged ? Math.round(by(SleepStageType.LIGHT) + by(SleepStageType.SLEEPING)) : null,
        rem_min: staged ? Math.round(by(SleepStageType.REM)) : null,
        awake_min: staged ? Math.round(awake) : null,
        hr_avg: hr?.MEASUREMENTS_COUNT ? orNull(hr.BPM_AVG) : null,
        hr_min: hr?.MEASUREMENTS_COUNT ? orNull(hr.BPM_MIN) : null,
        source: s.metadata?.dataOrigin ?? null,
      });
    }
    pageToken = res.pageToken || undefined;
  } while (pageToken);
  return out;
}

/** Read Health Connect and push it to the server: 90 days the first time, then the last 3 (late watch syncs). */
export async function syncHealth(db: SQLiteDatabase): Promise<HealthSummary | null> {
  if (!(await healthConnected())) return null;
  const first = !(await getMeta(db, 'health_synced'));
  const today = midnight(new Date());
  const from = new Date(today);
  from.setDate(from.getDate() - (first ? 90 : 3));

  const days: HealthDay[] = [];
  for (let d = new Date(from); d <= today; d.setDate(d.getDate() + 1)) days.push(await dayStats(new Date(d)));
  // Sleep that ended after `from` started up to a day earlier.
  const sleepFrom = new Date(from);
  sleepFrom.setHours(-12);
  const sleep = await sleeps(sleepFrom, new Date());

  const withData = days.filter((d) => d.steps || d.hr_avg || d.resting_hr || d.hrv_ms);
  if (API_URL && (withData.length || sleep.length)) {
    const res = await fetch(`${API_URL}/v1/sync/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken()}` },
      body: JSON.stringify({ days: withData, sleep }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // Only an actual upload ends the 90-day backfill: an empty Health Connect (Samsung not sharing yet) retries it.
    await setMeta(db, 'health_synced', new Date().toISOString());
  }

  const key = dayKey(today);
  const night = sleep.filter((s) => s.wake_day === key).sort((a, b) => b.asleep_min - a.asleep_min)[0] ?? null;
  const summary = { night, today: days.find((d) => d.day === key) ?? null, synced_at: new Date().toISOString() };
  await setMeta(db, 'health_summary', JSON.stringify(summary));
  return summary;
}

export async function lastHealth(db: SQLiteDatabase): Promise<HealthSummary | null> {
  const raw = await getMeta(db, 'health_summary');
  return raw ? (JSON.parse(raw) as HealthSummary) : null;
}
