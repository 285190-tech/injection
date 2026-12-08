// ==UserScript==
// @name         Injection — Live Variable Watcher
// @namespace    https://github.com/285190-tech/injection
// @version      2.0.0
// @description  Watch and edit live window variables on any page.
// @match        *://*/*
// @run-at       document-idle
// @grant        none
// @license      GPL-3.0-or-later
// ==/UserScript==

/*! injection v2.0.0 | GPL-3.0-or-later | https://github.com/285190-tech/injection
 * Layout inspired by SimpleSpy (CC BY-NC 4.0) — see NOTICE.md. No SimpleSpy code is included. */

(() => {
  // src/scanner.js
  var DEFAULT_IGNORED_KEYS = /* @__PURE__ */ new Set([
    "window",
    "self",
    "document",
    "name",
    "location",
    "customElements",
    "history",
    "navigation",
    "locationbar",
    "menubar",
    "personalbar",
    "scrollbars",
    "statusbar",
    "toolbar",
    "status",
    "closed",
    "frames",
    "length",
    "top",
    "opener",
    "parent",
    "frameElement",
    "navigator",
    "origin",
    "external",
    "screen",
    "innerWidth",
    "innerHeight",
    "scrollX",
    "pageXOffset",
    "scrollY",
    "pageYOffset",
    "visualViewport",
    "screenX",
    "screenY",
    "outerWidth",
    "outerHeight",
    "devicePixelRatio",
    "clientInformation",
    "screenLeft",
    "screenTop",
    "styleMedia",
    "onsearch",
    "isSecureContext",
    "trustedTypes",
    "performance",
    "onappinstalled",
    "onbeforeinstallprompt",
    "crypto",
    "indexedDB",
    "sessionStorage",
    "localStorage",
    "chrome",
    "caches",
    "cookieStore",
    "scheduler",
    "speechSynthesis",
    "webkitStorageInfo",
    "console",
    "getComputedStyle",
    "matchMedia",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "setTimeout",
    "clearTimeout",
    "setInterval",
    "clearInterval",
    "fetch",
    "queueMicrotask",
    "structuredClone",
    "postMessage",
    "alert",
    "confirm",
    "prompt",
    "addEventListener",
    "removeEventListener",
    "dispatchEvent",
    "open",
    "close",
    "focus",
    "blur",
    "print",
    "scroll",
    "scrollBy",
    "scrollTo",
    "stop",
    "find",
    "getSelection",
    "atob",
    "btoa",
    "Symbol",
    "Reflect",
    "Proxy",
    "Promise",
    "Error",
    "TypeError",
    "JSON",
    "Math",
    "Date",
    "RegExp",
    "Function",
    "Boolean",
    "String",
    "Number",
    "Array",
    "Object",
    "Map",
    "Set",
    "WeakMap",
    "WeakSet"
  ]);
  var DOM_EVENT_NAMES = /* @__PURE__ */ new Set([
    "abort",
    "afterprint",
    "animationend",
    "animationiteration",
    "animationstart",
    "auxclick",
    "beforeinput",
    "beforeprint",
    "beforeunload",
    "blur",
    "cancel",
    "canplay",
    "canplaythrough",
    "change",
    "click",
    "close",
    "compositionend",
    "compositionstart",
    "compositionupdate",
    "contextmenu",
    "copy",
    "cut",
    "dblclick",
    "drag",
    "dragend",
    "dragenter",
    "dragleave",
    "dragover",
    "dragstart",
    "drop",
    "durationchange",
    "emptied",
    "ended",
    "error",
    "focus",
    "focusin",
    "focusout",
    "formdata",
    "fullscreenchange",
    "fullscreenerror",
    "gotpointercapture",
    "hashchange",
    "input",
    "invalid",
    "keydown",
    "keypress",
    "keyup",
    "languagechange",
    "load",
    "loadeddata",
    "loadedmetadata",
    "loadstart",
    "lostpointercapture",
    "message",
    "messageerror",
    "mousedown",
    "mouseenter",
    "mouseleave",
    "mousemove",
    "mouseout",
    "mouseover",
    "mouseup",
    "offline",
    "online",
    "pagehide",
    "pageshow",
    "paste",
    "pause",
    "play",
    "playing",
    "pointercancel",
    "pointerdown",
    "pointerenter",
    "pointerleave",
    "pointermove",
    "pointerout",
    "pointerover",
    "pointerup",
    "popstate",
    "progress",
    "ratechange",
    "rejectionhandled",
    "reset",
    "resize",
    "scroll",
    "scrollend",
    "securitypolicyviolation",
    "seeked",
    "seeking",
    "select",
    "selectionchange",
    "selectstart",
    "slotchange",
    "stalled",
    "storage",
    "submit",
    "suspend",
    "timeupdate",
    "toggle",
    "touchcancel",
    "touchend",
    "touchmove",
    "touchstart",
    "transitioncancel",
    "transitionend",
    "transitionrun",
    "transitionstart",
    "unhandledrejection",
    "unload",
    "volumechange",
    "waiting",
    "webkitanimationend",
    "webkitanimationiteration",
    "webkitanimationstart",
    "webkittransitionend",
    "wheel"
  ]);
  function isEventHandlerKey(key) {
    if (typeof key !== "string" || !key.startsWith("on") || key.length < 3) return false;
    return DOM_EVENT_NAMES.has(key.slice(2).toLowerCase());
  }
  var DEFAULTS = {
    /** How many object components to descend into. 3 => paths up to 4 parts. */
    maxDepth: 3,
    /** Hard ceiling on values inspected per scan; protects against huge state trees. */
    maxNodes: 2e4,
    /** Maximum changes retained in history. Oldest are evicted first. */
    maxHistory: 500,
    /** Maximum rows painted. */
    maxRows: 200,
    /** Skip arrays longer than this (they are almost always data blobs). */
    maxArrayLength: 100
  };
  function valueKind(value) {
    switch (typeof value) {
      case "number":
        return Number.isFinite(value) ? "number" : "other";
      case "string":
        return "string";
      case "boolean":
        return "boolean";
      case "function":
        return "function";
      case "object":
        return value === null ? "other" : "object";
      default:
        return "other";
    }
  }
  var StateWatcher = class {
    /**
    
       * @param {object} [options]
       */
    constructor(options = {}) {
      this.options = { ...DEFAULTS, ...options };
      this.ignoredKeys = this.options.ignoredKeys || DEFAULT_IGNORED_KEYS;
      this.snapshot = /* @__PURE__ */ new Map();
      this.history = /* @__PURE__ */ new Map();
      this.aliases = /* @__PURE__ */ new Map();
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
      if (!root || typeof root !== "object") return [];
      this._root = root;
      const previous = this.snapshot;
      const fresh = /* @__PURE__ */ new Map();
      const seenObjects = /* @__PURE__ */ new Map();
      const changes = [];
      this.aliases.clear();
      this.stats = { scanned: 0, truncated: false, filtered: 0 };
      this._walk(root, "", 0, fresh, seenObjects, changes);
      if (!this.stats.truncated) {
        for (const [path, prev] of previous) {
          if (fresh.has(path)) continue;
          if (!this.history.has(path)) continue;
          const lastKind = this.history.get(path).kind;
          if (lastKind === "deleted") continue;
          this.changeCount++;
          changes.push(this._record(path, "deleted", void 0, prev.value));
        }
        this.snapshot = fresh;
        this._baselineDone = true;
      } else {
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
        return;
      }
      for (const key of keys) {
        if (this.stats.scanned >= this.options.maxNodes) {
          this.stats.truncated = true;
          return;
        }
        const isTop = depth === 0;
        if (isTop && this.ignoredKeys.has(key)) continue;
        if (isEventHandlerKey(key)) continue;
        if (key === "" || key.includes(".") || key.includes("[")) continue;
        let value;
        try {
          value = obj[key];
        } catch {
          continue;
        }
        this.stats.scanned++;
        const kind = valueKind(value);
        const currentPath = path ? `${path}.${key}` : key;
        if (kind === "function") continue;
        if (kind === "object") {
          if (isHostObject(value)) continue;
          const isArray = safeIsArray(value);
          if (isArray && safeArrayLength(value) > this.options.maxArrayLength) continue;
          if (depth < this.options.maxDepth) {
            const firstPath = seenObjects.get(value);
            if (firstPath !== void 0) {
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
        if (kind === "other") continue;
        fresh.set(currentPath, { value, kind });
        const prev = this.snapshot.get(currentPath);
        if (prev) {
          if (!sameValue(prev.value, prev.kind, value, kind)) {
            this.changeCount++;
            changes.push(this._record(currentPath, kind, value, prev.value));
          }
        } else if (this._baselineDone && (!this.history.has(currentPath) || this.history.get(currentPath).kind === "deleted")) {
          this.changeCount++;
          changes.push(this._record(currentPath, kind, value, void 0));
        }
      }
      if (safeIsArray(obj) && path) {
        const length = safeArrayLength(obj);
        if (length === null) return;
        const lenPath = `${path}.length`;
        fresh.set(lenPath, { value: length, kind: "number" });
        const prevLen = this.snapshot.get(lenPath);
        if (prevLen && prevLen.value !== length) {
          this.changeCount++;
          changes.push(this._record(lenPath, "number", length, prevLen.value));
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
        count: existing ? existing.count + 1 : 1
      };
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
      if (!root) return { ok: false, reason: "no root" };
      if (typeof path !== "string" || path === "") return { ok: false, reason: "empty path" };
      const parts = splitPath(path);
      if (!parts) return { ok: false, reason: `unresolvable path: ${path}` };
      let cursor = root;
      for (let i = 0; i < parts.length - 1; i++) {
        try {
          cursor = cursor[parts[i]];
        } catch (err) {
          return { ok: false, reason: `threw while reading ${parts[i]}: ${err.message}` };
        }
        if (cursor === null || typeof cursor !== "object") {
          return { ok: false, reason: `path no longer exists: ${parts.slice(0, i + 1).join(".")}` };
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
          return { ok: false, reason: "property is read-only" };
        }
      } else if (!Object.isExtensible(parent)) {
        return {
          ok: false,
          reason: Object.isFrozen(parent) ? "object is frozen" : "object is not extensible"
        };
      }
      try {
        parent[key] = nextValue;
      } catch (err) {
        return { ok: false, reason: err.message };
      }
      if (!Object.is(parent[key], nextValue)) {
        return { ok: false, reason: "assignment was rejected (setter ignored it)" };
      }
      const kind = valueKind(nextValue);
      this.snapshot.set(path, { value: nextValue, kind });
      return { ok: true, value: nextValue };
    }
    /** Rows to render: newest first, filtered, capped. */
    rows({ filter = "", kinds = null, maxRows = this.options.maxRows } = {}) {
      const needle = filter.trim().toLowerCase();
      const out = [];
      for (const change of this.history.values()) {
        if (kinds && !kinds.has(change.kind)) continue;
        if (needle) {
          const haystack = `${change.path} ${formatValue(change.value)} ${formatValue(change.previous)}`.toLowerCase();
          if (!haystack.includes(needle)) continue;
        }
        out.push(change);
      }
      out.sort((a, b) => b.seq - a.seq);
      return out.slice(0, maxRows);
    }
  };
  function splitPath(path) {
    if (path.includes("[")) return null;
    const parts = path.split(".");
    if (parts.some((p) => p === "")) return null;
    return parts;
  }
  function sameValue(a, kindA, b, kindB) {
    return a === b && kindA === kindB;
  }
  function safeIsArray(value) {
    try {
      return Array.isArray(value);
    } catch {
      return false;
    }
  }
  function safeArrayLength(value) {
    try {
      return value.length;
    } catch {
      return null;
    }
  }
  function isHostObject(value) {
    if (value === null || typeof value !== "object") return false;
    try {
      if (typeof value.getBoundingClientRect === "function") return true;
      if (typeof value.querySelectorAll === "function") return true;
      if (typeof value.createElement === "function") return true;
      if (typeof value.postMessage === "function" && typeof value.document === "object") return true;
      if (typeof value.nodeType === "number" && typeof value.nodeName === "string") return true;
    } catch {
      return false;
    }
    return false;
  }
  function formatValue(value, maxLength = 80) {
    if (value === void 0) return "undefined";
    if (value === null) return "null";
    const kind = typeof value;
    let text;
    if (kind === "string") {
      text = JSON.stringify(value);
    } else if (kind === "number" || kind === "boolean" || kind === "bigint") {
      text = String(value);
    } else if (kind === "object") {
      if (Array.isArray(value)) text = `Array(${value.length})`;
      else {
        const name = value.constructor && value.constructor.name;
        text = name && name !== "Object" ? `${name} {...}` : "{...}";
      }
    } else {
      text = String(value);
    }
    return text.length > maxLength ? `${text.slice(0, maxLength - 1)}\u2026` : text;
  }
  function coerceInput(raw, kind) {
    const text = String(raw);
    switch (kind) {
      case "number": {
        const trimmed = text.trim();
        if (trimmed === "") return { ok: false, reason: "enter a number" };
        const n = Number(trimmed);
        if (!Number.isFinite(n)) return { ok: false, reason: `"${trimmed}" is not a finite number` };
        return { ok: true, value: n };
      }
      case "boolean": {
        const lowered = text.trim().toLowerCase();
        if (lowered === "true") return { ok: true, value: true };
        if (lowered === "false") return { ok: true, value: false };
        return { ok: false, reason: "boolean must be exactly true or false" };
      }
      case "string":
        return { ok: true, value: text };
      default:
        return { ok: false, reason: `cannot edit ${kind} values` };
    }
  }

  // src/panel.js
  var HOST_ID = "injection-watcher-host";
  var STORAGE_KEY = "injection-watcher:v2";
  var STYLES = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.panel {
  --bg: #252427;
  --bg-top: #252326;
  --bg-nav: #353437;
  --bg-pane: #252427;
  --bg-deep: #151314;
  --line: #17161a;
  --text: #f2f2f3;
  --text-dim: #9a98a0;
  --accent: #5c7ee5;
  --good: #44ce5b;
  --bad: #fc3333;
  --num: #4ec9b0;
  --str: #ce9178;
  --bool: #9cdcfe;
  position: fixed;
  top: 80px;
  left: 80px;
  width: 470px;
  height: 288px;
  min-width: 360px;
  min-height: 200px;
  display: flex;
  flex-direction: column;
  font: 12px/1.45 "Segoe UI", Roboto, system-ui, sans-serif;
  color: var(--text);
  background: var(--bg-top);
  border: 1px solid var(--line);
  border-radius: 6px;
  box-shadow: 0 12px 36px rgba(0,0,0,.55);
  overflow: hidden;
  z-index: 2147483000;
  user-select: none;
}
.panel.minimized { height: 26px !important; min-height: 26px; }
.panel.maximized { top: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important; border-radius: 0; }
.titlebar {
  height: 26px;
  flex: 0 0 26px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding-left: 8px;
  background: var(--bg-top);
  cursor: grab;
  touch-action: none;
}
.titlebar:active { cursor: grabbing; }
.brand {
  font-weight: 700;
  font-size: 13px;
  letter-spacing: .2px;
  color: #fff;
  flex: 1 1 auto;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.brand .dot { color: var(--good); }
.panel.paused .brand .dot { color: var(--bad); }
.brand .count { color: var(--text-dim); font-weight: 400; font-size: 11px; margin-left: 6px; }
.titlebar .status {
  font-size: 10px;
  color: var(--text-dim);
  padding: 1px 6px;
  border: 1px solid #34333a;
  border-radius: 9px;
  white-space: nowrap;
}
.winbtns { display: flex; flex: 0 0 auto; }
.winbtn {
  width: 26px;
  height: 26px;
  border: 0;
  background: #252326;
  color: #cfcdd6;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  display: grid;
  place-items: center;
  padding: 0;
}
.winbtn:hover { background: #3a383e; }
.winbtn.close:hover { background: #ff3c3c; color: #fff; }
.body { flex: 1 1 auto; display: flex; min-height: 0; }
.nav {
  flex: 0 0 148px;
  width: 148px;
  background: var(--bg-nav);
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--line);
}
.nav-head {
  flex: 0 0 auto;
  padding: 5px 8px;
  font-size: 10px;
  letter-spacing: .8px;
  color: var(--text-dim);
  text-transform: uppercase;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.log {
  flex: 1 1 auto;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 2px 0 6px;
  scrollbar-width: thin;
  scrollbar-color: #4a4850 transparent;
}
.log::-webkit-scrollbar { width: 8px; }
.log::-webkit-scrollbar-thumb { background: #4a4850; border-radius: 4px; }
.entry {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  cursor: pointer;
  border-left: 2px solid transparent;
  font-size: 11px;
  white-space: nowrap;
}
.entry:hover { background: #3f3d43; }
.entry.selected { background: #2c3348; border-left-color: var(--accent); }
.entry .kind { flex: 0 0 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--text-dim); }
.entry[data-kind="number"] .kind { background: var(--num); }
.entry[data-kind="string"] .kind { background: var(--str); }
.entry[data-kind="boolean"] .kind { background: var(--bool); }
.entry[data-kind="deleted"] .kind { background: var(--bad); }
.entry .name { overflow: hidden; text-overflow: ellipsis; color: #e6e4ea; }
.entry .val {
  margin-left: auto;
  color: var(--num);
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10px;
  flex: 0 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: .95;
}
.entry[data-kind="string"] .val { color: var(--str); }
.entry[data-kind="boolean"] .val { color: var(--bool); }
.entry[data-kind="deleted"] .val { color: var(--bad); }
.entry .badge { margin-left: 6px; color: var(--text-dim); font-size: 10px; flex: 0 0 auto; }
.empty-log { color: var(--text-dim); font-size: 11px; padding: 12px 10px; line-height: 1.6; }
.pane { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.detail {
  flex: 1 1 auto;
  min-height: 0;
  background: var(--bg-deep);
  border-bottom: 1px solid var(--line);
  padding: 7px 9px;
  overflow: auto;
  user-select: text;
  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
  font-size: 11px;
  scrollbar-width: thin;
}
.detail .path { color: #e7e5ec; word-break: break-all; margin-bottom: 4px; }
.detail .row { display: flex; gap: 6px; margin-top: 3px; align-items: baseline; }
.detail .k { color: var(--text-dim); flex: 0 0 62px; }
.detail .v { color: #d8d6de; word-break: break-all; }
.detail .v.num { color: var(--num); }
.detail .v.str { color: var(--str); }
.detail .v.bool { color: var(--bool); }
.detail .v.gone { color: var(--bad); }
.detail .hint { color: var(--text-dim); line-height: 1.7; }
.editbar { display: flex; gap: 5px; margin-top: 7px; align-items: center; }
.editbar input {
  flex: 1 1 auto;
  min-width: 0;
  background: #0e0d0f;
  border: 1px solid #3c3a42;
  border-radius: 4px;
  color: #eae8f0;
  padding: 4px 6px;
  font: inherit;
  outline: none;
}
.editbar input:focus { border-color: var(--accent); }
.editbar input.bad { border-color: var(--bad); }
.btn {
  border: 1px solid #3c3a42;
  background: #2f2d33;
  color: #e6e4ea;
  border-radius: 4px;
  padding: 4px 8px;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.btn:hover { background: #3b3941; }
.btn:active { background: #45434b; }
.btn.primary { background: #3a4a78; border-color: #4a5b8f; }
.btn.primary:hover { background: #45578b; }
.msg { margin-top: 5px; font-size: 10px; min-height: 13px; font-family: inherit; }
.msg.ok { color: var(--good); }
.msg.err { color: #ff8b8b; }
.actions {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 6px;
  background: var(--pane);
}
.actions .btn { font-size: 10px; padding: 6px 4px; text-align: center; }
.foot {
  flex: 0 0 auto;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 6px;
  background: #2b2a2f;
  border-top: 1px solid var(--line);
}
.foot input.search {
  flex: 1 1 auto;
  min-width: 0;
  background: var(--bg-deep);
  border: 1px solid #3c3a42;
  border-radius: 4px;
  color: #eae8f0;
  padding: 4px 7px;
  font: inherit;
  outline: none;
}
.foot input.search:focus { border-color: var(--accent); }
.foot select {
  background: #2f2d33;
  border: 1px solid #3c3a42;
  border-radius: 4px;
  color: #e6e4ea;
  padding: 4px 2px;
  font: inherit;
  outline: none;
  cursor: pointer;
}
.resizer {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
  touch-action: none;
}
.resizer::after {
  content: "";
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 7px;
  height: 7px;
  border-right: 2px solid #5b5962;
  border-bottom: 2px solid #5b5962;
}
`;
  function el(doc, tag, props = {}, children = []) {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "text") node.textContent = String(value);
      else if (key === "class") node.className = value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value !== void 0 && value !== null) {
        node.setAttribute(key, String(value));
      }
    }
    for (const child of children) {
      if (child === null || child === void 0) continue;
      node.appendChild(typeof child === "string" ? doc.createTextNode(child) : child);
    }
    return node;
  }
  function readStored(win) {
    try {
      const raw = win.localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  function writeStored(win, data) {
    try {
      win.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
    }
  }
  function timeAgo(then, now) {
    const seconds = Math.max(0, Math.round((now - then) / 1e3));
    if (seconds < 1) return "now";
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    return `${Math.round(minutes / 60)}h`;
  }
  var VariableWatcherPanel = class {
    /**
     * @param {object} [options]
     * @param {object} [options.root]   object to watch, defaults to window
     * @param {number} [options.interval]  scan cadence in ms
     * @param {number} [options.maxDepth]
     */
    constructor(options = {}) {
      const win = options.window || globalThis.window;
      if (!win || !win.document) {
        throw new Error("VariableWatcherPanel requires a window with a document");
      }
      this.window = win;
      this.document = win.document;
      this.root = options.root || win;
      this.interval = options.interval ?? 400;
      this.watcher = new StateWatcher({ maxDepth: options.maxDepth ?? DEFAULTS.maxDepth });
      this.selected = null;
      this.filter = "";
      this.paused = false;
      this.minimized = false;
      this.maximized = false;
      this.kinds = /* @__PURE__ */ new Set(["number", "string", "boolean", "deleted"]);
      this.rows = /* @__PURE__ */ new Map();
      this.order = [];
      this.timer = null;
      const AbortControllerImpl = win.AbortController || globalThis.AbortController;
      this.abort = new AbortControllerImpl();
      this.lastRenderSignature = "";
      this.message = null;
      this.now = Date.now();
      this.prefs = readStored(this.window);
      this._onVisibility = this._onVisibility.bind(this);
      this._tick = this._tick.bind(this);
    }
    /** Build the DOM and start scanning. */
    mount() {
      const host = this.document.createElement("div");
      host.id = HOST_ID;
      host.style.all = "initial";
      const shadow = host.attachShadow({ mode: "open" });
      shadow.appendChild(el(this.document, "style", { text: STYLES }));
      this.panel = el(this.document, "div", {
        class: "panel",
        role: "dialog",
        "aria-label": "Live Variable Watcher"
      });
      this.buildTitlebar();
      this.buildBody();
      this.buildFoot();
      this.panel.appendChild(el(this.document, "div", { class: "resizer", title: "Drag to resize" }));
      shadow.appendChild(this.panel);
      (this.document.body || this.document.documentElement).appendChild(host);
      this.host = host;
      this.shadow = shadow;
      this.applyPrefs();
      this.bindDrag();
      this.bindResize();
      this.bindKeyboard();
      this.document.addEventListener("visibilitychange", this._onVisibility, {
        signal: this.abort.signal
      });
      this.watcher.scan(this.root);
      this.render(true);
      this.timer = setInterval(this._tick, this.interval);
      return this;
    }
    /** Show the panel again if it was minimized, and focus the search box. */
    reveal() {
      if (this.minimized) this.toggleMinimize(false);
      this.searchInput?.focus();
      return this;
    }
    /** Full teardown: timers, listeners, and DOM all released. */
    destroy() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.abort.abort();
      this.document.removeEventListener("visibilitychange", this._onVisibility);
      this.host?.remove();
      this.host = null;
      if (this.window.__injection__?.panel === this) delete this.window.__injection__;
      return this;
    }
    // ---------------------------------------------------------------- building
    buildTitlebar() {
      this.brandDot = el(this.document, "span", { class: "dot", text: "\u25CF" });
      this.brandCount = el(this.document, "span", { class: "count", text: "" });
      this.statusChip = el(this.document, "span", { class: "status", text: "live" });
      const titlebar = el(this.document, "div", { class: "titlebar" }, [
        el(this.document, "div", { class: "brand" }, [
          this.brandDot,
          this.document.createTextNode(" Injection")
        ]),
        this.brandCount,
        this.statusChip,
        el(this.document, "div", { class: "winbtns" }, [
          el(this.document, "button", {
            class: "winbtn",
            title: "Pause / resume scanning",
            text: "\u23F8",
            onClick: () => this.togglePause()
          }),
          el(this.document, "button", {
            class: "winbtn",
            title: "Minimize",
            text: "\u2013",
            onClick: () => this.toggleMinimize()
          }),
          el(this.document, "button", {
            class: "winbtn",
            title: "Maximize",
            text: "\u2922",
            onClick: () => this.toggleMaximize()
          }),
          el(this.document, "button", {
            class: "winbtn close",
            title: "Close watcher",
            text: "\u2715",
            onClick: () => this.destroy()
          })
        ])
      ]);
      this.titlebar = titlebar;
      this.panel.appendChild(titlebar);
    }
    buildBody() {
      this.log = el(this.document, "div", {
        class: "log",
        role: "listbox",
        "aria-label": "Changed variables"
      });
      this.logCount = el(this.document, "span", { text: "0" });
      const nav = el(this.document, "div", { class: "nav" }, [
        el(this.document, "div", { class: "nav-head" }, [
          el(this.document, "span", { text: "changes" }),
          this.logCount
        ]),
        this.log
      ]);
      this.detail = el(this.document, "div", {
        class: "detail",
        role: "region",
        "aria-label": "Variable detail"
      });
      this.actions = el(this.document, "div", { class: "actions" });
      this.buildActions();
      const pane = el(this.document, "div", { class: "pane" }, [this.detail, this.actions]);
      this.pane = pane;
      this.nav = nav;
      this.body = el(this.document, "div", { class: "body" }, [nav, pane]);
      this.panel.appendChild(this.body);
    }
    buildActions() {
      const actions = [
        ["Copy path", () => this.copy(this.selected || "", "path copied")],
        [
          "Copy value",
          () => {
            const change = this.selected ? this.watcher.history.get(this.selected) : null;
            if (!change) return this.setMessage("select a change first", "err");
            this.copy(formatValue(change.value, 400), "value copied");
          }
        ],
        ["Copy JSON", () => this.copy(this.selectedJson(), "JSON copied")],
        ["Export all", () => this.exportJson()],
        ["Depth +", () => this.setDepth(this.watcher.options.maxDepth + 1)],
        ["Depth \u2212", () => this.setDepth(this.watcher.options.maxDepth - 1)],
        ["Pause", () => this.togglePause()],
        ["Clear", () => this.clearHistory()],
        ["Reset", () => this.resetBaseline()]
      ];
      for (const [label, handler] of actions) {
        this.actions.appendChild(
          el(this.document, "button", { class: "btn", text: label, onClick: handler })
        );
      }
      this.pauseButton = this.actions.children[6];
    }
    buildFoot() {
      this.searchInput = el(this.document, "input", {
        class: "search",
        type: "search",
        placeholder: "Filter path or value\u2026",
        "aria-label": "Filter changes",
        onInput: (event) => {
          this.filter = event.target.value;
          this.savePrefs();
          this.render(true);
        }
      });
      this.depthSelect = el(
        this.document,
        "select",
        {
          title: "How deep to scan",
          "aria-label": "Scan depth",
          onChange: (event) => this.setDepth(Number(event.target.value))
        },
        [1, 2, 3, 4, 5, 6].map(
          (depth) => el(this.document, "option", { value: depth, text: `depth ${depth}` })
        )
      );
      this.foot = el(this.document, "div", { class: "foot" }, [
        this.searchInput,
        el(
          this.document,
          "label",
          {
            title: "Only show changes in the last N seconds",
            style: "display:flex;align-items:center;gap:4px;color:#9a98a0;font-size:10px;"
          },
          [
            el(this.document, "input", {
              type: "checkbox",
              "aria-label": "Only recent changes",
              onChange: (event) => {
                this.recentOnly = event.target.checked ? 1e4 : 0;
                this.render(true);
              }
            }),
            this.document.createTextNode("recent")
          ]
        ),
        this.depthSelect
      ]);
      this.panel.appendChild(this.foot);
      this.recentOnly = 0;
    }
    // ------------------------------------------------------------------ prefs
    applyPrefs() {
      const p = this.prefs || {};
      if (this.depthSelect) this.depthSelect.value = String(this.watcher.options.maxDepth);
      if (Number.isFinite(p.depth)) this.setDepth(p.depth, false);
      if (p.filter) {
        this.filter = String(p.filter);
        if (this.searchInput) this.searchInput.value = this.filter;
      }
      if (Number.isFinite(p.width) && Number.isFinite(p.height)) {
        this.panel.style.width = `${Math.max(360, p.width)}px`;
        this.panel.style.height = `${Math.max(200, p.height)}px`;
      }
      if (Number.isFinite(p.left) && Number.isFinite(p.top)) {
        this.setPosition(p.left, p.top);
      }
    }
    savePrefs() {
      const rect = this.panel.getBoundingClientRect();
      writeStored(this.window, {
        ...this.prefs,
        depth: this.watcher.options.maxDepth,
        filter: this.filter,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        left: Math.round(rect.left),
        top: Math.round(rect.top)
      });
    }
    // -------------------------------------------------------------- interaction
    setPosition(left, top) {
      const maxLeft = Math.max(0, this.window.innerWidth - 80);
      const maxTop = Math.max(0, this.window.innerHeight - 30);
      this.panel.style.left = `${Math.min(Math.max(0, left), maxLeft)}px`;
      this.panel.style.top = `${Math.min(Math.max(0, top), maxTop)}px`;
      this.panel.style.right = "auto";
      this.panel.style.bottom = "auto";
    }
    /**
     * Drag via pointer capture on the title bar. Because the pointer is captured by
     * the bar itself, moves are delivered to us without ever touching this.document.
     */
    bindDrag() {
      const signal = this.abort.signal;
      let startX = 0;
      let startY = 0;
      let originLeft = 0;
      let originTop = 0;
      let dragging = false;
      this.titlebar.addEventListener(
        "pointerdown",
        (event) => {
          if (event.button !== 0) return;
          if (event.target.closest(".winbtn")) return;
          if (this.maximized) return;
          const rect = this.panel.getBoundingClientRect();
          dragging = true;
          startX = event.clientX;
          startY = event.clientY;
          originLeft = rect.left;
          originTop = rect.top;
          this.titlebar.setPointerCapture(event.pointerId);
          event.preventDefault();
        },
        { signal }
      );
      this.titlebar.addEventListener(
        "pointermove",
        (event) => {
          if (!dragging) return;
          this.setPosition(
            originLeft + (event.clientX - startX),
            originTop + (event.clientY - startY)
          );
        },
        { signal }
      );
      const end = (event) => {
        if (!dragging) return;
        dragging = false;
        if (this.titlebar.hasPointerCapture?.(event.pointerId)) {
          this.titlebar.releasePointerCapture(event.pointerId);
        }
        this.savePrefs();
      };
      this.titlebar.addEventListener("pointerup", end, { signal });
      this.titlebar.addEventListener("pointercancel", end, { signal });
    }
    bindResize() {
      const signal = this.abort.signal;
      const handle = this.panel.querySelector(".resizer");
      let startX = 0;
      let startY = 0;
      let startW = 0;
      let startH = 0;
      let resizing = false;
      handle.addEventListener(
        "pointerdown",
        (event) => {
          if (this.maximized) return;
          const rect = this.panel.getBoundingClientRect();
          resizing = true;
          startX = event.clientX;
          startY = event.clientY;
          startW = rect.width;
          startH = rect.height;
          handle.setPointerCapture(event.pointerId);
          event.preventDefault();
        },
        { signal }
      );
      handle.addEventListener(
        "pointermove",
        (event) => {
          if (!resizing) return;
          this.panel.style.width = `${Math.max(360, startW + event.clientX - startX)}px`;
          this.panel.style.height = `${Math.max(200, startH + event.clientY - startY)}px`;
        },
        { signal }
      );
      const end = (event) => {
        if (!resizing) return;
        resizing = false;
        if (handle.hasPointerCapture?.(event.pointerId)) {
          handle.releasePointerCapture(event.pointerId);
        }
        this.savePrefs();
      };
      handle.addEventListener("pointerup", end, { signal });
      handle.addEventListener("pointercancel", end, { signal });
    }
    bindKeyboard() {
      const signal = this.abort.signal;
      this.panel.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            this.destroy();
            return;
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (event.target === this.searchInput) return;
            event.preventDefault();
            this.stepSelection(event.key === "ArrowDown" ? 1 : -1);
          }
        },
        { signal }
      );
    }
    stepSelection(delta) {
      const paths = this.order;
      if (paths.length === 0) return;
      const index = paths.indexOf(this.selected);
      const next = index === -1 ? 0 : Math.min(paths.length - 1, Math.max(0, index + delta));
      this.select(paths[next], { scrollIntoView: true });
    }
    togglePause(force) {
      this.paused = typeof force === "boolean" ? force : !this.paused;
      this.panel.classList.toggle("paused", this.paused);
      this.statusChip.textContent = this.paused ? "paused" : "live";
      if (this.pauseButton) {
        this.pauseButton.textContent = this.paused ? "Resume" : "Pause";
        this.pauseButton.classList.toggle("primary", this.paused);
      }
      this.render(true);
    }
    toggleMinimize(force) {
      this.minimized = typeof force === "boolean" ? force : !this.minimized;
      this.panel.classList.toggle("minimized", this.minimized);
      if (this.minimized && this.selected) this.panel.classList.remove("maximized");
    }
    toggleMaximize() {
      this.maximized = !this.maximized;
      this.panel.classList.toggle("maximized", this.maximized);
      this.minimized = false;
      this.panel.classList.remove("minimized");
    }
    setDepth(depth, persist = true) {
      const clamped = Math.min(6, Math.max(1, Math.round(depth)));
      this.watcher.options.maxDepth = clamped;
      if (this.depthSelect) this.depthSelect.value = String(clamped);
      this.setMessage(`scanning ${clamped + 1} levels deep`, "ok");
      this.render(true);
      if (persist) this.savePrefs();
    }
    clearHistory() {
      this.watcher.clearHistory();
      this.selected = null;
      this.render(true);
      this.setMessage("history cleared", "ok");
    }
    resetBaseline() {
      this.watcher.reset();
      this.watcher.scan(this.root);
      this.selected = null;
      this.render(true);
      this.setMessage("baseline rebuilt from current state", "ok");
    }
    setMessage(text, tone) {
      this.message = text ? { text, tone } : null;
      this.paintMessage();
    }
    paintMessage() {
      if (!this.msgEl) return;
      this.msgEl.textContent = this.message ? this.message.text : "";
      this.msgEl.className = `msg ${this.message ? this.message.tone : ""}`;
    }
    copyWithExecCommand(text) {
      if (typeof this.document.execCommand !== "function") return false;
      const activeElement = this.document.activeElement;
      const textarea = this.document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.left = "-9999px";
      this.document.body.appendChild(textarea);
      textarea.select();
      let copied;
      try {
        copied = this.document.execCommand("copy");
      } catch {
      } finally {
        textarea.remove();
        if (activeElement?.isConnected) activeElement.focus();
      }
      return copied === true;
    }
    async copy(text, okMessage) {
      if (!text) return this.setMessage("nothing to copy", "err");
      try {
        if (this.window.navigator?.clipboard?.writeText) {
          await this.window.navigator.clipboard.writeText(text);
        } else if (!this.copyWithExecCommand(text)) {
          this.setMessage("clipboard unavailable \u2014 browser blocked copying", "err");
          return;
        }
        this.setMessage(okMessage, "ok");
      } catch {
        if (this.copyWithExecCommand(text)) this.setMessage(okMessage, "ok");
        else this.setMessage("clipboard unavailable \u2014 browser blocked copying", "err");
      }
    }
    selectedJson() {
      const change = this.selected ? this.watcher.history.get(this.selected) : null;
      if (!change) return "";
      return JSON.stringify(
        {
          path: change.path,
          kind: change.kind,
          value: change.value,
          previous: change.previous,
          changes: change.count,
          at: new Date(change.time).toISOString(),
          aliases: this.watcher.aliasesFor(change.path)
        },
        null,
        2
      );
    }
    exportJson() {
      const rows = this.watcher.rows({ filter: this.filter });
      const payload = {
        generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        url: this.window.location.href,
        depth: this.watcher.options.maxDepth,
        stats: this.watcher.stats,
        changes: rows.map((change) => ({
          path: change.path,
          kind: change.kind,
          value: change.value,
          previous: change.previous,
          changes: change.count
        }))
      };
      this.copy(JSON.stringify(payload, null, 2), `${rows.length} changes copied as JSON`);
    }
    // ------------------------------------------------------------------- loop
    _onVisibility() {
      if (this.document.hidden) this.wasPaused = this.paused;
      else if (!this.wasPaused && this.paused) this.togglePause(false);
    }
    _tick() {
      if (this.document.hidden) return;
      this.now = Date.now();
      if (!this.paused) {
        this.watcher.scan(this.root);
      } else {
        this.watcher.scan(this.root);
      }
      this.render();
    }
    // ------------------------------------------------------------------ render
    render(force = false) {
      const rows = this.watcher.rows({
        filter: this.filter,
        kinds: this.kinds,
        maxRows: 200
      }).filter((change) => !this.recentOnly || this.now - change.time <= this.recentOnly);
      const signature = rows.map((r) => `${r.path}:${r.seq}`).join("|");
      const changed = force || signature !== this.lastRenderSignature;
      this.lastRenderSignature = signature;
      this.paintCounts(rows.length);
      if (changed) this.reconcileLog(rows);
      this.paintSelection();
      this.paintStatus();
    }
    paintCounts(total) {
      this.logCount.textContent = String(this.watcher.history.size);
      const scanned = this.watcher.stats.scanned;
      const truncated = this.watcher.stats.truncated ? " \xB7 capped" : "";
      this.brandCount.textContent = total || this.watcher.history.size ? `${this.watcher.history.size} tracked \xB7 ${scanned} values${truncated}` : `${scanned} values watched${truncated}`;
    }
    paintStatus() {
      if (this.paused) return;
      if (this.watcher.stats.truncated) {
        this.statusChip.textContent = "capped";
        this.statusChip.style.color = "#f0b429";
        this.statusChip.style.borderColor = "#6b5320";
      } else {
        this.statusChip.textContent = "live";
        this.statusChip.style.color = "";
        this.statusChip.style.borderColor = "";
      }
    }
    /**
     * Reconcile the log by path instead of rebuilding it. This keeps scroll
     * position, keeps the selection, and never destroys an input mid-edit.
     */
    reconcileLog(rows) {
      const log = this.log;
      const previousHeight = log.scrollHeight;
      const previousTop = log.scrollTop;
      if (rows.length === 0) {
        if (this.emptyEl) this.emptyEl.remove();
        this.emptyEl = el(this.document, "div", { class: "empty-log" }, [
          el(this.document, "div", { text: "Waiting for a variable to change\u2026" }),
          el(this.document, "div", {
            text: "Interact with the page \u2014 click, hover, or let it tick."
          })
        ]);
        log.replaceChildren(this.emptyEl);
        for (const entry of this.rows.values()) entry.el.remove();
        this.rows.clear();
        this.order = [];
        this.paintDetail();
        return;
      }
      if (this.emptyEl) {
        this.emptyEl.remove();
        this.emptyEl = null;
      }
      const seen = /* @__PURE__ */ new Set();
      let reference = null;
      for (const change of rows) {
        seen.add(change.path);
        let entry = this.rows.get(change.path);
        if (!entry) {
          entry = this.createEntry(change);
          this.rows.set(change.path, entry);
          log.insertBefore(entry.el, reference);
        }
        this.updateEntry(entry, change);
        const desiredNext = entry.el.nextSibling;
        if (reference === null) {
          if (desiredNext !== log.lastChild || entry.el.nextSibling) {
            if (entry.el.nextSibling) log.appendChild(entry.el);
          }
          reference = entry.el;
          log.appendChild(entry.el);
        } else {
          if (entry.el.previousSibling !== reference) {
            log.insertBefore(entry.el, reference.nextSibling);
          }
          reference = entry.el;
        }
      }
      for (const [path, entry] of this.rows) {
        if (seen.has(path)) continue;
        entry.el.remove();
        this.rows.delete(path);
      }
      this.order = rows.map((row) => row.path);
      const delta = log.scrollHeight - previousHeight;
      if (previousTop > 0 && delta > 0) log.scrollTop = previousTop + delta;
    }
    createEntry(change) {
      const kind = el(this.document, "span", { class: "kind" });
      const name = el(this.document, "span", { class: "name", text: change.path });
      const value = el(this.document, "span", { class: "val", text: "" });
      const badge = el(this.document, "span", { class: "badge", text: "" });
      const node = el(
        this.document,
        "div",
        {
          class: "entry",
          dataset: { kind: change.kind },
          role: "option",
          title: change.path,
          onClick: () => this.select(change.path)
        },
        [kind, name, value, badge]
      );
      return {
        el: node,
        name,
        value,
        badge,
        kind,
        lastKind: change.kind,
        lastCount: -1,
        lastSeq: -1,
        lastValue: void 0
      };
    }
    updateEntry(entry, change) {
      if (entry.lastKind !== change.kind) {
        entry.el.dataset.kind = change.kind;
        entry.lastKind = change.kind;
      }
      if (entry.lastCount !== change.count) {
        entry.badge.textContent = change.count > 1 ? `\xD7${change.count}` : timeAgo(change.time, this.now);
        entry.lastCount = change.count;
      }
      entry.el.classList.toggle("selected", this.selected === change.path);
      entry.el.setAttribute("aria-selected", String(this.selected === change.path));
      if (entry.lastSeq !== change.seq) {
        entry.name.textContent = change.path;
        entry.lastSeq = change.seq;
      }
      if (entry.lastValue !== change.value) {
        entry.value.textContent = formatValue(change.value, 18);
        entry.lastValue = change.value;
      }
    }
    select(path, { scrollIntoView = false } = {}) {
      this.selected = path;
      for (const [entryPath, entry] of this.rows) {
        const isSelected = entryPath === path;
        entry.el.classList.toggle("selected", isSelected);
        entry.el.setAttribute("aria-selected", String(isSelected));
        if (isSelected && scrollIntoView) entry.el.scrollIntoView({ block: "nearest" });
      }
      this.paintDetail();
    }
    paintSelection() {
      for (const [path, entry] of this.rows) {
        const isSelected = path === this.selected;
        entry.el.classList.toggle("selected", isSelected);
        entry.el.setAttribute("aria-selected", String(isSelected));
      }
    }
    paintDetail() {
      const change = this.selected ? this.watcher.history.get(this.selected) : null;
      if (!change) {
        this.detail.replaceChildren(
          el(this.document, "div", { class: "hint" }, [
            el(this.document, "div", { text: "No variable selected." }),
            el(this.document, "div", { text: "Pick a change on the left to inspect and edit it." })
          ])
        );
        this.editInput = null;
        this.msgEl = null;
        return;
      }
      const kindClass = change.kind === "deleted" ? "gone" : change.kind;
      const aliases = this.watcher.aliasesFor(change.path);
      const rows = [
        el(this.document, "div", { class: "path", text: change.path }),
        el(this.document, "div", { class: "row" }, [
          el(this.document, "span", { class: "k", text: "kind" }),
          el(this.document, "span", { class: "v", text: change.kind })
        ]),
        el(this.document, "div", { class: "row" }, [
          el(this.document, "span", { class: "k", text: "value" }),
          el(this.document, "span", {
            class: `v ${kindClass}`,
            text: formatValue(change.value, 400)
          })
        ]),
        el(this.document, "div", { class: "row" }, [
          el(this.document, "span", { class: "k", text: "previous" }),
          el(this.document, "span", {
            class: `v ${kindClass}`,
            text: formatValue(change.previous, 400)
          })
        ]),
        el(this.document, "div", { class: "row" }, [
          el(this.document, "span", { class: "k", text: "changes" }),
          el(this.document, "span", {
            class: "v",
            text: `${change.count} \xB7 ${timeAgo(change.time, Date.now())} ago`
          })
        ])
      ];
      if (aliases.length) {
        rows.push(
          el(this.document, "div", { class: "row" }, [
            el(this.document, "span", { class: "k", text: "aliases" }),
            el(this.document, "span", { class: "v", text: aliases.join(", ") })
          ])
        );
      }
      if (change.kind !== "deleted") {
        const input = el(this.document, "input", {
          type: "text",
          value: formatValue(change.value, 400),
          spellcheck: "false",
          "aria-label": `New value for ${change.path}`,
          onKeydown: (event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              this.applyEdit();
            }
          }
        });
        this.editInput = input;
        this.msgEl = el(this.document, "div", { class: "msg" });
        rows.push(
          el(this.document, "div", { class: "editbar" }, [
            input,
            el(this.document, "button", {
              class: "btn primary",
              text: "Set",
              onClick: () => this.applyEdit()
            })
          ])
        );
        rows.push(this.msgEl);
      } else {
        this.editInput = null;
        this.msgEl = el(this.document, "div", { class: "msg" });
        rows.push(
          el(this.document, "div", { class: "row" }, [
            el(this.document, "span", { class: "k", text: "note" }),
            el(this.document, "span", {
              class: "v gone",
              text: "property was removed from the page"
            })
          ])
        );
        rows.push(this.msgEl);
      }
      this.detail.replaceChildren(...rows);
      this.paintMessage();
    }
    applyEdit() {
      if (!this.editInput || !this.selected) return;
      const change = this.watcher.history.get(this.selected);
      if (!change) return;
      const coerced = coerceInput(this.editInput.value, change.kind);
      if (!coerced.ok) {
        this.editInput.classList.add("bad");
        this.setMessage(coerced.reason, "err");
        return;
      }
      this.editInput.classList.remove("bad");
      const result = this.watcher.write(this.selected, coerced.value);
      if (!result.ok) {
        this.setMessage(`not written: ${result.reason}`, "err");
        return;
      }
      this.setMessage("written to page", "ok");
      this.render(true);
    }
  };

  // src/index.js
  var GLOBAL_KEY = "__injection__";
  var VERSION = "2.0.0";
  function inject(options = {}) {
    const win = options.window || globalThis.window || globalThis;
    const existing = win[GLOBAL_KEY];
    if (existing?.panel && existing.panel.host?.isConnected) {
      if (options.reveal !== false) existing.panel.reveal();
      return existing.panel;
    }
    const panel = new VariableWatcherPanel({ ...options, window: win }).mount();
    win[GLOBAL_KEY] = { panel };
    return panel;
  }
  function destroy(win = globalThis.window || globalThis) {
    const existing = win[GLOBAL_KEY];
    if (!existing?.panel) return false;
    existing.panel.destroy();
    return true;
  }
  function isMounted(win = globalThis.window || globalThis) {
    return Boolean(win[GLOBAL_KEY]?.panel?.host?.isConnected);
  }

  // src/boot.js
  var API_NAME = "injection";
  function publishGlobalApi() {
    const existing = globalThis[API_NAME];
    if (existing && existing.version === VERSION && existing.isMounted) {
      return existing;
    }
    const api = {
      version: VERSION,
      inject,
      destroy,
      isMounted,
      get panel() {
        return globalThis.__injection__?.panel ?? null;
      }
    };
    globalThis[API_NAME] = api;
    return api;
  }
  function boot() {
    const api = publishGlobalApi();
    try {
      api.inject();
    } catch (error) {
      console.error("[injection] failed to mount:", error);
    }
    return api;
  }
  publishGlobalApi();
  if (typeof document === "undefined") {
  } else if (document.body) {
    boot();
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
