// Node stand-ins for the native modules the store touches.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const strip = (p) => String(p?.uri ?? p).replace(/^file:\/\//, '');
export const Paths = { document: mkdtempSync(path.join(tmpdir(), 'bulk-doc-')), cache: tmpdir() };
export class Directory {
  constructor(...p) { this.uri = `file://${path.join(...p.map(strip))}`; }
  get exists() { return existsSync(strip(this)); }
  create() { mkdirSync(strip(this), { recursive: true }); }
}
export class File extends Blob {
  constructor(...p) {
    const f = path.join(...p.map(strip));
    super(existsSync(f) ? [readFileSync(f)] : [], { type: 'image/jpeg' });
    this.uri = `file://${f}`;
  }
  get exists() { return existsSync(strip(this)); }
  delete() { rmSync(strip(this)); }
  async copy(to) { copyFileSync(strip(this), strip(to)); }
  static async downloadFileAsync(url, dest, { headers }) {
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(`download ${r.status}`);
    writeFileSync(strip(dest), Buffer.from(await r.arrayBuffer()));
    return new File(dest);
  }
}
export const requestCameraPermissionsAsync = async () => ({ granted: false });
export const launchCameraAsync = async () => ({ canceled: true });
export const launchImageLibraryAsync = async () => ({ canceled: true });
const none = async () => ({ records: [] });
export { none as readRecords, none as initialize, none as getSdkStatus, none as requestPermission, none as getGrantedPermissions, none as aggregateRecord, none as openHealthConnectSettings, none as aggregateGroupByPeriod };
export const SdkAvailabilityStatus = {};
export const SleepStageType = {};
export const Platform = { OS: 'android' };

/** expo-sqlite's async API over node:sqlite. */
export function openDb(file = ':memory:') {
  const d = new DatabaseSync(file);
  const args = (a) => (Array.isArray(a[0]) ? a[0] : a);
  return {
    execAsync: async (s) => d.exec(s),
    runAsync: async (s, ...a) => { const r = d.prepare(s).run(...args(a)); return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }; },
    getFirstAsync: async (s, ...a) => { const r = d.prepare(s).get(...args(a)); return r ? { ...r } : null; },
    getAllAsync: async (s, ...a) => d.prepare(s).all(...args(a)).map((r) => ({ ...r })),
    async withTransactionAsync(fn) {
      d.exec('BEGIN');
      try { await fn(); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; }
    },
  };
}
