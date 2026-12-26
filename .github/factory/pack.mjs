// Collects Claude's change as a patch and refuses anything outside the app's own code.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const [log, out] = process.argv.slice(2);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
mkdirSync(out, { recursive: true });
const c = read(log), r = read('result.json') ?? {};
rmSync('result.json', { force: true });
const s = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const list = (v, n) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.slice(0, 200)).slice(0, n) : []);
const res = { status: 'failed', why: '', title: s(r.title, 100).replace(/\s+/g, ' '), body: s(r.body, 3000), resumen: s(r.resumen, 500), probar: list(r.probar, 4), screens: list(r.screens, 3).filter((x) => /^\/[\w/-]*$/.test(x)), cost: c?.total_cost_usd ?? null, base: git('rev-parse', 'HEAD').trim() };
git('add', '-A');
const files = git('diff', '--cached', '--name-only', '--no-renames', '-z').split('\0').filter(Boolean);
const bad = files.filter((f) => !/^apps\/mobile\/((src|test|assets)\/|DESIGN\.md$)/.test(f) || f.includes('/private/') || (existsSync(f) && !lstatSync(f).isFile()));
if (c?.subtype === 'error_max_budget_usd') res.why = 'budget';
else if (!c || c.is_error) res.why = 'claude';
else if (r.status === 'blocked') res.status = 'blocked';
else if (bad.length) res.why = 'outside';
else if (!files.length || !res.title || !res.resumen) res.why = 'empty';
else { res.status = 'built'; writeFileSync(`${out}/change.patch`, git('diff', '--cached', '--binary', '--no-renames')); }
writeFileSync(`${out}/result.json`, JSON.stringify(res));
console.log(res.status, res.why, files.length, 'files', bad.length, 'outside');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `status=${res.status}\n`);
