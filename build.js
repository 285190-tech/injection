/**
 * build.js — produces every distributable artifact from src/.
 *
 *   dist/injection.js       IIFE bundle (script tag / DevTools / any loader)
 *   dist/injection.mjs      ESM bundle (import { inject } from ...)
 *   dist/injection.min.js   minified IIFE, the smallest script-tag option
 *   dist/bookmarklet.txt    single-line `javascript:` URL, ready to paste
 *   dist/injection.user.js  userscript with metadata header
 *   dist/loader.js          tiny bookmarklet that always loads the latest
 *
 * Two entry points on purpose:
 *   src/index.js  library — importing it never mounts anything
 *   src/boot.js   runnable — always mounts and publishes window.injection
 *
 * Usage: node build.js [--watch]
 */

import { build, context } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Output directory. Overridable so scripts/verify-dist.mjs can build into a
 * scratch directory and byte-compare against the committed dist/.
 *   --outdir <dir>   or   DIST_DIR=<dir>
 */
const outdirArg = process.argv.indexOf('--outdir');
const OUT = (outdirArg !== -1 ? process.argv[outdirArg + 1] : process.env.DIST_DIR) || 'dist';

const BANNER = `/*! injection v${pkg.version} | ${pkg.license} | https://github.com/285190-tech/injection
 * Layout inspired by SimpleSpy (CC BY-NC 4.0) — see NOTICE.md. No SimpleSpy code is included. */
`;

const shared = {
  bundle: true,
  target: ['es2020'],
  legalComments: 'none',
  logLevel: 'info',
  banner: { js: BANNER },
};

const targets = {
  // Runnable IIFE: mounts on load, exposes window.injection.
  iife: {
    ...shared,
    entryPoints: ['src/boot.js'],
    format: 'iife',
    outfile: `${OUT}/injection.js`,
  },
  // Minified runnable IIFE for script tags.
  iifeMin: {
    ...shared,
    entryPoints: ['src/boot.js'],
    format: 'iife',
    minify: true,
    outfile: `${OUT}/injection.min.js`,
  },
  // Library ESM: no side effects on import.
  esm: {
    ...shared,
    entryPoints: ['src/index.js'],
    format: 'esm',
    outfile: `${OUT}/injection.mjs`,
  },
};

/**
 * Turn JS source into a single-line `javascript:` URL.
 *
 * Bookmarklets are stored in an href, and browsers normalise whitespace in
 * URLs. Newlines are stripped, so the payload must be flat: we minify-style
 * collapse it and percent-encode only the characters that would otherwise
 * break the URL.
 */
export function toBookmarklet(source) {
  const flat = source
    .replace(/^\/\*![\s\S]*?\*\//gm, '') // drop the licence banner
    .replace(/^\s*\/\/.*$/gm, '') // drop whole-line comments
    .replace(/\s*\n\s*/g, ' ') // collapse newlines
    .replace(/\s{2,}/g, ' ') // collapse runs of spaces
    .trim();
  // encodeURIComponent leaves these alone, but a '#' or '?' would truncate the
  // URL inside a bookmark, and '%' would need escaping to survive a round trip.
  const encoded = encodeURIComponent(flat).replace(/'/g, '%27');
  return `javascript:${encoded}`;
}

/**
 * The smallest possible loader: fetch the committed bookmarklet file and run it.
 *
 * `dist/bookmarklet.txt` is literally `javascript:` + percent-encoded JS, served
 * as text/plain with permissive CORS, so the loader only has to fetch it, drop
 * the scheme, decode, and evaluate. No build, no bundle, no version pinning.
 *
 * Kept in sync with the snippet in README.md by scripts/verify-readme.mjs.
 */
export function remoteLoader(
  url = 'https://raw.githubusercontent.com/285190-tech/injection/main/dist/bookmarklet.txt',
) {
  return (
    'javascript:(async()=>{try{' +
    `const t=await(await fetch(${JSON.stringify(url)})).text();` +
    'new Function(decodeURIComponent(t.trim().replace(/^javascript:/,"")))()' +
    '}catch(e){console.error("[injection] loader failed:",e)}})()'
  );
}

/**
 * A one-line bookmarklet that pulls the latest published build from a CDN
 * instead of carrying ~45 kB in the bookmark itself.
 *
 * This only works once `dist/` is published. Two supported ways:
 *   - a GitHub Release (see .github/workflows/release.yml), served as
 *     https://github.com/<owner>/<repo>/releases/latest/download/injection.min.js
 *     which GitHub redirects to the release asset;
 *   - jsDelivr, which serves any committed or tagged file:
 *     https://cdn.jsdelivr.net/gh/<owner>/<repo>@<tag>/dist/injection.min.js
 *
 * It is deliberately not the default: it depends on a network host, and a
 * self-contained bookmarklet keeps working when that host does not.
 */
function loaderBookmarklet({ owner, repo }) {
  const url = `https://github.com/${owner}/${repo}/releases/latest/download/injection.min.js`;
  const payload =
    'javascript:(function(){var s=document.createElement("script");' +
    `s.src=${JSON.stringify(url)};` +
    's.onerror=function(){console.error("[injection] could not load "+s.src+". ' +
    'Use the self-contained bookmarklet (dist/bookmarklet.txt) instead.")};' +
    'document.documentElement.appendChild(s)})()';
  return payload;
}

async function writeExtras() {
  await mkdir(OUT, { recursive: true });

  const runnable = await readFile(`${OUT}/injection.js`, 'utf8');
  const minified = await readFile(`${OUT}/injection.min.js`, 'utf8');

  // Prefer the minified build: bookmarklets have practical length limits.
  const bookmarklet = toBookmarklet(minified);
  await writeFile(`${OUT}/bookmarklet.txt`, `${bookmarklet}\n`);

  const userscript = `// ==UserScript==
// @name         Injection — Live Variable Watcher
// @namespace    https://github.com/285190-tech/injection
// @version      ${pkg.version}
// @description  Watch and edit live window variables on any page.
// @match        *://*/*
// @run-at       document-idle
// @grant        none
// @license      ${pkg.license}
// ==/UserScript==

${runnable}`;
  await writeFile(`${OUT}/injection.user.js`, userscript);

  const loader = loaderBookmarklet({ owner: '285190-tech', repo: 'injection' });
  await writeFile(`${OUT}/loader-bookmarklet.txt`, `${loader}\n`);

  await writeFile(`${OUT}/loader-remote.txt`, `${remoteLoader()}\n`);

  // Metadata so tooling (and the README) can quote real sizes.
  //
  // Deliberately no timestamp: dist/ is committed to the repository, and a
  // build clock would make every rebuild dirty the tree even when the bundles
  // are byte-identical. CI verifies that a fresh build matches what is
  // committed.
  const withNewline = (text) => text.length + 1; // files are written with '\n'
  const sizes = {
    version: pkg.version,
    'injection.js': runnable.length,
    'injection.min.js': minified.length,
    'bookmarklet.txt': withNewline(bookmarklet),
    'injection.user.js': userscript.length,
  };
  await writeFile(`${OUT}/sizes.json`, `${JSON.stringify(sizes, null, 2)}\n`);

  const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
  const p = (name) => `${OUT}/${name}`;
  console.log(`
  ${p('injection.js')}          ${kb(sizes['injection.js'])}   (runnable IIFE)
  ${p('injection.min.js')}      ${kb(sizes['injection.min.js'])}   (runnable, minified)
  ${p('injection.mjs')}         ${kb((await readFile(`${OUT}/injection.mjs`, 'utf8')).length)}   (library ESM)
  ${p('bookmarklet.txt')}       ${kb(sizes['bookmarklet.txt'])}   (single-line javascript:, self-contained)
  ${p('injection.user.js')}     ${kb(sizes['injection.user.js'])}   (userscript)
  ${p('loader-bookmarklet.txt')}              (loader for the latest release)
  ${p('loader-remote.txt')}                 (loader for the committed bookmarklet)

  Paste dist/bookmarklet.txt into a bookmark URL. That is the whole install.
`);
}

const watch = process.argv.includes('--watch');

if (watch) {
  const ctx = await context({
    ...targets.iife,
    plugins: [
      {
        name: 'extras',
        setup(pluginBuild) {
          pluginBuild.onEnd(async (result) => {
            if (result.errors.length) return;
            await build(targets.iifeMin);
            await build(targets.esm);
            await writeExtras().catch((error) => console.error(error));
          });
        },
      },
    ],
  });
  await ctx.watch();
  console.log('watching src/ for changes…');
} else {
  await build(targets.iife);
  await build(targets.iifeMin);
  await build(targets.esm);
  await writeExtras();
}
