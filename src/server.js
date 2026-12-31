import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import * as auth from './auth.js';
import { openDb } from './db.js';
import { filePhotos } from './photos.js';
import { fetchPage } from './fetch-page.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const configPath = process.env.MEALS_CONFIG ?? join(root, 'config.local.json');
const dbPath = process.env.MEALS_DB ?? join(root, 'data', 'meals.db');
const port = Number(process.env.PORT ?? 4310);
const host = process.env.HOST ?? '127.0.0.1';
const behindProxy = process.env.TRUST_PROXY === '1'; // set only behind an HTTPS proxy that sets these headers itself

if (!existsSync(configPath)) {
  console.error('No logins yet. Run "npm run setup" first.');
  process.exit(1);
}
mkdirSync(join(root, 'data'), { recursive: true });
const app = await createApp({ db: openDb(dbPath), config: JSON.parse(readFileSync(configPath, 'utf8')), auth, limiter: auth.makeLimiter(), photos: filePhotos(join(dirname(dbPath), 'photos')), fetchPage });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SAFE = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 1_000_000) return null; chunks.push(c); }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/api/')) {
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
      if (body === null) { res.writeHead(413, { connection: 'close' }).end(); return; }
      const forwarded = behindProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim();
      const headers = Object.fromEntries(['cookie', 'content-type'].filter((h) => req.headers[h]).map((h) => [h, req.headers[h]]));
      const response = await app(new Request(`http://localhost${req.url}`, { method: req.method, headers, body }),
        { ip: forwarded || req.socket.remoteAddress, secure: behindProxy });
      res.writeHead(response.status, { ...SAFE, ...Object.fromEntries(response.headers) }).end(await response.text());
      return;
    }
    const wanted = pathname === '/' ? 'index.html' : normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    const type = TYPES[extname(wanted)];
    if (!type || wanted.includes('..')) { res.writeHead(404, SAFE).end('Not found'); return; }
    const file = await readFile(join(root, 'public', wanted));
    res.writeHead(200, { ...SAFE, 'content-type': type, 'cache-control': 'no-cache' }).end(file);
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(e);
    if (!res.headersSent) res.writeHead(e.code === 'ENOENT' ? 404 : 400, SAFE);
    res.end();
  }
});
server.listen(port, host, () => console.log(`Meals for Two is at http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`));
