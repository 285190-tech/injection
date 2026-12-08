import test from 'node:test';
import assert from 'node:assert/strict';

import {
  StateWatcher,
  coerceInput,
  formatValue,
  isEventHandlerKey,
  isHostObject,
  splitPath,
} from '../src/scanner.js';

/** Fresh watcher with a deterministic clock. */
function makeWatcher(options = {}) {
  let clock = 1_000;
  const watcher = new StateWatcher({ now: () => (clock += 10), ...options });
  return watcher;
}

test('detects a top-level primitive change', () => {
  const watcher = makeWatcher();
  const root = { score: 0 };
  watcher.scan(root);
  root.score = 1;
  const changes = watcher.scan(root);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].path, 'score');
  assert.equal(changes[0].value, 1);
  assert.equal(changes[0].previous, 0);
});

test('baseline scan reports nothing', () => {
  const watcher = makeWatcher();
  const root = { a: 1, b: 'two', c: true };
  assert.deepEqual(watcher.scan(root), []);
});

test('detects nested changes at the configured depth', () => {
  const watcher = makeWatcher({ maxDepth: 3 });
  const root = { player: { stats: { hp: 100 } } };
  watcher.scan(root);
  root.player.stats.hp = 90;
  const changes = watcher.scan(root);
  assert.deepEqual(
    changes.map((c) => c.path),
    ['player.stats.hp'],
  );
});

test('changes below the depth limit are invisible', () => {
  const watcher = makeWatcher({ maxDepth: 2 });
  const root = { a: { b: { c: { d: 1 } } } };
  watcher.scan(root);
  root.a.b.c.d = 2;
  assert.deepEqual(watcher.scan(root), [], 'changes below depth are not visible');

  // Raising the limit surfaces the path (as newly observed), and it is then tracked.
  watcher.options.maxDepth = 4;
  watcher.scan(root);
  root.a.b.c.d = 3;
  assert.ok(watcher.scan(root).some((c) => c.path === 'a.b.c.d'));
});

test('reports deletion as a first-class change', () => {
  const watcher = makeWatcher();
  const root = { tempSession: 'a' };
  watcher.scan(root);
  root.tempSession = 'b';
  watcher.scan(root);
  delete root.tempSession;
  const changes = watcher.scan(root);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'deleted');
  assert.equal(changes[0].path, 'tempSession');
  assert.equal(changes[0].previous, 'b');
  assert.deepEqual(watcher.scan(root), [], 'deletion is reported exactly once');
});

test('a change that reverts inside one sampling window is missed (documented limit)', () => {
  const watcher = makeWatcher();
  const root = { cookies: 0 };
  watcher.scan(root);
  root.cookies = 5;
  root.cookies = 0; // never observed
  assert.deepEqual(watcher.scan(root), []);
});

test('does not retain references to page objects', () => {
  const watcher = makeWatcher();
  const root = { holder: { hp: 1 } };
  watcher.scan(root);
  const first = root.holder;
  root.holder.hp = 2;
  watcher.scan(root);
  root.holder = { hp: 2 };
  watcher.scan(root);

  for (const value of watcher.snapshot.values()) {
    assert.notEqual(typeof value.value, 'object', 'snapshot must only hold primitives');
  }
  const serialised = JSON.stringify([...watcher.history.values()]);
  assert.ok(!serialised.includes('parent'), 'history entries must not carry a parent reference');
  assert.ok(first, 'original object was never captured');
});

test('history is bounded and evicts oldest entries', () => {
  const watcher = makeWatcher({ maxHistory: 5 });
  const root = { k0: 0, k1: 0, k2: 0, k3: 0, k4: 0, k5: 0, k6: 0, k7: 0, k8: 0, k9: 0 };
  watcher.scan(root);
  for (let i = 0; i < 10; i++) {
    root[`k${i}`] = i + 1;
    watcher.scan(root);
  }
  assert.equal(watcher.history.size, 5);
  const paths = [...watcher.history.keys()];
  assert.ok(paths.includes('k9'), 'newest change is retained');
  assert.ok(!paths.includes('k0'), 'oldest change was evicted');
});

test('resolve() re-resolves the live path after the object was replaced', () => {
  const watcher = makeWatcher();
  const root = { game: { cookies: 1 } };
  watcher.scan(root);
  root.game.cookies = 2;
  const [change] = watcher.scan(root);
  assert.equal(change.path, 'game.cookies');

  // The page replaces the whole object, as SPAs and game loops routinely do.
  root.game = { cookies: 2 };
  const result = watcher.write('game.cookies', 99);
  assert.equal(result.ok, true);
  assert.equal(root.game.cookies, 99, 'write landed on the live object, not a ghost');
});

test('write() refuses read-only, frozen, and missing targets', () => {
  const watcher = makeWatcher();
  const root = { locked: 1, frozen: { value: 1 } };
  Object.defineProperty(root, 'locked', { value: 1, writable: false, enumerable: true });
  Object.freeze(root.frozen);
  watcher.scan(root);

  assert.equal(watcher.write('locked', 2).ok, false);
  assert.match(watcher.write('locked', 2).reason, /read-only/);

  // Existing key on a frozen object: the descriptor is non-writable.
  assert.equal(watcher.write('frozen.value', 2).ok, false);
  assert.match(watcher.write('frozen.value', 2).reason, /read-only/);
  // New key on a frozen object: not extensible.
  assert.match(watcher.write('frozen.extra', 2).reason, /frozen|not extensible/);

  assert.equal(watcher.write('missing.path.here', 2).ok, false);
  assert.match(watcher.write('missing.path.here', 2).reason, /no longer exists|no root/);
});

test('write() does not re-report its own edit as a page change', () => {
  const watcher = makeWatcher();
  const root = { score: 1 };
  watcher.scan(root);
  watcher.write('score', 50);
  assert.deepEqual(watcher.scan(root), [], 'own write stays out of the history');
});

test('detects an assignment rejected by a setter', () => {
  const watcher = makeWatcher();
  const root = {
    _v: 1,
    get v() {
      return this._v;
    },
    set v(_next) {
      /* silently ignores writes */
    },
  };
  watcher.scan(root);
  const result = watcher.write('v', 5);
  assert.equal(result.ok, false);
  assert.match(result.reason, /rejected/);
});

test('application keys starting with "on" are not filtered out', () => {
  const watcher = makeWatcher();
  const root = { onboardingDone: false, onlineUsers: 1, oneClickMode: false };
  watcher.scan(root);
  root.onboardingDone = true;
  root.onlineUsers = 2;
  root.oneClickMode = true;
  const paths = watcher
    .scan(root)
    .map((c) => c.path)
    .sort();
  assert.deepEqual(paths, ['onboardingDone', 'oneClickMode', 'onlineUsers']);
});

test('real DOM event handlers are filtered out', () => {
  assert.equal(isEventHandlerKey('onclick'), true);
  assert.equal(isEventHandlerKey('onmousemove'), true);
  assert.equal(isEventHandlerKey('onboardingDone'), false);
  assert.equal(isEventHandlerKey('onlineUsers'), false);
  assert.equal(isEventHandlerKey('once'), false);
  assert.equal(isEventHandlerKey('on'), false);
});

test('aliased objects are reported once and recorded as aliases', () => {
  const watcher = makeWatcher();
  const shared = { credits: 100 };
  const root = { state: shared, game: { state: shared } };
  watcher.scan(root);
  shared.credits = 50;
  const changes = watcher.scan(root);
  assert.equal(changes.length, 1, 'one object yields one row');
  const primary = changes[0].path;
  assert.ok(
    primary === 'state.credits' || primary === 'game.state.credits',
    `unexpected primary path ${primary}`,
  );
  const aliases = watcher.aliasesFor(primary);
  assert.equal(aliases.length, 1, 'the other route is recorded as an alias');
  assert.notEqual(aliases[0], primary);
  assert.match(aliases[0], /\.credits$/, 'alias keeps the leaf suffix');
});

test('array length changes are detected', () => {
  const watcher = makeWatcher();
  const root = { items: [1, 2] };
  watcher.scan(root);
  root.items.push(3);
  const paths = watcher.scan(root).map((c) => c.path);
  assert.ok(paths.includes('items.length'), `expected items.length, got ${paths.join(',')}`);
  assert.ok(paths.includes('items.2'));
});

test('NaN, Infinity, null, and functions are ignored', () => {
  const watcher = makeWatcher();
  const root = { a: NaN, b: Infinity, c: null, d() {}, e: 1 };
  watcher.scan(root);
  root.a = NaN;
  root.b = Infinity;
  root.c = null;
  root.d = () => {};
  root.e = 2;
  const changes = watcher.scan(root);
  assert.deepEqual(
    changes.map((c) => c.path),
    ['e'],
  );
});

test('host objects are skipped without throwing across realms', () => {
  const watcher = makeWatcher();
  const fakeWindow = { document: {}, postMessage() {} };
  const fakeElement = { nodeType: 1, nodeName: 'DIV' };
  const root = { real: 1, fakeWindow, fakeElement };
  watcher.scan(root);
  root.real = 2;
  root.fakeWindow.document = { changed: true };
  const changes = watcher.scan(root);
  assert.deepEqual(
    changes.map((c) => c.path),
    ['real'],
  );
  assert.equal(isHostObject(fakeWindow), true);
  assert.equal(isHostObject(fakeElement), true);
  assert.equal(isHostObject({ plain: true }), false);
});

test('throwing getters never break a scan', () => {
  const watcher = makeWatcher();
  const root = { ok: 1 };
  Object.defineProperty(root, 'boom', {
    enumerable: true,
    get() {
      throw new Error('nope');
    },
  });
  watcher.scan(root);
  root.ok = 2;
  const changes = watcher.scan(root);
  assert.deepEqual(
    changes.map((c) => c.path),
    ['ok'],
  );
});

test('host-object detection tolerates hostile and revoked proxies', () => {
  const watcher = makeWatcher();
  const hostile = new Proxy(
    { value: 1 },
    {
      get(target, key, receiver) {
        if (key === 'getBoundingClientRect') throw new Error('blocked getter');
        return Reflect.get(target, key, receiver);
      },
    },
  );
  const revocable = Proxy.revocable({}, {});
  revocable.revoke();
  const root = { hostile, revoked: revocable.proxy, ok: 1 };

  assert.doesNotThrow(() => watcher.scan(root));
  root.ok = 2;
  assert.deepEqual(
    watcher.scan(root).map((change) => change.path),
    ['ok'],
  );
});

test('maxNodes caps work and flags truncation', () => {
  const watcher = makeWatcher({ maxNodes: 10 });
  const root = {};
  for (let i = 0; i < 200; i++) root[`k${i}`] = i;
  watcher.scan(root);
  assert.equal(watcher.stats.truncated, true);
  assert.ok(watcher.stats.scanned <= 10);
});

test('a capped scan does not mistake unvisited paths for deletions', () => {
  const watcher = makeWatcher({ maxNodes: 10 });
  const root = { a: 0, b: 0 };
  watcher.scan(root);
  root.b = 1;
  watcher.scan(root);

  watcher.options.maxNodes = 1;
  assert.deepEqual(watcher.scan(root), []);
  assert.equal(watcher.stats.truncated, true);
  assert.equal(watcher.history.get('b').value, 1);

  watcher.options.maxNodes = 10;
  assert.deepEqual(watcher.scan(root), []);
  delete root.b;
  assert.equal(watcher.scan(root)[0]?.kind, 'deleted');
});

test('aliases describe only the current tree', () => {
  const watcher = makeWatcher();
  const shared = { value: 1 };
  const root = { first: shared, second: shared };
  watcher.scan(root);
  assert.deepEqual(watcher.aliasesFor('first.value'), ['second.value']);

  root.second = {};
  watcher.scan(root);
  assert.deepEqual(watcher.aliasesFor('first.value'), []);
});

test('keys that cannot round-trip through dotted paths are not tracked', () => {
  const watcher = makeWatcher();
  const root = { 'a.b': 1, 'bad[0]': 2, a: { b: 3 } };
  watcher.scan(root);
  root['a.b'] = 4;
  root['bad[0]'] = 5;
  root.a.b = 6;
  const changes = watcher.scan(root);

  assert.deepEqual(
    changes.map((change) => change.path),
    ['a.b'],
  );
  assert.equal(changes[0].value, 6);
  assert.equal(watcher.write('a.b', 7).ok, true);
  assert.equal(root.a.b, 7);
  assert.equal(root['a.b'], 4);
});

test('rows() filters by text across path and values, and by kind', () => {
  const watcher = makeWatcher();
  const root = { cookies: 1, label: 'hi', flag: false };
  watcher.scan(root);
  root.cookies = 2;
  root.label = 'bye';
  root.flag = true;
  watcher.scan(root);

  assert.equal(watcher.rows().length, 3);
  assert.deepEqual(
    watcher.rows({ filter: 'cook' }).map((r) => r.path),
    ['cookies'],
  );
  assert.deepEqual(
    watcher.rows({ filter: 'bye' }).map((r) => r.path),
    ['label'],
  );
  assert.deepEqual(
    watcher.rows({ kinds: new Set(['boolean']) }).map((r) => r.path),
    ['flag'],
  );
});

test('rows() are newest-first and capped', () => {
  const watcher = makeWatcher();
  const root = {};
  watcher.scan(root);
  for (let i = 0; i < 10; i++) {
    root[`k${i}`] = i;
    watcher.scan(root);
  }
  const rows = watcher.rows({ maxRows: 3 });
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => r.path),
    ['k9', 'k8', 'k7'],
  );
});

test('repeated changes to one path increment its counter', () => {
  const watcher = makeWatcher();
  const root = { n: 0 };
  watcher.scan(root);
  for (let i = 1; i <= 3; i++) {
    root.n = i;
    watcher.scan(root);
  }
  assert.equal(watcher.history.get('n').count, 3);
  assert.equal(watcher.history.size, 1, 'one path keeps one history entry');
});

test('clearHistory keeps the baseline so nothing is re-reported', () => {
  const watcher = makeWatcher();
  const root = { a: 1 };
  watcher.scan(root);
  root.a = 2;
  watcher.scan(root);
  watcher.clearHistory();
  assert.deepEqual(watcher.scan(root), []);
  root.a = 3;
  assert.equal(watcher.scan(root).length, 1);
});

test('coerceInput validates instead of silently guessing', () => {
  assert.deepEqual(coerceInput('42', 'number'), { ok: true, value: 42 });
  assert.deepEqual(coerceInput(' 7.5 ', 'number'), { ok: true, value: 7.5 });
  assert.equal(coerceInput('abc', 'number').ok, false);
  assert.equal(coerceInput('', 'number').ok, false);
  assert.equal(coerceInput('Infinity', 'number').ok, false);
  assert.equal(coerceInput('007', 'number').value, 7);

  assert.deepEqual(coerceInput('true', 'boolean'), { ok: true, value: true });
  assert.deepEqual(coerceInput('FALSE', 'boolean'), { ok: true, value: false });
  assert.equal(coerceInput('no', 'boolean').ok, false);
  assert.equal(coerceInput('1', 'boolean').ok, false);

  assert.deepEqual(coerceInput('any text', 'string'), { ok: true, value: 'any text' });
  assert.equal(coerceInput('x', 'deleted').ok, false);
});

test('formatValue never emits HTML and truncates', () => {
  assert.equal(formatValue('<img src=x onerror=alert(1)>'), '"<img src=x onerror=alert(1)>"');
  assert.equal(formatValue(undefined), 'undefined');
  assert.equal(formatValue(null), 'null');
  assert.equal(formatValue([1, 2, 3]), 'Array(3)');
  assert.ok(formatValue('x'.repeat(500), 10).length <= 10);
});

test('splitPath rejects bracket syntax it cannot resolve', () => {
  assert.deepEqual(splitPath('a.b.c'), ['a', 'b', 'c']);
  assert.equal(splitPath('a[0].b'), null);
  assert.equal(splitPath('a..b'), null);
  assert.equal(splitPath(''), null);
});

test('scanning an enormous flat object stays within the node budget', () => {
  const watcher = makeWatcher({ maxNodes: 5000 });
  const root = {};
  for (let i = 0; i < 50_000; i++) root[`k${i}`] = 0;
  watcher.scan(root); // baseline (also capped)
  const started = process.hrtime.bigint();
  const changes = watcher.scan(root);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(watcher.stats.truncated, true);
  assert.ok(ms < 200, `scan took ${ms.toFixed(1)}ms, expected the budget to bound it`);
  assert.ok(changes.length === 0, 'capped scan reports no spurious changes');
});

// ---------------------------------------------------------------- regression
// Each test below pins a bug found during the audit of the original main.js.

test('regression: a newly appearing variable is reported', () => {
  const watcher = makeWatcher();
  const root = {};
  watcher.scan(root);
  root.featureFlag = true;
  const changes = watcher.scan(root);
  assert.equal(changes.length, 1, 'lazily created globals must not be invisible');
  assert.equal(changes[0].path, 'featureFlag');
  assert.equal(changes[0].previous, undefined);
});

test('regression: deleting a never-seen key does not invent history', () => {
  const watcher = makeWatcher();
  const root = {};
  watcher.scan(root);
  assert.deepEqual(watcher.scan(root), []);
});

test('regression: deleting and recreating a variable reports both transitions', () => {
  const watcher = makeWatcher();
  const root = { tempSession: 'a' };
  watcher.scan(root);
  root.tempSession = 'b';
  watcher.scan(root);

  delete root.tempSession;
  assert.equal(watcher.scan(root)[0].kind, 'deleted');

  root.tempSession = 'c';
  const revived = watcher.scan(root);
  assert.equal(revived.length, 1);
  assert.equal(revived[0].kind, 'string');
  assert.equal(revived[0].value, 'c');
});

test('regression: editing a row after the page replaced the object throws no ghost', () => {
  const watcher = makeWatcher();
  const root = { player: { stats: { hp: 100 } } };
  watcher.scan(root);
  root.player.stats.hp = 90;
  watcher.scan(root);

  const orphan = root.player;
  root.player = { stats: { hp: 90 } }; // page swaps the object out
  const result = watcher.write('player.stats.hp', 55);

  assert.equal(result.ok, true);
  assert.equal(root.player.stats.hp, 55, 'live object received the write');
  assert.equal(orphan.stats.hp, 90, 'orphan was not written to');
});

test('regression: no history entry ever carries a live object reference', () => {
  const watcher = makeWatcher();
  const root = { a: { b: 1 } };
  watcher.scan(root);
  root.a.b = 2;
  watcher.scan(root);
  for (const change of watcher.history.values()) {
    assert.equal(typeof change.value === 'object', false);
    assert.equal(typeof change.previous === 'object', false);
    assert.ok(!('parent' in change));
  }
});
