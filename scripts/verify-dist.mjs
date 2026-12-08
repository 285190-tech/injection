#!/usr/bin/env node
/**
 * scripts/verify-dist.mjs — fail if the committed dist/ does not match a fresh
 * build.
 *
 * dist/ is committed because the bookmarklet is the product: users copy the
 * file straight out of the repository. That is only honest if the committed
 * artifact is exactly what `npm run build` produces.
 *
 * Compares bytes against a build in a scratch directory, so it works whether or
 * not dist/ has been staged or committed yet.
 *
 *   npm run build && npm run verify:dist
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const DIST = join(root, 'dist');

let failed = false;
const fail = (message) => {
  console.error(`  ✗ ${message}`);
  failed = true;
};

if (!existsSync(DIST)) {
  console.error('verify-dist: dist/ does not exist — run `npm run build`');
  process.exit(1);
}

const committed = readdirSync(DIST).sort();

// 1. Rebuild into a scratch directory.
const scratch = mkdtempSync(join(tmpdir(), 'injection-dist-'));
let built;
try {
  execFileSync('node', ['build.js', '--outdir', scratch], { cwd: root, stdio: 'pipe' });
  built = readdirSync(scratch).sort();
} catch (error) {
  fail(`rebuild failed: ${error.stderr?.toString().trim() || error.message}`);
  rmSync(scratch, { recursive: true, force: true });
  process.exit(1);
}

// 2. Same file set, same bytes.
for (const name of built) {
  if (!committed.includes(name)) {
    fail(`dist/${name} is missing from the committed build`);
    continue;
  }
  const expected = readFileSync(join(scratch, name), 'utf8');
  const actual = readFileSync(join(DIST, name), 'utf8');
  if (expected !== actual) {
    fail(
      `dist/${name} is stale (committed ${actual.length} bytes, build ${expected.length}). ` +
        'Fix: npm run build && git add dist/',
    );
  }
}
for (const name of committed) {
  if (!built.includes(name)) fail(`dist/${name} is committed but the build does not produce it`);
}
rmSync(scratch, { recursive: true, force: true });

// 3. The artifact users actually copy must be well-formed.
const bookmarkletPath = join(DIST, 'bookmarklet.txt');
if (existsSync(bookmarkletPath)) {
  const raw = readFileSync(bookmarkletPath, 'utf8').trim();
  if (!raw.startsWith('javascript:')) fail('bookmarklet.txt does not start with javascript:');
  if (/^javascript:javascript:/.test(raw)) fail('bookmarklet.txt is double-prefixed');
  if (/[\r\n]/.test(raw)) fail('bookmarklet.txt is not a single line');
  // '#' or '?' would truncate the URL when stored in a bookmark.
  const payload = raw.slice('javascript:'.length);
  if (payload.includes('#')) fail('bookmarklet.txt has an unescaped # (truncates the URL)');
  if (payload.includes('?')) fail('bookmarklet.txt has an unescaped ? (truncates the URL)');
  if (!/%2F|\(/.test(payload) && payload.length < 1000) {
    fail('bookmarklet.txt payload looks truncated');
  }
}

// 4. The loader scripts must be well-formed one-liners too.
for (const name of ['loader-remote.txt', 'loader-bookmarklet.txt']) {
  const file = join(DIST, name);
  if (!existsSync(file)) continue;
  const raw = readFileSync(file, 'utf8').trim();
  if (!raw.startsWith('javascript:')) fail(`${name} does not start with javascript:`);
  if (/[\r\n]/.test(raw)) fail(`${name} is not a single line`);
  try {
    new Function(raw.slice('javascript:'.length));
  } catch (error) {
    fail(`${name} does not parse: ${error.message}`);
  }
}

// 5. sizes.json must describe the files that are present.
const sizesPath = join(DIST, 'sizes.json');
if (existsSync(sizesPath)) {
  const sizes = JSON.parse(readFileSync(sizesPath, 'utf8'));
  for (const [key, value] of Object.entries(sizes)) {
    if (key === 'version' || typeof value !== 'number') continue;
    const file = join(DIST, key);
    if (!existsSync(file)) {
      fail(`sizes.json mentions ${key} but the file is missing`);
      continue;
    }
    const actual = readFileSync(file, 'utf8').length;
    if (actual !== value) fail(`sizes.json says ${key}=${value} but it is ${actual}`);
  }
}

if (failed) {
  console.error('\nverify-dist: FAILED — the committed build does not match the source.');
  process.exit(1);
}
console.log(`verify-dist: dist/ matches a fresh build (${committed.length} files), bookmarklet OK`);
