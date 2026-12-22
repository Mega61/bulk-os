// The phone sends wall-clock stamps without an offset ("2026-12-14T23:02:40"). Postgres would read
// those as UTC, so pin them to the phone's zone. Colombia has no DST, so a fixed offset is exact.
const OFFSET = process.env.LOCAL_UTC_OFFSET ?? '-05:00';

export function local(ts: string): string;
export function local(ts: string | null): string | null;
export function local(ts: string | null) {
  if (!ts) return ts;
  return /(Z|[+-]\d{2}:?\d{2})$/.test(ts) ? ts : `${ts}${OFFSET}`;
}

/** Zone for turning stored instants back into the phone's wall clock. */
export const ZONE = 'America/Bogota';
