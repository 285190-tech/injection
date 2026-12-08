/**
 * boot.js — the standalone entry point used by the bookmarklet, the userscript,
 * and anyone pasting the IIFE build into DevTools.
 *
 * Why this file exists: `src/index.js` is a library. It must not mount anything
 * on its own, otherwise simply importing it in a page or a test would open a
 * panel. Scripts that are *meant* to run (bookmarklet, userscript) need the
 * opposite behaviour. Keeping the two entry points separate means the mounting
 * decision is a property of the build, not a global flag a user has to set.
 *
 * The old build gated auto-mount behind `window.__INJECTION_AUTO__` or a
 * `data-auto` attribute, so a bookmarklet click silently did nothing. That is
 * fixed here: this module always mounts, and always publishes a global API.
 */

import { inject, destroy, isMounted, VERSION } from './index.js';

const API_NAME = 'injection';

/**
 * Publish `window.injection` so the panel can be scripted from the console:
 *   injection.inject()   — open (or reveal) the panel
 *   injection.destroy()  — remove it
 *   injection.isMounted  — boolean check
 */
function publishGlobalApi() {
  const existing = globalThis[API_NAME];
  // Re-running the bookmarklet must not replace a live API object: the panel
  // holds a reference and destroying through a stale copy would be surprising.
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
    },
  };
  globalThis[API_NAME] = api;
  return api;
}

/** Mount now, or as soon as there is somewhere to mount. */
function boot() {
  const api = publishGlobalApi();
  try {
    api.inject();
  } catch (error) {
    console.error('[injection] failed to mount:', error);
  }
  return api;
}

publishGlobalApi();

if (typeof document === 'undefined') {
  // Non-DOM environment (SSR, a worker): expose the API but never mount.
} else if (document.body) {
  boot();
} else if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

export { boot };
