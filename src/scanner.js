/**
 * scanner.js — pure state-diffing logic for the Live Variable Watcher.
 *
 * Deliberately free of DOM access so it can be unit-tested in Node and reused
 * anywhere. The UI layer consumes the Diff produced here and never mutates it.
 */

/** Keys on `window` that are noise, not application state. */
export const DEFAULT_IGNORED_KEYS = new Set([
  'window',
  'self',
  'document',
  'name',
  'location',
  'customElements',
  'history',
  'navigation',
  'locationbar',
  'menubar',
  'personalbar',
  'scrollbars',
  'statusbar',
  'toolbar',
  'status',
  'closed',
  'frames',
  'length',
  'top',
  'opener',
  'parent',
  'frameElement',
  'navigator',
  'origin',
  'external',
  'screen',
  'innerWidth',
  'innerHeight',
  'scrollX',
  'pageXOffset',
  'scrollY',
  'pageYOffset',
  'visualViewport',
  'screenX',
  'screenY',
  'outerWidth',
  'outerHeight',
  'devicePixelRatio',
  'clientInformation',
  'screenLeft',
  'screenTop',
  'styleMedia',
  'onsearch',
  'isSecureContext',
  'trustedTypes',
  'performance',
  'onappinstalled',
  'onbeforeinstallprompt',
  'crypto',
  'indexedDB',
  'sessionStorage',
  'localStorage',
  'chrome',
  'caches',
  'cookieStore',
  'scheduler',
  'speechSynthesis',
  'webkitStorageInfo',
  'console',
  'getComputedStyle',
  'matchMedia',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'fetch',
  'queueMicrotask',
  'structuredClone',
  'postMessage',
  'alert',
  'confirm',
  'prompt',
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'open',
  'close',
  'focus',
  'blur',
  'print',
  'scroll',
  'scrollBy',
  'scrollTo',
  'stop',
  'find',
  'getSelection',
  'atob',
  'btoa',
  'Symbol',
  'Reflect',
  'Proxy',
  'Promise',
  'Error',
  'TypeError',
  'JSON',
  'Math',
  'Date',
  'RegExp',
  'Function',
  'Boolean',
  'String',
  'Number',
  'Array',
  'Object',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

/** Real DOM event-handler names. Used to skip handlers without dropping app keys. */
const DOM_EVENT_NAMES = new Set([
  'abort',
  'afterprint',
  'animationend',
  'animationiteration',
  'animationstart',
  'auxclick',
  'beforeinput',
  'beforeprint',
  'beforeunload',
  'blur',
  'cancel',
  'canplay',
  'canplaythrough',
  'change',
  'click',
  'close',
  'compositionend',
  'compositionstart',
  'compositionupdate',
  'contextmenu',
  'copy',
  'cut',
  'dblclick',
  'drag',
  'dragend',
  'dragenter',
  'dragleave',
  'dragover',
  'dragstart',
  'drop',
  'durationchange',
  'emptied',
  'ended',
  'error',
  'focus',
  'focusin',
  'focusout',
  'formdata',
  'fullscreenchange',
  'fullscreenerror',
  'gotpointercapture',
  'hashchange',
  'input',
  'invalid',
  'keydown',
  'keypress',
  'keyup',
  'languagechange',
  'load',
  'loadeddata',
  'loadedmetadata',
  'loadstart',
  'lostpointercapture',
  'message',
  'messageerror',
  'mousedown',
  'mouseenter',
  'mouseleave',
  'mousemove',
  'mouseout',
  'mouseover',
  'mouseup',
  'offline',
  'online',
  'pagehide',
  'pageshow',
  'paste',
  'pause',
  'play',
  'playing',
  'pointercancel',
  'pointerdown',
  'pointerenter',
  'pointerleave',
  'pointermove',
  'pointerout',
  'pointerover',
  'pointerup',
  'popstate',
  'progress',
  'ratechange',
  'rejectionhandled',
  'reset',
  'resize',
  'scroll',
  'scrollend',
  'securitypolicyviolation',
  'seeked',
  'seeking',
  'select',
  'selectionchange',
  'selectstart',
  'slotchange',
  'stalled',
  'storage',
  'submit',
  'suspend',
  'timeupdate',
  'toggle',
  'touchcancel',
  'touchend',
  'touchmove',
  'touchstart',
  'transitioncancel',
  'transitionend',
  'transitionrun',
  'transitionstart',
  'unhandledrejection',
  'unload',
  'volumechange',
  'waiting',
  'webkitanimationend',
  'webkitanimationiteration',
  'webkitanimationstart',
  'webkittransitionend',
  'wheel',
]);

/**
 * Is this key an actual DOM event handler (`onclick`) rather than application
 * state that merely starts with "on" (`onboardingDone`, `onlineUsers`)?
 *
 * The old implementation skipped every `on*` key, which silently hid real app
 * state. Only skip a key when it is both `on`-prefixed AND a known event name.
 */
export function isEventHandlerKey(key) {
  if (typeof key !== 'string' || !key.startsWith('on') || key.length < 3) return false;
  return DOM_EVENT_NAMES.has(key.slice(2).toLowerCase());
}

export const DEFAULTS = {
  /** How many object components to descend into. 3 => paths up to 4 parts. */
  maxDepth: 3,
  /** Hard ceiling on values inspected per scan; protects against huge state trees. */
  maxNodes: 20000,
  /** Maximum changes retained in history. Oldest are evicted first. */
  maxHistory: 500,
  /** Maximum rows painted. */
  maxRows: 200,
  /** Skip arrays longer than this (they are almost always data blobs). */
  maxArrayLength: 100,
};

/** @returns {'number'|'string'|'boolean'|'object'|'function'|'other'} */
export function valueKind(value) {
  switch (typeof value) {
    case 'number':
      return Number.isFinite(value) ? 'number' : 'other';
    case 'string':
      return 'string';
    case 'boolean':
      return 'boolean';
    case 'function':
      return 'function';
    case 'object':
      return value === null ? 'other' : 'object';
    default:
      return 'other';
  }
}

/**
 * A change is identified by its path so that one variable yields one row.
 * @typedef {object} Change
 * @property {string} path      dotted path from the root
 * @property {string} kind      'number' | 'string' | 'boolean' | 'deleted'
 * @property {unknown} value    current value (undefined when deleted)
 * @property {unknown} previous value before the change
 * @property {number} time      Date.now() of the detection
 * @property {number} seq       monotonic counter for stable ordering
 * @property {number} count     how many times this path has changed
 */

/**
 * Tracks primitive values under a root object and reports meaningful changes.
 *
 * Design notes:
 *  - Holds **no** references to page objects (only primitives and paths). The
 *    previous implementation stored `parent` on every change, which pinned
 *    detached page objects in memory forever.
 *  - History is bounded; eviction is oldest-first.
 *  - Detects deletions as first-class changes instead of leaving ghost rows.
 */
export class StateWatcher {
  /**

   * @param {object} [options]
   */
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.ignoredKeys = this.options.ignoredKeys || DEFAULT_IGNORED_KEYS;
    /** @type {Map<string, {value: unknown, kind: string}>} */
    this.snapshot = new Map();
    /** @type {Map<string, Change>} */
    this.history = new Map();
    /** @type {Map<string, string[]>} path -> aliases that reach the same object */
    this.aliases = new Map();
    this.seq = 0;
    this.changeCount = 0;
    this.stats = { scanned: 0, truncated: false, filtered: 0 };
    this._root = null;
    this._baselineDone = false;
  }

  /** Forget everything, including the baseline. */
  reset() {
    this.snapshot.clear();
    this.history.clear();
    this.aliases.clear();
    this.seq = 0;
    this.changeCount = 0;
    this._root = null;
    this._baselineDone = false;
  }

  /** Drop change history but keep the baseline so nothing is re-reported. */
  clearHistory() {
    this.history.clear();
    this.changeCount = 0;
  }

  /**
   * Walk `root` and record every change since the previous call.
   * @param {object} root
   * @returns {Change[]} changes detected during this call
   */
  scan(root) {
    if (!root || typeof root !== 'object') return [];
    this._root = root;
    const previous = this.snapshot;
    const fresh = new Map();
    const seenObjects = new Map(); // object -> first path that reached it
    const changes = [];
    this.aliases.clear();
    this.stats = { scanned: 0, truncated: false, filtered: 0 };

    this._walk(root, '', 0, fresh, seenObjects, changes);

    // A capped scan is only a partial view. Treating every unvisited path as
    // deleted would manufacture changes, so keep the last known values until a
    // complete scan can confirm which paths are really gone.
    if (!this.stats.truncated) {
      // Deletions: paths in the old snapshot that are gone from the tree.
      for (const [path, prev] of previous) {
        if (fresh.has(path)) continue;
        // Only report once the path has been reported before; a freshly observed
        // path that disappears was never user-visible state.
        if (!this.history.has(path)) continue;
        const lastKind = this.history.get(path).kind;
        if (lastKind === 'deleted') continue; // already reported; don't re-emit
        this.changeCount++;
        changes.push(this._record(path, 'deleted', undefined, prev.value));
      }
      this.snapshot = fresh;
      this._baselineDone = true;
    } else {
      // Keep values for paths outside this partial scan; fresh observations
      // replace their prior values so visible changes are still tracked.
      this.snapshot = new Map([...previous, ...fresh]);
    }

    this._evict();
    return changes;
  }

  /** @private */
  _walk(obj, path, depth, fresh, seenObjects, changes) {
    let keys;
    try {
      keys = Object.keys(obj);
    } catch {
      return; // cross-origin / restricted
    }

    for (const key of keys) {
      if (this.stats.scanned >= this.options.maxNodes) {
        this.stats.truncated = true;
        return;
      }

      const isTop = depth === 0;
      if (isTop && this.ignoredKeys.has(key)) continue;
      if (isEventHandlerKey(key)) continue;
      // Paths are represented as dotted identifiers. Skip keys that cannot be
      // round-tripped by splitPath rather than displaying an uneditable row or
      // accidentally resolving it to a different property.
      if (key === '' || key.includes('.') || key.includes('[')) continue;

      let value;
      try {
        value = obj[key];
      } catch {
        continue; // throwing getter
      }

      this.stats.scanned++;
      const kind = valueKind(value);
      const currentPath = path ? `${path}.${key}` : key;

      if (kind === 'function') continue;

      if (kind === 'object') {
        // Skip DOM nodes / windows without relying on `instanceof`, which
        // throws or lies across realms (iframes).
        if (isHostObject(value)) continue;
        const isArray = safeIsArray(value);
        if (isArray && safeArrayLength(value) > this.options.maxArrayLength) continue;
        if (depth < this.options.maxDepth) {
          const firstPath = seenObjects.get(value);
          if (firstPath !== undefined) {
            // Same object reachable from two paths: record the alias but don't
            // re-report it, so one object yields one row.
            const list = this.aliases.get(firstPath) || [];
            if (!list.includes(currentPath)) list.push(currentPath);
            this.aliases.set(firstPath, list);
            continue;
          }
          seenObjects.set(value, currentPath);
          this._walk(value, currentPath, depth + 1, fresh, seenObjects, changes);
        }
        continue;
      }

      if (kind === 'other') continue; // NaN, Infinity, symbols, null

      // Arrays expose indices; record their length so grow/shrink is visible.
      fresh.set(currentPath, { value, kind });

      const prev = this.snapshot.get(currentPath);
      if (prev) {
        if (!sameValue(prev.value, prev.kind, value, kind)) {
          this.changeCount++;
          changes.push(this._record(currentPath, kind, value, prev.value));
        }
      } else if (
        this._baselineDone &&
        (!this.history.has(currentPath) || this.history.get(currentPath).kind === 'deleted')
      ) {
        // A variable that did not exist at baseline just appeared — that is a
        // real, interesting event (feature flags, lazily created globals). A
        // variable that was deleted and came back counts as appearing again.
        this.changeCount++;
        changes.push(this._record(currentPath, kind, value, undefined));
      }
    }

    // Record array/collection length at this level so `push` is detectable.
    if (safeIsArray(obj) && path) {
      const length = safeArrayLength(obj);
      if (length === null) return;
      const lenPath = `${path}.length`;
      fresh.set(lenPath, { value: length, kind: 'number' });
      const prevLen = this.snapshot.get(lenPath);
      if (prevLen && prevLen.value !== length) {
        this.changeCount++;
        changes.push(this._record(lenPath, 'number', length, prevLen.value));
      }
    }
  }

  /** @private */
  _record(path, kind, value, previous) {
    const existing = this.history.get(path);
    const change = {
      path,
      kind,
      value,
      previous,
      time: this.options.now ? this.options.now() : Date.now(),
      seq: ++this.seq,
      count: existing ? existing.count + 1 : 1,
    };
    // delete+set keeps Map insertion order meaningful for eviction
    this.history.delete(path);
    this.history.set(path, change);
    return change;
  }

  /** @private */
  _evict() {
    const limit = this.options.maxHistory;
    while (this.history.size > limit) {
      const oldest = this.history.keys().next();
      if (oldest.done) break;
      this.history.delete(oldest.value);
    }
  }

  /**
   * Other paths that reach the same leaf as `path`.
   *
   * Aliases are recorded against the shared *object* (e.g. `state`), so a leaf
   * such as `state.credits` needs the object's suffix re-applied to each alias
   * (`game.state` + `.credits`).
   *
   * @param {string} path
   * @returns {string[]} alias paths, may be empty
   */
  aliasesFor(path) {
    const out = [];
    if (!path) return out;
    for (const [objectPath, aliasPaths] of this.aliases) {
      if (path !== objectPath && !path.startsWith(`${objectPath}.`)) continue;
      const suffix = path.slice(objectPath.length);
      for (const alias of aliasPaths) out.push(`${alias}${suffix}`);
    }
    return out;
  }

  /**
   * Resolve a dotted path against the *current* tree.
   *
   * This is what makes writes safe: the old implementation captured the parent
   * object at detection time, so editing a row after the page replaced that
   * object wrote into an orphan and silently did nothing.
   *
   * @param {string} path
   * @param {object} [root]
   * @returns {{ok: true, parent: object, key: string, value: unknown} | {ok: false, reason: string}}
   */
  resolve(path, root = this._root) {
    if (!root) return { ok: false, reason: 'no root' };
    if (typeof path !== 'string' || path === '') return { ok: false, reason: 'empty path' };

    const parts = splitPath(path);
    if (!parts) return { ok: false, reason: `unresolvable path: ${path}` };

    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      try {
        cursor = cursor[parts[i]];
      } catch (err) {
        return { ok: false, reason: `threw while reading ${parts[i]}: ${err.message}` };
      }
      if (cursor === null || typeof cursor !== 'object') {
        return { ok: false, reason: `path no longer exists: ${parts.slice(0, i + 1).join('.')}` };
      }
    }

    const key = parts[parts.length - 1];
    let value;
    try {
      value = cursor[key];
    } catch (err) {
      return { ok: false, reason: `threw while reading ${key}: ${err.message}` };
    }
    return { ok: true, parent: cursor, key, value };
  }

  /**
   * Write a value back into the live tree after re-resolving the path.
   * @param {string} path
   * @param {unknown} nextValue
   * @param {object} [root]
   * @returns {{ok: boolean, reason?: string, value?: unknown}}
   */
  write(path, nextValue, root = this._root) {
    const target = this.resolve(path, root);
    if (!target.ok) return { ok: false, reason: target.reason };

    const { parent, key } = target;
    const descriptor = Object.getOwnPropertyDescriptor(parent, key);
    if (descriptor) {
      if (!descriptor.writable && !descriptor.set) {
        return { ok: false, reason: 'property is read-only' };
      }
    } else if (!Object.isExtensible(parent)) {
      return {
        ok: false,
        reason: Object.isFrozen(parent) ? 'object is frozen' : 'object is not extensible',
      };
    }

    try {
      parent[key] = nextValue;
    } catch (err) {
      return { ok: false, reason: err.message };
    }

    if (!Object.is(parent[key], nextValue)) {
      return { ok: false, reason: 'assignment was rejected (setter ignored it)' };
    }

    // Keep the baseline in sync so our own write isn't re-reported as a page change.
    const kind = valueKind(nextValue);
    this.snapshot.set(path, { value: nextValue, kind });
    return { ok: true, value: nextValue };
  }

  /** Rows to render: newest first, filtered, capped. */
  rows({ filter = '', kinds = null, maxRows = this.options.maxRows } = {}) {
    const needle = filter.trim().toLowerCase();
    const out = [];
    for (const change of this.history.values()) {
      if (kinds && !kinds.has(change.kind)) continue;
      if (needle) {
        const haystack =
          `${change.path} ${formatValue(change.value)} ${formatValue(change.previous)}`.toLowerCase();
        if (!haystack.includes(needle)) continue;
      }
      out.push(change);
    }
    out.sort((a, b) => b.seq - a.seq);
    return out.slice(0, maxRows);
  }
}

/** Split a dotted path, refusing segments that need bracket syntax. */
export function splitPath(path) {
  if (path.includes('[')) return null;
  const parts = path.split('.');
  if (parts.some((p) => p === '')) return null;
  return parts;
}

/** Values are compared by identity for primitives; -0 vs 0 is intentionally equal. */
function sameValue(a, kindA, b, kindB) {
  return a === b && kindA === kindB;
}

/** Safely inspect an array proxy without allowing revoked proxies to abort scans. */
function safeIsArray(value) {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

/** @returns {number|null} */
function safeArrayLength(value) {
  try {
    return value.length;
  } catch {
    return null;
  }
}

/** Detect host objects (windows, documents, elements, nodes) without instanceof. */
export function isHostObject(value) {
  if (value === null || typeof value !== 'object') return false;
  // Duck-type on cheap, well-known shapes rather than crossing realm boundaries.
  // Proxies and accessor properties can throw during inspection; callers must
  // still be able to scan the rest of the page when that happens.
  try {
    if (typeof value.getBoundingClientRect === 'function') return true;
    if (typeof value.querySelectorAll === 'function') return true;
    if (typeof value.createElement === 'function') return true;
    if (typeof value.postMessage === 'function' && typeof value.document === 'object') return true;
    if (typeof value.nodeType === 'number' && typeof value.nodeName === 'string') return true;
  } catch {
    return false;
  }
  return false;
}

/** Human-readable, truncated value for display; never returns HTML. */
export function formatValue(value, maxLength = 80) {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  const kind = typeof value;
  let text;
  if (kind === 'string') {
    text = JSON.stringify(value);
  } else if (kind === 'number' || kind === 'boolean' || kind === 'bigint') {
    text = String(value);
  } else if (kind === 'object') {
    if (Array.isArray(value)) text = `Array(${value.length})`;
    else {
      const name = value.constructor && value.constructor.name;
      text = name && name !== 'Object' ? `${name} {...}` : '{...}';
    }
  } else {
    text = String(value);
  }
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/**
 * Coerce user input to the kind of the existing value, refusing to guess.
 * @returns {{ok: true, value: unknown} | {ok: false, reason: string}}
 */
export function coerceInput(raw, kind) {
  const text = String(raw);
  switch (kind) {
    case 'number': {
      const trimmed = text.trim();
      if (trimmed === '') return { ok: false, reason: 'enter a number' };
      const n = Number(trimmed);
      if (!Number.isFinite(n)) return { ok: false, reason: `"${trimmed}" is not a finite number` };
      return { ok: true, value: n };
    }
    case 'boolean': {
      const lowered = text.trim().toLowerCase();
      if (lowered === 'true') return { ok: true, value: true };
      if (lowered === 'false') return { ok: true, value: false };
      return { ok: false, reason: 'boolean must be exactly true or false' };
    }
    case 'string':
      return { ok: true, value: text };
    default:
      return { ok: false, reason: `cannot edit ${kind} values` };
  }
}
