/**
 * panel.js — the Live Variable Watcher overlay.
 *
 * Layout is *inspired by* SimpleSpy's compact dark three-pane spy window
 * (title bar + left log list + right detail/actions), reimplemented from
 * scratch in plain DOM. No SimpleSpy code is copied; see NOTICE.md.
 *
 * Robustness rules this file follows:
 *  - Dynamic text is written with textContent, never innerHTML (no injection).
 *  - Pointer handling uses setPointerCapture on the panel's own elements, so no
 *    document-level handlers are installed and page handlers are never clobbered.
 *  - Rows are reconciled by path, so scroll position and in-flight typing survive
 *    a refresh.
 *  - Rendered inside a shadow root, so page CSS cannot restyle the panel and panel
 *    CSS cannot leak into the page.
 */

import { StateWatcher, coerceInput, formatValue, DEFAULTS } from './scanner.js';

const HOST_ID = 'injection-watcher-host';
const STORAGE_KEY = 'injection-watcher:v2';

const STYLES = `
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

/** Tiny element helper. Text is always assigned as text, never as HTML. */
function el(doc, tag, props = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') node.textContent = String(value);
    else if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value !== undefined && value !== null) {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child);
  }
  return node;
}

function readStored(win) {
  try {
    const raw = win.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStored(win, data) {
  try {
    win.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* private mode / quota — purely cosmetic */
  }
}

function timeAgo(then, now) {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 1) return 'now';
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.round(minutes / 60)}h`;
}

export class VariableWatcherPanel {
  /**
   * @param {object} [options]
   * @param {object} [options.root]   object to watch, defaults to window
   * @param {number} [options.interval]  scan cadence in ms
   * @param {number} [options.maxDepth]
   */
  constructor(options = {}) {
    // Resolve the DOM environment once so the panel can be driven by jsdom in
    // tests and by the real page in production.
    const win = options.window || globalThis.window;
    if (!win || !win.document) {
      throw new Error('VariableWatcherPanel requires a window with a document');
    }
    this.window = win;
    this.document = win.document;
    this.root = options.root || win;
    this.interval = options.interval ?? 400;
    this.watcher = new StateWatcher({ maxDepth: options.maxDepth ?? DEFAULTS.maxDepth });
    this.selected = null;
    this.filter = '';
    this.paused = false;
    this.minimized = false;
    this.maximized = false;
    this.kinds = new Set(['number', 'string', 'boolean', 'deleted']);
    this.rows = new Map(); // path -> { entry, refs }
    this.order = [];
    this.timer = null;
    // Use the host window's AbortController: an AbortSignal from another realm
    // (e.g. Node's) is rejected by the browser's addEventListener.
    const AbortControllerImpl = win.AbortController || globalThis.AbortController;
    this.abort = new AbortControllerImpl();
    this.lastRenderSignature = '';
    this.message = null;
    this.now = Date.now();
    this.prefs = readStored(this.window);
    this._onVisibility = this._onVisibility.bind(this);
    this._tick = this._tick.bind(this);
  }

  /** Build the DOM and start scanning. */
  mount() {
    const host = this.document.createElement('div');
    host.id = HOST_ID;
    host.style.all = 'initial';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.appendChild(el(this.document, 'style', { text: STYLES }));

    this.panel = el(this.document, 'div', {
      class: 'panel',
      role: 'dialog',
      'aria-label': 'Live Variable Watcher',
    });
    this.buildTitlebar();
    this.buildBody();
    this.buildFoot();
    this.panel.appendChild(el(this.document, 'div', { class: 'resizer', title: 'Drag to resize' }));

    shadow.appendChild(this.panel);
    (this.document.body || this.document.documentElement).appendChild(host);

    this.host = host;
    this.shadow = shadow;

    this.applyPrefs();
    this.bindDrag();
    this.bindResize();
    this.bindKeyboard();
    this.document.addEventListener('visibilitychange', this._onVisibility, {
      signal: this.abort.signal,
    });

    // Baseline scan so the first changes are meaningful, then start the loop.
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
    this.document.removeEventListener('visibilitychange', this._onVisibility);
    this.host?.remove();
    this.host = null;
    if (this.window.__injection__?.panel === this) delete this.window.__injection__;
    return this;
  }

  // ---------------------------------------------------------------- building

  buildTitlebar() {
    this.brandDot = el(this.document, 'span', { class: 'dot', text: '●' });
    this.brandCount = el(this.document, 'span', { class: 'count', text: '' });
    this.statusChip = el(this.document, 'span', { class: 'status', text: 'live' });

    const titlebar = el(this.document, 'div', { class: 'titlebar' }, [
      el(this.document, 'div', { class: 'brand' }, [
        this.brandDot,
        this.document.createTextNode(' Injection'),
      ]),
      this.brandCount,
      this.statusChip,
      el(this.document, 'div', { class: 'winbtns' }, [
        el(this.document, 'button', {
          class: 'winbtn',
          title: 'Pause / resume scanning',
          text: '⏸',
          onClick: () => this.togglePause(),
        }),
        el(this.document, 'button', {
          class: 'winbtn',
          title: 'Minimize',
          text: '–',
          onClick: () => this.toggleMinimize(),
        }),
        el(this.document, 'button', {
          class: 'winbtn',
          title: 'Maximize',
          text: '⤢',
          onClick: () => this.toggleMaximize(),
        }),
        el(this.document, 'button', {
          class: 'winbtn close',
          title: 'Close watcher',
          text: '✕',
          onClick: () => this.destroy(),
        }),
      ]),
    ]);

    this.titlebar = titlebar;
    this.panel.appendChild(titlebar);
  }

  buildBody() {
    this.log = el(this.document, 'div', {
      class: 'log',
      role: 'listbox',
      'aria-label': 'Changed variables',
    });
    this.logCount = el(this.document, 'span', { text: '0' });

    const nav = el(this.document, 'div', { class: 'nav' }, [
      el(this.document, 'div', { class: 'nav-head' }, [
        el(this.document, 'span', { text: 'changes' }),
        this.logCount,
      ]),
      this.log,
    ]);

    this.detail = el(this.document, 'div', {
      class: 'detail',
      role: 'region',
      'aria-label': 'Variable detail',
    });
    this.actions = el(this.document, 'div', { class: 'actions' });
    this.buildActions();

    const pane = el(this.document, 'div', { class: 'pane' }, [this.detail, this.actions]);
    this.pane = pane;
    this.nav = nav;
    this.body = el(this.document, 'div', { class: 'body' }, [nav, pane]);
    this.panel.appendChild(this.body);
  }

  buildActions() {
    const actions = [
      ['Copy path', () => this.copy(this.selected || '', 'path copied')],
      [
        'Copy value',
        () => {
          const change = this.selected ? this.watcher.history.get(this.selected) : null;
          if (!change) return this.setMessage('select a change first', 'err');
          this.copy(formatValue(change.value, 400), 'value copied');
        },
      ],
      ['Copy JSON', () => this.copy(this.selectedJson(), 'JSON copied')],
      ['Export all', () => this.exportJson()],
      ['Depth +', () => this.setDepth(this.watcher.options.maxDepth + 1)],
      ['Depth −', () => this.setDepth(this.watcher.options.maxDepth - 1)],
      ['Pause', () => this.togglePause()],
      ['Clear', () => this.clearHistory()],
      ['Reset', () => this.resetBaseline()],
    ];
    for (const [label, handler] of actions) {
      this.actions.appendChild(
        el(this.document, 'button', { class: 'btn', text: label, onClick: handler }),
      );
    }
    this.pauseButton = this.actions.children[6];
  }

  buildFoot() {
    this.searchInput = el(this.document, 'input', {
      class: 'search',
      type: 'search',
      placeholder: 'Filter path or value…',
      'aria-label': 'Filter changes',
      onInput: (event) => {
        this.filter = event.target.value;
        this.savePrefs();
        this.render(true);
      },
    });

    this.depthSelect = el(
      this.document,
      'select',
      {
        title: 'How deep to scan',
        'aria-label': 'Scan depth',
        onChange: (event) => this.setDepth(Number(event.target.value)),
      },
      [1, 2, 3, 4, 5, 6].map((depth) =>
        el(this.document, 'option', { value: depth, text: `depth ${depth}` }),
      ),
    );

    this.foot = el(this.document, 'div', { class: 'foot' }, [
      this.searchInput,
      el(
        this.document,
        'label',
        {
          title: 'Only show changes in the last N seconds',
          style: 'display:flex;align-items:center;gap:4px;color:#9a98a0;font-size:10px;',
        },
        [
          el(this.document, 'input', {
            type: 'checkbox',
            'aria-label': 'Only recent changes',
            onChange: (event) => {
              this.recentOnly = event.target.checked ? 10_000 : 0;
              this.render(true);
            },
          }),
          this.document.createTextNode('recent'),
        ],
      ),
      this.depthSelect,
    ]);
    this.panel.appendChild(this.foot);
    this.recentOnly = 0;
  }

  // ------------------------------------------------------------------ prefs

  applyPrefs() {
    const p = this.prefs || {};
    // Always reflect the effective depth, even when there is nothing stored.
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
      top: Math.round(rect.top),
    });
  }

  // -------------------------------------------------------------- interaction

  setPosition(left, top) {
    const maxLeft = Math.max(0, this.window.innerWidth - 80);
    const maxTop = Math.max(0, this.window.innerHeight - 30);
    this.panel.style.left = `${Math.min(Math.max(0, left), maxLeft)}px`;
    this.panel.style.top = `${Math.min(Math.max(0, top), maxTop)}px`;
    this.panel.style.right = 'auto';
    this.panel.style.bottom = 'auto';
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
      'pointerdown',
      (event) => {
        if (event.button !== 0) return;
        if (event.target.closest('.winbtn')) return; // buttons handle their own clicks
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
      { signal },
    );

    this.titlebar.addEventListener(
      'pointermove',
      (event) => {
        if (!dragging) return;
        this.setPosition(
          originLeft + (event.clientX - startX),
          originTop + (event.clientY - startY),
        );
      },
      { signal },
    );

    const end = (event) => {
      if (!dragging) return;
      dragging = false;
      if (this.titlebar.hasPointerCapture?.(event.pointerId)) {
        this.titlebar.releasePointerCapture(event.pointerId);
      }
      this.savePrefs();
    };
    this.titlebar.addEventListener('pointerup', end, { signal });
    this.titlebar.addEventListener('pointercancel', end, { signal });
  }

  bindResize() {
    const signal = this.abort.signal;
    const handle = this.panel.querySelector('.resizer');
    let startX = 0;
    let startY = 0;
    let startW = 0;
    let startH = 0;
    let resizing = false;

    handle.addEventListener(
      'pointerdown',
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
      { signal },
    );

    handle.addEventListener(
      'pointermove',
      (event) => {
        if (!resizing) return;
        this.panel.style.width = `${Math.max(360, startW + event.clientX - startX)}px`;
        this.panel.style.height = `${Math.max(200, startH + event.clientY - startY)}px`;
      },
      { signal },
    );

    const end = (event) => {
      if (!resizing) return;
      resizing = false;
      if (handle.hasPointerCapture?.(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      this.savePrefs();
    };
    handle.addEventListener('pointerup', end, { signal });
    handle.addEventListener('pointercancel', end, { signal });
  }

  bindKeyboard() {
    const signal = this.abort.signal;
    // Escape closes, but only when focus is inside the panel.
    this.panel.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          this.destroy();
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (event.target === this.searchInput) return; // let the field behave normally
          event.preventDefault();
          this.stepSelection(event.key === 'ArrowDown' ? 1 : -1);
        }
      },
      { signal },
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
    this.paused = typeof force === 'boolean' ? force : !this.paused;
    this.panel.classList.toggle('paused', this.paused);
    this.statusChip.textContent = this.paused ? 'paused' : 'live';
    if (this.pauseButton) {
      this.pauseButton.textContent = this.paused ? 'Resume' : 'Pause';
      this.pauseButton.classList.toggle('primary', this.paused);
    }
    // Scanning continues while paused so history stays complete and ordered;
    // only the painting stops.
    this.render(true);
  }

  toggleMinimize(force) {
    this.minimized = typeof force === 'boolean' ? force : !this.minimized;
    this.panel.classList.toggle('minimized', this.minimized);
    if (this.minimized && this.selected) this.panel.classList.remove('maximized');
  }

  toggleMaximize() {
    this.maximized = !this.maximized;
    this.panel.classList.toggle('maximized', this.maximized);
    this.minimized = false;
    this.panel.classList.remove('minimized');
  }

  setDepth(depth, persist = true) {
    const clamped = Math.min(6, Math.max(1, Math.round(depth)));
    this.watcher.options.maxDepth = clamped;
    if (this.depthSelect) this.depthSelect.value = String(clamped);
    this.setMessage(`scanning ${clamped + 1} levels deep`, 'ok');
    this.render(true);
    if (persist) this.savePrefs();
  }

  clearHistory() {
    this.watcher.clearHistory();
    this.selected = null;
    // Repaint unconditionally: clearing while an input is focused must still work.
    this.render(true);
    this.setMessage('history cleared', 'ok');
  }

  resetBaseline() {
    this.watcher.reset();
    this.watcher.scan(this.root);
    this.selected = null;
    this.render(true);
    this.setMessage('baseline rebuilt from current state', 'ok');
  }

  setMessage(text, tone) {
    this.message = text ? { text, tone } : null;
    this.paintMessage();
  }

  paintMessage() {
    if (!this.msgEl) return;
    this.msgEl.textContent = this.message ? this.message.text : '';
    this.msgEl.className = `msg ${this.message ? this.message.tone : ''}`;
  }

  copyWithExecCommand(text) {
    if (typeof this.document.execCommand !== 'function') return false;
    const activeElement = this.document.activeElement;
    const textarea = this.document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    this.document.body.appendChild(textarea);
    textarea.select();
    let copied;
    try {
      copied = this.document.execCommand('copy');
    } catch {
      // Unsupported or denied by the browser.
    } finally {
      textarea.remove();
      if (activeElement?.isConnected) activeElement.focus();
    }
    return copied === true;
  }

  async copy(text, okMessage) {
    if (!text) return this.setMessage('nothing to copy', 'err');
    try {
      // Clipboard.writeText requires a secure context and may be denied. Keep a
      // legacy selection-based fallback for bookmarklets on older/insecure pages.
      if (this.window.navigator?.clipboard?.writeText) {
        await this.window.navigator.clipboard.writeText(text);
      } else if (!this.copyWithExecCommand(text)) {
        this.setMessage('clipboard unavailable — browser blocked copying', 'err');
        return;
      }
      this.setMessage(okMessage, 'ok');
    } catch {
      if (this.copyWithExecCommand(text)) this.setMessage(okMessage, 'ok');
      else this.setMessage('clipboard unavailable — browser blocked copying', 'err');
    }
  }

  selectedJson() {
    const change = this.selected ? this.watcher.history.get(this.selected) : null;
    if (!change) return '';
    return JSON.stringify(
      {
        path: change.path,
        kind: change.kind,
        value: change.value,
        previous: change.previous,
        changes: change.count,
        at: new Date(change.time).toISOString(),
        aliases: this.watcher.aliasesFor(change.path),
      },
      null,
      2,
    );
  }

  exportJson() {
    const rows = this.watcher.rows({ filter: this.filter });
    const payload = {
      generatedAt: new Date().toISOString(),
      url: this.window.location.href,
      depth: this.watcher.options.maxDepth,
      stats: this.watcher.stats,
      changes: rows.map((change) => ({
        path: change.path,
        kind: change.kind,
        value: change.value,
        previous: change.previous,
        changes: change.count,
      })),
    };
    this.copy(JSON.stringify(payload, null, 2), `${rows.length} changes copied as JSON`);
  }

  // ------------------------------------------------------------------- loop

  _onVisibility() {
    if (this.document.hidden) this.wasPaused = this.paused;
    else if (!this.wasPaused && this.paused) this.togglePause(false);
  }

  _tick() {
    // Don't burn cycles in a background tab.
    if (this.document.hidden) return;
    this.now = Date.now();
    if (!this.paused) {
      this.watcher.scan(this.root);
    } else {
      // Keep the baseline fresh so resuming doesn't dump a backlog.
      this.watcher.scan(this.root);
    }
    this.render();
  }

  // ------------------------------------------------------------------ render

  render(force = false) {
    const rows = this.watcher
      .rows({
        filter: this.filter,
        kinds: this.kinds,
        maxRows: 200,
      })
      .filter((change) => !this.recentOnly || this.now - change.time <= this.recentOnly);

    const signature = rows.map((r) => `${r.path}:${r.seq}`).join('|');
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
    const truncated = this.watcher.stats.truncated ? ' · capped' : '';
    this.brandCount.textContent =
      total || this.watcher.history.size
        ? `${this.watcher.history.size} tracked · ${scanned} values${truncated}`
        : `${scanned} values watched${truncated}`;
  }

  paintStatus() {
    if (this.paused) return;
    if (this.watcher.stats.truncated) {
      this.statusChip.textContent = 'capped';
      this.statusChip.style.color = '#f0b429';
      this.statusChip.style.borderColor = '#6b5320';
    } else {
      this.statusChip.textContent = 'live';
      this.statusChip.style.color = '';
      this.statusChip.style.borderColor = '';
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
      this.emptyEl = el(this.document, 'div', { class: 'empty-log' }, [
        el(this.document, 'div', { text: 'Waiting for a variable to change…' }),
        el(this.document, 'div', {
          text: 'Interact with the page — click, hover, or let it tick.',
        }),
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

    const seen = new Set();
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
      // maintain the desired order without touching nodes that are already right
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

    // Remove entries that fell out of the filtered view.
    for (const [path, entry] of this.rows) {
      if (seen.has(path)) continue;
      entry.el.remove();
      this.rows.delete(path);
    }
    this.order = rows.map((row) => row.path);

    // Keep the visual scroll position stable when rows are inserted above.
    const delta = log.scrollHeight - previousHeight;
    if (previousTop > 0 && delta > 0) log.scrollTop = previousTop + delta;
  }

  createEntry(change) {
    const kind = el(this.document, 'span', { class: 'kind' });
    const name = el(this.document, 'span', { class: 'name', text: change.path });
    const value = el(this.document, 'span', { class: 'val', text: '' });
    const badge = el(this.document, 'span', { class: 'badge', text: '' });
    const node = el(
      this.document,
      'div',
      {
        class: 'entry',
        dataset: { kind: change.kind },
        role: 'option',
        title: change.path,
        onClick: () => this.select(change.path),
      },
      [kind, name, value, badge],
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
      lastValue: undefined,
    };
  }

  updateEntry(entry, change) {
    if (entry.lastKind !== change.kind) {
      entry.el.dataset.kind = change.kind;
      entry.lastKind = change.kind;
    }
    if (entry.lastCount !== change.count) {
      entry.badge.textContent =
        change.count > 1 ? `×${change.count}` : timeAgo(change.time, this.now);
      entry.lastCount = change.count;
    }
    entry.el.classList.toggle('selected', this.selected === change.path);
    entry.el.setAttribute('aria-selected', String(this.selected === change.path));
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
      entry.el.classList.toggle('selected', isSelected);
      entry.el.setAttribute('aria-selected', String(isSelected));
      if (isSelected && scrollIntoView) entry.el.scrollIntoView({ block: 'nearest' });
    }
    this.paintDetail();
  }

  paintSelection() {
    for (const [path, entry] of this.rows) {
      const isSelected = path === this.selected;
      entry.el.classList.toggle('selected', isSelected);
      entry.el.setAttribute('aria-selected', String(isSelected));
    }
  }

  paintDetail() {
    const change = this.selected ? this.watcher.history.get(this.selected) : null;
    if (!change) {
      this.detail.replaceChildren(
        el(this.document, 'div', { class: 'hint' }, [
          el(this.document, 'div', { text: 'No variable selected.' }),
          el(this.document, 'div', { text: 'Pick a change on the left to inspect and edit it.' }),
        ]),
      );
      this.editInput = null;
      this.msgEl = null;
      return;
    }

    const kindClass = change.kind === 'deleted' ? 'gone' : change.kind;
    const aliases = this.watcher.aliasesFor(change.path);

    const rows = [
      el(this.document, 'div', { class: 'path', text: change.path }),
      el(this.document, 'div', { class: 'row' }, [
        el(this.document, 'span', { class: 'k', text: 'kind' }),
        el(this.document, 'span', { class: 'v', text: change.kind }),
      ]),
      el(this.document, 'div', { class: 'row' }, [
        el(this.document, 'span', { class: 'k', text: 'value' }),
        el(this.document, 'span', {
          class: `v ${kindClass}`,
          text: formatValue(change.value, 400),
        }),
      ]),
      el(this.document, 'div', { class: 'row' }, [
        el(this.document, 'span', { class: 'k', text: 'previous' }),
        el(this.document, 'span', {
          class: `v ${kindClass}`,
          text: formatValue(change.previous, 400),
        }),
      ]),
      el(this.document, 'div', { class: 'row' }, [
        el(this.document, 'span', { class: 'k', text: 'changes' }),
        el(this.document, 'span', {
          class: 'v',
          text: `${change.count} · ${timeAgo(change.time, Date.now())} ago`,
        }),
      ]),
    ];
    if (aliases.length) {
      rows.push(
        el(this.document, 'div', { class: 'row' }, [
          el(this.document, 'span', { class: 'k', text: 'aliases' }),
          el(this.document, 'span', { class: 'v', text: aliases.join(', ') }),
        ]),
      );
    }

    if (change.kind !== 'deleted') {
      const input = el(this.document, 'input', {
        type: 'text',
        value: formatValue(change.value, 400),
        spellcheck: 'false',
        'aria-label': `New value for ${change.path}`,
        onKeydown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            this.applyEdit();
          }
        },
      });
      this.editInput = input;
      this.msgEl = el(this.document, 'div', { class: 'msg' });
      rows.push(
        el(this.document, 'div', { class: 'editbar' }, [
          input,
          el(this.document, 'button', {
            class: 'btn primary',
            text: 'Set',
            onClick: () => this.applyEdit(),
          }),
        ]),
      );
      rows.push(this.msgEl);
    } else {
      this.editInput = null;
      this.msgEl = el(this.document, 'div', { class: 'msg' });
      rows.push(
        el(this.document, 'div', { class: 'row' }, [
          el(this.document, 'span', { class: 'k', text: 'note' }),
          el(this.document, 'span', {
            class: 'v gone',
            text: 'property was removed from the page',
          }),
        ]),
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
      this.editInput.classList.add('bad');
      this.setMessage(coerced.reason, 'err');
      return;
    }
    this.editInput.classList.remove('bad');

    const result = this.watcher.write(this.selected, coerced.value);
    if (!result.ok) {
      this.setMessage(`not written: ${result.reason}`, 'err');
      return;
    }
    this.setMessage('written to page', 'ok');
    this.render(true);
  }
}
