/**
 * DOM integration tests. These pin the defects that only appear once the panel
 * is actually mounted: duplicate injection, scroll resets, HTML injection,
 * clobbered page handlers, and edits that write into orphaned objects.
 *
 * Each test watches a dedicated `app` object rather than the whole jsdom window,
 * so assertions are about the panel's behaviour and not jsdom's own globals.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { inject, destroy, isMounted } from '../src/index.js';

/** Track panels so a failing assertion can never leak an interval. */
const live = new Set();
test.afterEach(() => {
  for (const panel of live) {
    if (panel.host) panel.destroy();
  }
  live.clear();
});

function track(panel) {
  live.add(panel);
  return panel;
}

/** Boot a fresh jsdom "page" exposing a clean `app` state object. */
function bootPage(state = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://example.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.app = structuredClone(state);
  return { dom, window, app: window.app };
}

function mount(window) {
  const panel = track(inject({ window, root: window.app, interval: 60_000 }));
  const shadow = window.document.getElementById('injection-watcher-host').shadowRoot;
  return { panel, shadow };
}

/** Force one synchronous scan + paint. */
function refresh(panel) {
  panel.watcher.scan(panel.root);
  panel.render(true);
}

function entryFor(shadow, path) {
  return [...shadow.querySelectorAll('.entry')].find((node) => node.title === path);
}

function click(window, node) {
  node.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
}

test('mount renders a panel with the expected controls', () => {
  const { window } = bootPage();
  const { panel, shadow } = mount(window);

  assert.ok(shadow.querySelector('.panel'), 'panel root exists');
  assert.match(shadow.querySelector('.brand').textContent, /Injection/);
  assert.equal(shadow.querySelectorAll('.winbtn').length, 4);
  for (const label of ['Copy path', 'Export all', 'Clear', 'Reset']) {
    assert.ok(
      [...shadow.querySelectorAll('.actions .btn')].some((b) => b.textContent === label),
      `missing action: ${label}`,
    );
  }
  assert.ok(shadow.querySelector('.foot input.search'));
  assert.equal(shadow.querySelector('select').value, '3', 'depth select reflects the default');

  panel.destroy();
});

test('mount restores saved preferences, including the deepest supported scan depth', () => {
  const { window } = bootPage();
  window.localStorage.setItem(
    'injection-watcher:v2',
    JSON.stringify({ depth: 6, filter: 'coins', width: 640, height: 420, left: 120, top: 90 }),
  );
  const { panel, shadow } = mount(window);

  assert.equal(panel.watcher.options.maxDepth, 6);
  assert.equal(shadow.querySelector('.foot select').value, '6');
  assert.equal(shadow.querySelector('.foot input.search').value, 'coins');
  assert.equal(panel.panel.style.width, '640px');
  assert.equal(panel.panel.style.height, '420px');
  assert.equal(panel.panel.style.left, '120px');
  assert.equal(panel.panel.style.top, '90px');

  const search = shadow.querySelector('.foot input.search');
  search.value = 'updated filter';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(
    JSON.parse(window.localStorage.getItem('injection-watcher:v2')).filter,
    'updated filter',
  );

  panel.setDepth(4);
  assert.equal(JSON.parse(window.localStorage.getItem('injection-watcher:v2')).depth, 4);
  panel.destroy();
});

test('inject() is idempotent: no duplicate panel and no duplicate timer', () => {
  const { window } = bootPage();
  const { panel } = mount(window);
  const firstTimer = panel.timer;

  const second = inject({ window, root: window.app });
  const third = inject({ window, root: window.app });

  assert.equal(panel, second, 'same instance returned');
  assert.equal(second, third);
  assert.equal(window.document.querySelectorAll('#injection-watcher-host').length, 1);
  assert.equal(panel.timer, firstTimer, 'no second interval was created');
  assert.equal(isMounted(window), true);

  panel.destroy();
});

test('destroy() fully tears down and allows a clean re-inject', () => {
  const { window } = bootPage();
  const { panel } = mount(window);
  const { abort } = panel;

  panel.destroy();

  assert.equal(window.document.querySelectorAll('#injection-watcher-host').length, 0);
  assert.equal(abort.signal.aborted, true, 'listeners were removed via AbortController');
  assert.equal(isMounted(window), false);
  assert.equal(destroy(window), false, 'destroy() is safe to call twice');

  const again = track(inject({ window, root: window.app }));
  assert.notEqual(again, panel);
  assert.equal(window.document.querySelectorAll('#injection-watcher-host').length, 1);
  again.destroy();
});

test('does not install document-level pointer handlers', () => {
  const { window } = bootPage();
  const originalMove = function originalMove() {};
  window.document.onmousemove = originalMove;
  window.document.onmouseup = null;

  const panel = track(inject({ window, root: window.app }));

  assert.equal(window.document.onmousemove, originalMove, 'page handler untouched');
  assert.equal(window.document.onmouseup, null, 'no handler was added');

  panel.destroy();
  assert.equal(window.document.onmousemove, originalMove, 'handler survives teardown');
});

test('page-level mousemove listeners keep working after the panel is destroyed', () => {
  const { window } = bootPage();
  let pageMoves = 0;
  window.document.addEventListener('mousemove', () => {
    pageMoves += 1;
  });

  const panel = track(inject({ window, root: window.app }));
  panel.destroy();

  window.document.dispatchEvent(new window.MouseEvent('mousemove', { clientX: 10, clientY: 10 }));
  assert.equal(pageMoves, 1);
});

test('dynamic values are rendered as text, never as HTML', () => {
  const { window, app } = bootPage({ lastPrompt: 'safe' });
  const { panel, shadow } = mount(window);

  app.lastPrompt = '<img src=x onerror="window.__pwned=1">';
  refresh(panel);

  assert.equal(shadow.querySelectorAll('img').length, 0, 'no element was created from the value');
  assert.equal(window.__pwned, undefined);
  assert.ok(shadow.textContent.includes('<img'), 'the raw text is still shown to the user');

  panel.destroy();
});

test('a markup-looking key name cannot inject elements', () => {
  const { window, app } = bootPage({ irrelevant: 0 });
  const { panel, shadow } = mount(window);

  app['<b>owned</b>'] = 1;
  refresh(panel);
  app['<b>owned</b>'] = 2;
  refresh(panel);

  assert.equal(shadow.querySelectorAll('b').length, 0);
  assert.ok(shadow.textContent.includes('<b>owned</b>'));

  panel.destroy();
});

test('editing writes to the live object after the page replaces it', () => {
  const { window, app } = bootPage({ game: { cookies: 1 } });
  const { panel, shadow } = mount(window);

  app.game.cookies = 2;
  refresh(panel);
  app.game = { cookies: 2 }; // page swaps the object out
  refresh(panel);

  click(window, entryFor(shadow, 'game.cookies'));
  const input = shadow.querySelector('.editbar input');
  assert.ok(input, 'editor opened');
  input.value = '42';
  click(window, shadow.querySelector('.editbar .btn'));

  assert.equal(app.game.cookies, 42, 'live object received the write');
  assert.match(shadow.querySelector('.msg').textContent, /written to page/);

  panel.destroy();
});

test('an edit that cannot be written reports an error instead of a success flash', () => {
  const { window, app } = bootPage();
  const { panel, shadow } = mount(window);
  // A read-only scalar that changes underneath us (a frozen config object being
  // rebuilt by the page is the usual source).
  let fixed = 1;
  Object.defineProperty(app, 'fixed', {
    get: () => fixed,
    enumerable: true,
    configurable: true,
  });
  panel.watcher.scan(panel.root);
  fixed = 2;
  refresh(panel);

  assert.ok(entryFor(shadow, 'fixed'), 'row exists for the read-only value');

  click(window, entryFor(shadow, 'fixed'));
  const input = shadow.querySelector('.editbar input');
  input.value = '2';
  click(window, shadow.querySelector('.editbar .btn'));

  assert.match(shadow.querySelector('.msg').textContent, /not written/);
  assert.match(shadow.querySelector('.msg').textContent, /read-only/);

  panel.destroy();
});

test('invalid input is refused with a message rather than coerced', () => {
  const { window, app } = bootPage({ count: 1 });
  const { panel, shadow } = mount(window);
  app.count = 2;
  refresh(panel);

  click(window, entryFor(shadow, 'count'));
  const input = shadow.querySelector('.editbar input');
  input.value = 'not a number';
  click(window, shadow.querySelector('.editbar .btn'));

  assert.equal(app.count, 2, 'page value untouched');
  assert.match(shadow.querySelector('.msg').textContent, /not a finite number/);
  assert.equal(input.classList.contains('bad'), true);

  panel.destroy();
});

test('deleted variables show a ghost row that cannot be written', () => {
  const { window, app } = bootPage({ tempSession: 'a' });
  const { panel, shadow } = mount(window);
  app.tempSession = 'b';
  refresh(panel);
  delete app.tempSession;
  refresh(panel);

  const entry = entryFor(shadow, 'tempSession');
  assert.ok(entry, 'deletion is listed');
  click(window, entry);

  assert.equal(shadow.querySelector('.editbar input'), null, 'no editor for a deleted value');
  assert.match(shadow.textContent, /removed from the page/);
  assert.equal('tempSession' in app, false, 'ghost was not resurrected');

  panel.destroy();
});

test('re-rendering preserves scroll position and does not rebuild every row', () => {
  const { window, app } = bootPage();
  const { panel, shadow } = mount(window);
  for (let i = 0; i < 40; i++) app['k' + i] = 0;
  refresh(panel);
  for (let i = 0; i < 40; i++) app['k' + i] = 1;
  refresh(panel);

  const log = shadow.querySelector('.log');
  const firstRow = log.querySelector('.entry');
  log.scrollTop = 120;

  app.someUnrelated = 1;
  panel.watcher.scan(panel.root);
  panel.render();

  assert.equal(log.scrollTop, 120, 'scroll position survives a refresh');
  assert.ok(log.contains(firstRow), 'unrelated refresh did not rebuild the list');

  panel.destroy();
});

test('an idle render does not touch the DOM', () => {
  const { window, app } = bootPage({ a: 1 });
  const { panel, shadow } = mount(window);
  app.a = 2;
  refresh(panel);

  const log = shadow.querySelector('.log');
  const observer = new window.MutationObserver(() => {});
  observer.observe(log, { childList: true, subtree: true, characterData: true });

  for (let i = 0; i < 5; i++) panel.render();

  assert.equal(observer.takeRecords().length, 0, 'idle renders made no mutations');
  observer.disconnect();
  panel.destroy();
});

test('clear works even while an input is focused', () => {
  const { window, app } = bootPage({ a: 1 });
  const { panel, shadow } = mount(window);
  app.a = 2;
  refresh(panel);

  click(window, entryFor(shadow, 'a'));
  shadow.querySelector('.editbar input').focus();

  panel.clearHistory();

  assert.equal(shadow.querySelectorAll('.entry').length, 0, 'list cleared immediately');
  assert.equal(panel.watcher.history.size, 0);

  panel.destroy();
});

test('search filter narrows rows without losing the baseline', () => {
  const { window, app } = bootPage({ cookies: 0, bananas: 0 });
  const { panel, shadow } = mount(window);
  app.cookies = 1;
  app.bananas = 1;
  refresh(panel);

  assert.equal(shadow.querySelectorAll('.entry').length, 2);

  const search = shadow.querySelector('input.search');
  search.value = 'cook';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));

  assert.deepEqual(
    [...shadow.querySelectorAll('.entry')].map((n) => n.title),
    ['cookies'],
  );
  assert.equal(panel.watcher.history.size, 2, 'history is intact, only the view filtered');

  panel.destroy();
});

test('pause stops painting but keeps recording so order is preserved', () => {
  const { window, app } = bootPage({ a: 0 });
  const { panel } = mount(window);
  panel.togglePause(true);

  const before = panel.watcher.history.size;
  app.a = 5;
  panel.watcher.scan(panel.root);
  panel.render();

  assert.equal(panel.watcher.history.size, before + 1, 'change was recorded while paused');
  assert.equal(panel.statusChip.textContent, 'paused');

  panel.togglePause(false);
  assert.equal(panel.statusChip.textContent, 'live');

  panel.destroy();
});

test('the panel is isolated in a shadow root', () => {
  const { window } = bootPage();
  const { panel } = mount(window);
  const host = window.document.getElementById('injection-watcher-host');

  assert.ok(host.shadowRoot, 'shadow root in use');
  assert.equal(window.document.querySelectorAll('.panel').length, 0, 'panel not in the light DOM');
  assert.equal(window.document.querySelectorAll('style').length, 0, 'styles do not leak');
  assert.equal(window.app === undefined, false, 'page state untouched');

  panel.destroy();
});

test('copy falls back to execCommand when Clipboard API is unavailable', async () => {
  const { window, app } = bootPage({ count: 0 });
  const { panel, shadow } = mount(window);
  app.count = 1;
  refresh(panel);
  click(window, entryFor(shadow, 'count'));
  let copiedText = '';
  window.document.execCommand = (command) => {
    assert.equal(command, 'copy');
    copiedText = window.document.querySelector('textarea[readonly]').value;
    return true;
  };

  await panel.copy('fallback payload', 'copied');

  assert.equal(copiedText, 'fallback payload');
  assert.match(shadow.querySelector('.msg').textContent, /copied/);
  assert.equal(
    window.document.querySelectorAll('textarea').length,
    0,
    'temporary textarea removed',
  );
  panel.destroy();
});

test('drag moves the panel without touching page state', () => {
  const { window } = bootPage();
  const { panel, shadow } = mount(window);
  const titlebar = shadow.querySelector('.titlebar');

  panel.panel.getBoundingClientRect = () => ({ left: 80, top: 80, width: 470, height: 288 });

  let captured = null;
  titlebar.setPointerCapture = (id) => {
    captured = id;
  };
  titlebar.releasePointerCapture = (id) => {
    if (captured === id) captured = null;
  };
  titlebar.hasPointerCapture = (id) => captured === id;

  const pointer = (type, x, y) => {
    const event = new window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    return event;
  };

  titlebar.dispatchEvent(pointer('pointerdown', 100, 100));
  assert.equal(captured, 1, 'pointer was captured by the title bar itself');

  titlebar.dispatchEvent(pointer('pointermove', 160, 140));

  assert.equal(panel.panel.style.left, '140px');
  assert.equal(panel.panel.style.top, '120px');

  titlebar.dispatchEvent(pointer('pointerup', 160, 140));
  assert.equal(captured, null, 'capture released on pointerup');

  panel.destroy();
});
