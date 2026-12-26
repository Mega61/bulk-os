// Adds the app's fonts and a small sample server to the exported page.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
const [app, fonts, base] = process.argv.slice(2);
mkdirSync(`${app}/fonts`, { recursive: true });
const ttf = readdirSync(fonts).filter((f) => f.endsWith('.ttf'));
for (const f of ttf) cpSync(`${fonts}/${f}`, `${app}/fonts/${f}`);
const css = ttf.map((f) => `@font-face{font-family:'${f.slice(0, -4)}';src:url('${base}/fonts/${f}')}`).join('');
const sample = {
  '/v1/me': { id: 'juan', name: 'Juan', goal: 'gain', steps_target: 9000, program: null, last: null },
  '/v1/targets/today': { kcal: 2900, protein_g: 150, fat_g: 80, carbs_g: 395, protein_per_meal_g: 38, trend_weight_kg: 70, weekly_rate_kg: 0.25, status: 'on track', goal: 'gain', steps_target: 9000 },
};
const js = `(()=>{const s=${JSON.stringify(sample)},f=window.fetch;window.fetch=(u,o)=>{const p=String(u&&u.url||u);const i=p.indexOf('/sample-api');if(i<0)return f(u,o);const b=s[p.slice(i+11).split('?')[0]];return b&&(!o||!o.method||o.method==='GET')?Promise.resolve(new Response(JSON.stringify(b),{headers:{'Content-Type':'application/json'}})):Promise.reject(new TypeError('sample server'))}})()`;
const html = readFileSync(`${app}/index.html`, 'utf8');
writeFileSync(`${app}/index.html`, html.replace('</head>', () => `<style>${css}</style><script>${js}</script></head>`));
