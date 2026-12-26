// Runs the app's checks and builds the web preview with screenshots. Run from the repo root. Writes checks.json even when something fails.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [change, out] = process.argv.slice(2).map((p) => path.resolve(p)), kit = path.join(import.meta.dirname, 'preview'), app = path.resolve('apps/mobile');
mkdirSync(out, { recursive: true });
const run = (name, cmd, cwd = app, env = {}) => new Promise((ok) => {
  let log = ''; const p = spawn('bash', ['-c', cmd], { cwd, env: { ...process.env, CI: '1', ...env } });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (log += d));
  p.on('close', (code) => { console.log(`::group::${name} ${code === 0 ? 'ok' : 'FAILED'}\n${log.slice(-6000)}\n::endgroup::`); ok([name, code === 0]); });
});
const tmp = path.resolve(app, '../../.preview-app'); // the preview patches config files, so it works on a copy
const base = `/${process.env.TAG ?? 'preview'}`;
const preview = async () => {
  cpSync(app, tmp, { recursive: true, verbatimSymlinks: true });
  for (const f of ['metro.config.js', 'web-stub.js']) cpSync(path.join(kit, f), path.join(tmp, f));
  const j = JSON.parse(readFileSync(path.join(tmp, 'app.json'), 'utf8')); j.expo.experiments = { ...j.expo.experiments, baseUrl: base }; writeFileSync(path.join(tmp, 'app.json'), JSON.stringify(j));
  const [, ok] = await run('preview', `npx expo export -p web --output-dir '${out}/app' && node '${kit}/finish.mjs' '${out}/app' '${app}/assets/fonts' '${base}'`, tmp, { EXPO_PUBLIC_API_URL: '/sample-api', EXPO_NO_TELEMETRY: '1' });
  if (!ok) return [['preview', false]];
  const shots = await run('screens', `mkdir -p "$PW" && cd "$PW" && (test -d node_modules/playwright || (npm init -y && npm i --no-audit --no-fund playwright@1.60.0) >/dev/null) && (test -n "$CHROMIUM" || npx playwright install --with-deps chromium >/dev/null) && node '${kit}/shots.mjs' '${out}' '${base}' '${change}/result.json'`, tmp, { PW: process.env.PW ?? path.join(process.env.RUNNER_TEMP ?? '/tmp', 'pw') });
  return [['preview', true], shots];
};
const res = Object.fromEntries((await Promise.all([run('types', 'npx tsc --noEmit').then((r) => [r]), run('lint', 'npx expo lint').then((r) => [r]), run('tests', 'npm test').then((r) => [r]), preview()])).flat());
writeFileSync(path.join(out, 'checks.json'), JSON.stringify(res)); console.log(res);
process.exit(Object.values(res).every(Boolean) ? 0 : 1);
