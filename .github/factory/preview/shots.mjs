// Opens the preview like a phone, takes the screenshots and fails if the app doesn't start.
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { serve } from './serve.mjs';
const { chromium } = createRequire(process.env.PW + '/x.js')('playwright');
const [out, base, result] = process.argv.slice(2);
const want = existsSync(result) ? JSON.parse(readFileSync(result, 'utf8')).screens : [], screens = [...new Set([...want, '/'])].slice(0, 4);
const srv = await serve(out + '/app', base), b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined }); let bad = 0;
await Promise.all(screens.map(async (u, i) => {
  const c = await b.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), p = await c.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  try {
    await p.goto(`http://127.0.0.1:${srv.port}${base}${u}`); await p.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 25000 }); await p.waitForTimeout(2500);
    await p.screenshot({ path: `${out}/${i}.png`, timeout: 15000 });
  } catch (e) { errs.push(String(e).slice(0, 200)); }
  console.log(u, errs.length ? errs : 'ok'); if (errs.length) bad++;
}));
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
