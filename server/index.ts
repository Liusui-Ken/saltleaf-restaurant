// Production server: the booking API plus the built site from dist/, in one process.
//   npm run build && ADMIN_PASSWORD=... npm run server
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { isTimeZone } from '../src/lib/time.ts';
import { createApp } from './app.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const port = Number(process.env.PORT ?? 8787);
const password = process.env.ADMIN_PASSWORD;
if (!password || password.length < 8) {
  console.error('Set ADMIN_PASSWORD (8+ characters) before starting the server.');
  process.exit(1);
}

// "Too late to book tonight" depends on the restaurant's clock, and hosting servers run on UTC.
const timeZone = process.env.RESTAURANT_TZ ?? '';
if (!timeZone || !isTimeZone(timeZone)) {
  console.error('Set RESTAURANT_TZ to the time zone of the restaurant, for example America/New_York or Asia/Taipei.');
  process.exit(1);
}

const app = createApp({
  timeZone,
  dbPath: process.env.DB_PATH ?? join(root, 'saltleaf.db'),
  adminPassword: password,
  secret: process.env.TOKEN_SECRET,
  corsOrigin: process.env.CORS_ORIGIN,
  trustProxy: process.env.TRUST_PROXY === '1',
});

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

/** A file inside dist/ for this URL path, or null. Never a file outside it. */
function fileFor(urlPath: string): string | null {
  let path: string;
  try {
    path = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  } catch {
    return null; // malformed %-encoding
  }
  const file = join(dist, path);
  return file.startsWith(dist + sep) && existsSync(file) && !statSync(file).isDirectory() ? file : null;
}

createServer(async (req, res) => {
  // Browsers must not guess file types, and other sites may not frame the staff screen.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    if (await app.handle(req, res)) return;
    const file = fileFor(new URL(req.url ?? '/', 'http://x').pathname) ?? join(dist, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(503, { 'Content-Type': 'text/plain' }).end('Run "npm run build" first.');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file)
      .on('error', () => res.end())
      .pipe(res);
  } catch (e) {
    // One bad request must never take the whole site down.
    console.error(e);
    if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Bad request.');
  }
}).listen(port, () => console.log(`Saltleaf booking server on http://localhost:${port}`));
