/**
 * build.js — bundles src/ into a single self-contained IIFE that can be pasted
 * into DevTools, saved as a bookmarklet, or installed as a userscript.
 *
 * Usage: node build.js [--watch]
 */

import { build, context } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const shared = {
  entryPoints: ['src/index.js'],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  legalComments: 'none',
  logLevel: 'info',
};

const banner = `/*! injection v${pkg.version} | ${pkg.license} | https://github.com/285190-tech/injection */
/* Layout inspired by SimpleSpy (CC BY-NC 4.0) — see NOTICE.md. No SimpleSpy code is included. */`;

// 1. IIFE: one self-contained script, for bookmarklets / userscripts / DevTools.
const iifeOptions = {
  ...shared,
  format: 'iife',
  banner: { js: banner },
  outfile: 'dist/injection.js',
};

// 2. ESM: so pages (and the demo) can `import { inject } from ...`.
const esmOptions = {
  ...shared,
  format: 'esm',
  banner: { js: banner },
  outfile: 'dist/injection.mjs',
};

async function writeExtras() {
  const bundle = await readFile('dist/injection.js', 'utf8');
  const esm = await readFile('dist/injection.mjs', 'utf8');
  await mkdir('dist', { recursive: true });

  // Bookmarklet: one line, URI-encoded, safe to paste into a bookmark URL.
  const bookmarklet = `javascript:${encodeURIComponent(
    `(()=>{${bundle.replace(/^\/\*![\s\S]*?\*\//, '')}})()`,
  )}`;
  await writeFile('dist/bookmarklet.txt', `${bookmarklet}\n`);

  // Userscript: auto-mounts once on DOM ready.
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

window.__INJECTION_AUTO__ = true;
${bundle}
`;
  await writeFile('dist/injection.user.js', userscript);

  const kb = (Buffer.byteLength(bundle) / 1024).toFixed(1);
  console.log(`\n  dist/injection.js       ${kb} kB`);
  console.log(`  dist/injection.mjs      ${(Buffer.byteLength(esm) / 1024).toFixed(1)} kB`);
  console.log(`  dist/bookmarklet.txt    ${(bookmarklet.length / 1024).toFixed(1)} kB`);
  console.log(
    `  dist/injection.user.js  ${(Buffer.byteLength(userscript) / 1024).toFixed(1)} kB\n`,
  );
}

const watch = process.argv.includes('--watch');

if (watch) {
  const ctx = await context({
    ...iifeOptions,
    plugins: [
      {
        name: 'extras',
        setup(b) {
          b.onEnd(async (result) => {
            if (result.errors.length) return;
            await writeExtras().catch((err) => console.error(err));
          });
        },
      },
    ],
  });
  await ctx.watch();
  console.log('watching src/ for changes…');
} else {
  await Promise.all([build(iifeOptions), build(esmOptions)]);
  await writeExtras();
}
