import type { SQLiteDatabase } from 'expo-sqlite';

import { getMeta, setMeta } from './meta';
import { apiToken } from './profile';

export { getMeta, setMeta };

// Baked in at build time from apps/mobile/.env.local (gitignored). Reached over Tailscale.
// The token belongs to whoever uses this phone (store/profile).
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
export const OPENSCALE_WEBHOOK = `${API_URL}/v1/webhooks/openscale`;

export const OFFLINE = "Can't reach the server. Is Tailscale on?";

/** JSON call to our API. Throws a readable message when it can't be reached or says no. */
export async function request<T>(path: string, init: RequestInit = {}, timeout = 8000): Promise<T> {
  if (!API_URL) throw new Error('API not configured');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, {
        ...init,
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken()}`, ...(init.headers ?? {}) },
      });
    } catch {
      throw new Error(OFFLINE);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((body as { error?: string }).error ?? `Server error ${res.status}`);
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}


export type Targets = {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  protein_per_meal_g: number;
  trend_weight_kg: number | null;
  weekly_rate_kg: number | null;
  status: string;
  goal?: 'gain' | 'lose' | 'maintain';
  steps_target?: number | null;
};

/** Fetch today's targets; fall back to the last cached copy when offline. */
export async function loadTargets(db: SQLiteDatabase): Promise<{ targets: Targets | null; offline: boolean }> {
  try {
    const t = await request<Targets>('/v1/targets/today');
    await setMeta(db, 'targets', JSON.stringify(t));
    return { targets: t, offline: false };
  } catch {
    const cached = await getMeta(db, 'targets');
    return { targets: cached ? (JSON.parse(cached) as Targets) : null, offline: true };
  }
}
