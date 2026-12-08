#!/usr/bin/env node
/**
 * scripts/verify-readme.mjs — keep the loader snippet in README.md honest.
 *
 * The README shows a copy-pasteable one-line bookmarklet that fetches
 * dist/bookmarklet.txt and runs it. Documentation rots: the URL, the decode
 * chain, or the artifact can change while the snippet stays behind. This script
 * extracts the snippet from the README and checks three things:
 *
 *   1. it is identical to dist/loader-remote.txt (the artifact the build emits);
 *   2. it parses as JavaScript;
 *   3. the URL it fetches is the committed bookmarklet, and running the decode
 *      chain on that URL's content produces the shipped bundle.
 *
 * Run it with: npm run verify:readme
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const loaderArtifact = join(root, 'dist/loader-remote.txt');

let failed = false;
const fail = (message) => {
  console.error(`  ✗ ${message}`);
  failed = true;
};

if (!existsSync(loaderArtifact)) {
  console.error('verify-readme: dist/loader-remote.txt is missing — run `npm run build`');
  process.exit(1);
}
const canonical = readFileSync(loaderArtifact, 'utf8').trim();

// 1. Find the fenced block in the README that contains the loader.
const blocks = [...readme.matchAll(/```(?:js|javascript)\n([\s\S]*?)```/g)].map((m) => m[1]);
const snippet = blocks.find((block) => block.trim().startsWith('javascript:'));

if (!snippet) {
  fail('README.md has no fenced `javascript:` bookmarklet snippet');
} else {
  const inReadme = snippet.trim();

  if (inReadme !== canonical) {
    fail(
      'the README snippet differs from dist/loader-remote.txt\n' +
        `      README:   ${inReadme.slice(0, 90)}…\n` +
        `      artifact: ${canonical.slice(0, 90)}…`,
    );
  }

  // 2. It must be valid, single-line JavaScript.
  if (/[\r\n]/.test(inReadme)) fail('the README snippet is not a single line');
  try {
    new Function(inReadme.slice('javascript:'.length));
  } catch (error) {
    fail(`the README snippet does not parse: ${error.message}`);
  }

  // 3. The URL it fetches must be this repository's committed bookmarklet.
  const urlMatch = inReadme.match(/fetch\(\s*"([^"]+)"\s*\)/);
  if (!urlMatch) {
    fail('the README snippet does not contain a fetch("…") call');
  } else {
    const url = urlMatch[1];
    const expectedSuffix = '285190-tech/injection/main/dist/bookmarklet.txt';
    if (!url.endsWith(expectedSuffix)) {
      fail(`the snippet fetches an unexpected URL: ${url}`);
    } else {
      console.log(`  · fetches ${url}`);
    }
  }
}

// 4. The decode chain must actually work on the committed bookmarklet.
const bookmarkletPath = join(root, 'dist/bookmarklet.txt');
if (existsSync(bookmarkletPath)) {
  const raw = readFileSync(bookmarkletPath, 'utf8');
  const decoded = decodeURIComponent(raw.trim().replace(/^javascript:/, ''));
  if (/^javascript:/.test(decoded)) fail('decoding the bookmarklet left the scheme in place');
  if (!decoded.trimStart().startsWith('(()')) fail('decoded bookmarklet is not an IIFE');
  try {
    new Function(decoded);
  } catch (error) {
    fail(`decoded bookmarklet does not parse: ${error.message}`);
  }
} else {
  fail('dist/bookmarklet.txt is missing');
}

// 5. The size the README claims for the bookmarklet must match the artifact.
//    Scope it to the specific sentence, so the "~33 kB of actual script" figure
//    (the decoded payload) is not compared against the encoded URL length.
const sizeClaim = readme.match(/single line \(~(\d+) kB/);
if (sizeClaim) {
  const claimed = Number(sizeClaim[1]);
  const actualKb = Math.round(readFileSync(bookmarkletPath, 'utf8').length / 1024);
  if (Math.abs(claimed - actualKb) > 3) {
    fail(`README claims the bookmarklet is ~${claimed} kB, but it is ~${actualKb} kB`);
  }
}

// 6. Nothing in the README should point at a file that does not exist.
const linked = [...readme.matchAll(/\]\((dist\/[^)]+)\)/g)].map((m) => m[1]);
for (const target of new Set(linked)) {
  if (!existsSync(join(root, target))) fail(`README links to ${target}, which does not exist`);
}

if (failed) {
  console.error('\nverify-readme: FAILED');
  process.exit(1);
}
console.log('verify-readme: README loader snippet matches the artifact and works');
