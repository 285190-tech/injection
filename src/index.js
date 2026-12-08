/**
 * index.js — public entry point.
 *
 * Guarantees a singleton: re-injecting the script (userscript manager, hot
 * reload, SPA remount, or a second DevTools paste) reveals the existing panel
 * instead of leaking a second interval and a second overlay.
 */

import { VariableWatcherPanel } from './panel.js';
import { StateWatcher } from './scanner.js';

const GLOBAL_KEY = '__injection__';

/**
 * @param {object} [options]
 * @param {object} [options.root]
 * @param {number} [options.interval]
 * @param {number} [options.maxDepth]
 * @param {boolean} [options.reveal]  focus the existing panel if already mounted
 * @returns {VariableWatcherPanel}
 */
export function inject(options = {}) {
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

/** Remove the panel if present. Safe to call repeatedly. */
export function destroy(win = globalThis.window || globalThis) {
  const existing = win[GLOBAL_KEY];
  if (!existing?.panel) return false;
  existing.panel.destroy();
  return true;
}

/** True when a panel is currently mounted. */
export function isMounted(win = globalThis.window || globalThis) {
  return Boolean(win[GLOBAL_KEY]?.panel?.host?.isConnected);
}

export { VariableWatcherPanel, StateWatcher };

// Auto-inject only for the bundled bookmarklet/userscript build, or when the
// script element opts in with data-auto.
if (
  typeof document !== 'undefined' &&
  (globalThis.__INJECTION_AUTO__ || document.currentScript?.dataset?.auto !== undefined)
) {
  const start = () => inject();
  // Only defer when there is genuinely nowhere to mount yet: a <body> that
  // already exists is enough, even while the document is still "loading".
  if (!document.body && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
