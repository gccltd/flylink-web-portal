// Static server for the local portal build.
// Maps /web/* -> ../../dist-portal-web/* and / -> index.html (hash routing; deep
// /web/<view> paths also serve index.html as an SPA fallback).
// /api/* returns JSON 404 (no local backend; logged-out flows only).
// Installed at tests/playwright/ (phase-2 track B audit, 2026-12-11); run
// `npm run build:portal:web` first so ../../dist-portal-web exists.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist-portal-web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let p = decodeURIComponent(url.pathname);
  if (p.startsWith('/api/')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'no local api backend' }));
    return;
  }
  if (p === '/' || p === '/web' || p === '/web/') p = '/web/index.html';
  if (p.startsWith('/web/')) p = p.slice(4);
  let file = path.join(ROOT, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
const PORT = Number(process.env.PW_PORT || 4173);
server.listen(PORT, '127.0.0.1', () => console.log('listening', PORT, 'root', ROOT));
