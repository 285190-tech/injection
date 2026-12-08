/**
 * scripts/serve.mjs — zero-dependency static server for the demo page.
 *
 * Bind to 0.0.0.0 and allow the Arena preview host/origin so the live preview
 * works from the user's browser (which is not the sandbox).
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(process.cwd());
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.map': 'application/json; charset=utf-8',
};

const server = createServer(async (req, res) => {
  // Permissive CORS + frame headers: the preview embeds this page in an iframe.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }

  if (pathname === '/' || pathname === '') pathname = '/demo/index.html';
  if (pathname === '/demo' || pathname === '/demo/') pathname = '/demo/index.html';

  // Contain every request inside the repo root.
  const filePath = join(root, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(root)) {
    res.writeHead(403).end('forbidden');
    return;
  }

  try {
    const info = await stat(filePath);
    if (info.isDirectory()) throw new Error('directory');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] || 'application/octet-stream',
      'Content-Length': body.length,
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`not found: ${pathname}\n\ntry /demo/ — and build first: npm run build\n`);
  }
});

server.listen(port, host, () => {
  console.log(`demo server on http://${host}:${port}/`);
  console.log(`  page: http://localhost:${port}/demo/`);
  console.log(`  bundle: http://localhost:${port}/dist/injection.js`);
});
