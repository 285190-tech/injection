/**
 * scripts/smoke.mjs — end-to-end check of the *shipped bundle* in jsdom.
 *
 * Runs both build formats: the ESM bundle via dynamic import, and the IIFE
 * bundle evaluated as a classic script (which is how bookmarklets run).
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

function page() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://example.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  dom.window.app = { game: { cookies: 0 }, flag: false };
  return dom.window;
}

// ---- 1. ESM bundle -------------------------------------------------------
const esmSource = await readFile(new URL('../dist/injection.mjs', import.meta.url), 'utf8');
const win = page();

const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(
  esmSource.replace(/^\/\*![\s\S]*?\*\//, ''),
)}`;
const esm = await import(dataUrl);
assert.equal(typeof esm.inject, 'function', 'ESM bundle exports inject()');

const panel = esm.inject({ window: win, root: win.app, interval: 60_000 });
assert.ok(win.document.getElementById('injection-watcher-host'), 'panel mounted from ESM bundle');

const shadow = win.document.getElementById('injection-watcher-host').shadowRoot;
win.app.game.cookies = 5;
panel.watcher.scan(panel.root);
panel.render(true);
assert.ok(
  [...shadow.querySelectorAll('.entry')].some((n) => n.title === 'game.cookies'),
  'bundle detected a change in page state',
);
panel.destroy();
assert.equal(
  win.document.getElementById('injection-watcher-host'),
  null,
  'bundle tears down cleanly',
);

// ---- 2. IIFE bundle -----------------------------------------------------
const iifeSource = await readFile(new URL('../dist/injection.js', import.meta.url), 'utf8');
const win2 = page();
win2.__INJECTION_AUTO__ = true;
win2.eval(iifeSource);
assert.ok(
  win2.document.getElementById('injection-watcher-host'),
  'IIFE bundle self-mounted via __INJECTION_AUTO__',
);

// Re-running the injection must not create a second panel or timer.
const first = win2.__injection__.panel;
win2.eval(iifeSource);
assert.equal(win2.__injection__.panel, first, 're-injection reuses the live panel');
assert.equal(win2.document.querySelectorAll('#injection-watcher-host').length, 1);
first.destroy();

console.log('smoke: both bundles work (ESM exports + IIFE auto-mount + singleton)');
