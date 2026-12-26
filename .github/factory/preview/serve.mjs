// Serves an exported preview the way the owner's server does: the database needs these two headers.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon' };
export const serve = (dir, base, port = 0) => new Promise((ok) => {
  const s = createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]); let f = path.join(dir, p.startsWith(base) ? p.slice(base.length) : p);
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) f = path.join(dir, 'index.html');
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }); r.end(readFileSync(f));
  }).listen(port, '127.0.0.1', () => ok({ port: s.address().port, close: () => s.close() }));
});
