/**
 * scripts/serve.mjs — zero-dependency static server for the demo page.
 *
 * Bind to 0.0.0.0 and allow the Arena preview host/origin so the live preview
 * works from the user's browser (which is not the sandbox). Only public demo
 * and build artifacts are served; repository metadata and source files stay private.
 */

import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, relative, resolve, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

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

function isWithin(parent, candidate) {
  const path = relative(parent, candidate);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

export function createDemoServer(root = process.cwd()) {
  const repoRoot = resolve(root);
  const publicRoots = ['demo', 'dist'].map((directory) => resolve(repoRoot, directory));

  return createServer(async (req, res) => {
    // Permissive CORS + frame headers: the preview embeds this page in an iframe.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      res.writeHead(405).end('method not allowed');
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }

    if (pathname === '/' || pathname === '/demo' || pathname === '/demo/') {
      pathname = '/demo/index.html';
    }

    const filePath = resolve(repoRoot, `.${pathname}`);
    const publicRoot = publicRoots.find((directory) => isWithin(directory, filePath));
    if (!publicRoot) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
      return;
    }

    try {
      // Resolve symlinks too, so a link placed inside a public directory cannot
      // escape the approved demo/dist roots.
      const [realFilePath, realPublicRoot] = await Promise.all([
        realpath(filePath),
        realpath(publicRoot),
      ]);
      if (!isWithin(realPublicRoot, realFilePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
        return;
      }

      const info = await stat(realFilePath);
      if (!info.isFile()) throw new Error('not a file');
      const headers = {
        'Content-Type': MIME[extname(realFilePath)] || 'application/octet-stream',
        'Content-Length': info.size,
      };
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : await readFile(realFilePath));
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`not found: ${pathname}\n\ntry /demo/ — and build first: npm run build\n`);
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createDemoServer();
  server.listen(port, host, () => {
    console.log(`demo server on http://${host}:${port}/`);
    console.log(`  page: http://localhost:${port}/demo/`);
    console.log(`  bundle: http://localhost:${port}/dist/injection.js`);
  });
}
