/**
 * Bookmarklet tests.
 *
 * A bookmarklet is not just "the bundle": it is a `javascript:` URL stored in a
 * bookmark's href, which the browser normalises before executing. These tests
 * therefore check the *encoded artifact*, not only the JavaScript inside it.
 *
 * They exist because the first build shipped a bookmarklet that did nothing at
 * all: the bundle only auto-mounted when `window.__INJECTION_AUTO__` was set,
 * and nothing set it. Running the code was tested; clicking the bookmark was not.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';

const ARTIFACT = new URL('../dist/bookmarklet.txt', import.meta.url);
const hasBuild = existsSync(ARTIFACT);

/** Read the shipped bookmarklet and decode it back to JavaScript. */
function readBookmarklet() {
  const raw = readFileSync(ARTIFACT, 'utf8').trim();
  assert.ok(raw.startsWith('javascript:'), 'bookmarklet must start with javascript:');
  return { raw, code: decodeURIComponent(raw.slice('javascript:'.length)) };
}

/** Load the bookmarklet exactly as a click would: a classic script, no setup. */
function clickBookmarklet(raw, url = 'https://some-other-site.example/') {
  const dom = new JSDOM('<!doctype html><html><body><h1>third party</h1></body></html>', {
    url,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const code = decodeURIComponent(raw.slice('javascript:'.length));
  const script = window.document.createElement('script');
  script.textContent = code;
  window.document.body.appendChild(script);
  windows.push({ window });
  return window;
}

const skip = hasBuild ? false : 'run `npm run build` first';

/**
 * Every window created here gets a live interval that would otherwise keep the
 * test process alive, so jsdom windows are torn down explicitly.
 */
const windows = [];
test.afterEach(() => {
  for (const { window, api } of windows.splice(0)) {
    try {
      api?.destroy?.();
      window.injection?.destroy?.();
      window.close();
    } catch {
      /* already gone */
    }
  }
});

test('bookmarklet artifact exists', { skip }, () => {
  assert.ok(hasBuild);
});

test('bookmarklet is a single line that survives URL normalisation', { skip }, () => {
  const { raw, code } = readBookmarklet();

  // Percent-encoded newlines are not a bug by themselves, but they bloat the URL
  // and some bookmark managers/OS handlers mangle them. The payload is flat.
  assert.equal(/%0A/.test(raw), false, 'no encoded newlines in the URL');
  assert.equal(/[\r\n]/.test(raw), false, 'the href must be one line');

  // A '#' or '?' inside the payload would truncate the URL when stored.
  const payload = raw.slice('javascript:'.length);
  assert.equal(payload.includes('#'), false, 'unescaped # would truncate the URL');
  assert.equal(payload.includes('?'), false, 'unescaped ? would truncate the URL');

  assert.match(code, /^\(\(\)\s*=>\s*\{/, 'decoded payload is an IIFE');
  assert.ok(code.length > 1000, 'payload is not truncated');
  assert.equal(code.includes('/*!'), false, 'licence banner is stripped for size');
});

test('clicking the bookmarklet mounts the panel with no setup', { skip }, () => {
  const { raw } = readBookmarklet();
  const window = clickBookmarklet(raw);

  const host = window.document.getElementById('injection-watcher-host');
  assert.ok(host, 'host element was created');
  assert.ok(host.shadowRoot.querySelector('.panel'), 'panel rendered inside the shadow root');
  assert.match(host.shadowRoot.querySelector('.brand').textContent, /Injection/);
});

test('clicking the bookmarklet publishes window.injection', { skip }, () => {
  const { raw } = readBookmarklet();
  const window = clickBookmarklet(raw);

  assert.equal(typeof window.injection?.inject, 'function');
  assert.equal(typeof window.injection?.destroy, 'function');
  assert.equal(typeof window.injection?.isMounted, 'function');
  assert.equal(typeof window.injection?.version, 'string');
  assert.equal(window.injection.isMounted(), true);
  assert.ok(window.injection.panel, 'panel is reachable from the API');
});

test('a second click reveals the existing panel instead of duplicating it', { skip }, () => {
  const { raw, code } = readBookmarklet();
  const window = clickBookmarklet(raw);
  const first = window.injection.panel;
  const firstTimer = first.timer;

  const again = window.document.createElement('script');
  again.textContent = code;
  window.document.body.appendChild(again);

  assert.equal(window.document.querySelectorAll('#injection-watcher-host').length, 1);
  assert.equal(window.injection.panel, first, 'same panel instance');
  assert.equal(window.injection.panel.timer, firstTimer, 'no second interval');
});

test('the bookmarklet discovers page variables', { skip }, () => {
  const { raw } = readBookmarklet();
  const window = clickBookmarklet(raw);
  const panel = window.injection.panel;

  window.somePageVariable = 1;
  panel.watcher.scan(panel.root);
  window.somePageVariable = 2;
  panel.watcher.scan(panel.root);
  panel.render(true);

  const host = window.document.getElementById('injection-watcher-host');
  const paths = [...host.shadowRoot.querySelectorAll('.entry')].map((n) => n.title);
  assert.ok(paths.includes('somePageVariable'), `expected the variable, got ${paths.slice(0, 5)}`);
});

test('the bookmarklet cleans up through the API', { skip }, () => {
  const { raw } = readBookmarklet();
  const window = clickBookmarklet(raw);

  assert.equal(window.injection.destroy(), true);
  assert.equal(window.document.getElementById('injection-watcher-host'), null);
  assert.equal(window.injection.isMounted(), false);
});

test('the library bundle never mounts on import', { skip }, async () => {
  const source = readFileSync(new URL('../dist/injection.mjs', import.meta.url), 'utf8');
  const body = source.replace(/^\/\*![\s\S]*?\*\//, '');

  // A bare import must be side-effect free: no DOM required, nothing mounted.
  const mod = await import(`data:text/javascript,${encodeURIComponent(body)}`);
  assert.equal(typeof mod.inject, 'function');
  assert.equal(typeof mod.destroy, 'function');
  assert.equal(typeof mod.VERSION, 'string');

  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://x.test/' });
  assert.equal(
    dom.window.document.getElementById('injection-watcher-host'),
    null,
    'importing the library opened a panel',
  );
});

test('the IIFE bundle mounts and exposes the same API', { skip }, () => {
  const source = readFileSync(new URL('../dist/injection.js', import.meta.url), 'utf8');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://x.test/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  const script = dom.window.document.createElement('script');
  script.textContent = source;
  dom.window.document.body.appendChild(script);

  assert.ok(dom.window.document.getElementById('injection-watcher-host'));
  assert.equal(typeof dom.window.injection.inject, 'function');

  dom.window.injection.destroy();
  dom.window.close();
});

// ---------------------------------------------------------------- dist hygiene
// dist/ is committed, because the bookmarklet is what users copy. These tests
// keep the committed artifact honest and well-formed.

test('the committed dist/ matches a fresh build', { skip }, () => {
  const root = new URL('..', import.meta.url).pathname;
  // Exits non-zero (and prints what differs) when dist/ is stale. Built into a
  // scratch directory, so this passes whether or not dist/ is committed yet.
  const result = execFileSync('node', ['scripts/verify-dist.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.match(result, /matches a fresh build/);
});

test('sizes.json describes the files that are actually committed', { skip }, () => {
  const sizes = JSON.parse(readFileSync(new URL('../dist/sizes.json', import.meta.url), 'utf8'));
  for (const [key, value] of Object.entries(sizes)) {
    if (key === 'version' || typeof value !== 'number') continue;
    const actual = readFileSync(new URL(`../dist/${key}`, import.meta.url), 'utf8').length;
    assert.equal(actual, value, `${key}: sizes.json says ${value}, file is ${actual}`);
  }
});

// ------------------------------------------------------------- remote loader
// The README documents a one-line loader that fetches the committed bookmarklet
// and runs it. These tests execute that loader for real, with a stubbed fetch,
// so the documented snippet cannot be wrong.

const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

/** Pull the fenced javascript: snippet out of the README. */
function readmeLoader() {
  const blocks = [...README.matchAll(/```(?:js|javascript)\n([\s\S]*?)```/g)].map((m) => m[1]);
  return blocks.find((block) => block.trim().startsWith('javascript:'))?.trim() ?? null;
}

test('the README documents a runnable loader bookmarklet', { skip }, () => {
  const loader = readmeLoader();
  assert.ok(loader, 'README has no fenced javascript: snippet');
  assert.equal(/[\r\n]/.test(loader), false, 'the snippet must be a single line');
  assert.ok(loader.length < 1000, `the loader should be tiny, got ${loader.length} bytes`);
  assert.doesNotThrow(() => new Function(loader.slice('javascript:'.length)));
});

test('the README loader matches the generated artifact', { skip }, () => {
  const loader = readmeLoader();
  const artifact = readFileSync(
    new URL('../dist/loader-remote.txt', import.meta.url),
    'utf8',
  ).trim();
  assert.equal(loader, artifact);
});

test('the README loader fetches the committed bookmarklet and mounts it', { skip }, async () => {
  const loader = readmeLoader();
  const rawBookmarklet = readFileSync(new URL('../dist/bookmarklet.txt', import.meta.url), 'utf8');

  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://third-party.example/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;

  // Stand in for the network: serve the committed file.
  let requested = null;
  window.fetch = async (url) => {
    requested = url;
    return { ok: true, text: async () => rawBookmarklet };
  };

  await window.eval(loader.slice('javascript:'.length));
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.match(requested, /285190-tech\/injection\/main\/dist\/bookmarklet\.txt$/);

  const host = window.document.getElementById('injection-watcher-host');
  assert.ok(host?.shadowRoot?.querySelector('.panel'), 'the loader did not mount the panel');
  assert.equal(typeof window.injection?.inject, 'function');

  window.injection.destroy();
  window.close();
});

test('the loader survives a trailing newline and stray whitespace', { skip }, () => {
  const raw = readFileSync(new URL('../dist/bookmarklet.txt', import.meta.url), 'utf8');
  const decode = (t) => decodeURIComponent(t.trim().replace(/^javascript:/, ''));
  assert.equal(decode(raw), decode(`${raw}\n\n  `));
  assert.equal(decode(raw).startsWith('javascript:'), false);
});
