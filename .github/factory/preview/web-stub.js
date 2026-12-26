// Stand-in for notifications, widgets and Health Connect in the web preview. Sample data only.
const HOUR = 3600e3;
const night = () => { const e = new Date(); e.setHours(6, 40, 0, 0); return { startTime: new Date(e - 7.6 * HOUR).toISOString(), endTime: e.toISOString(), stages: [], metadata: { id: 'sample' } }; };
const known = {
  __esModule: true,
  initialize: async () => true,
  getGrantedPermissions: async () => [{ accessType: 'read', recordType: 'Steps' }, { accessType: 'read', recordType: 'SleepSession' }],
  requestPermission: async () => [],
  aggregateRecord: async ({ recordType }) => (recordType === 'Steps' ? { COUNT_TOTAL: 6240 } : { MEASUREMENTS_COUNT: 0 }),
  readRecords: async (t) => ({ records: t === 'SleepSession' ? [night()] : [] }),
  getPermissionsAsync: async () => ({ granted: true }),
  requestPermissionsAsync: async () => ({ granted: true }),
  getAllScheduledNotificationsAsync: async () => [],
  getPresentedNotificationsAsync: async () => [],
  useLastNotificationResponse: () => null,
  createWidget: () => new Proxy({}, { get: () => async () => undefined }),
};
const part = new Proxy(function () { return null; }, { get: (t, k) => (k === 'then' || typeof k === 'symbol' ? undefined : String(k)) });
module.exports = new Proxy(known, { get: (t, k) => (k in t ? t[k] : typeof k === 'symbol' || k === 'then' ? undefined : /Async$|^(add|set|remove|dismiss|cancel|schedule)/.test(k) ? async () => undefined : part), has: () => true });
