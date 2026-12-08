# Injection

A live variable watcher for the browser. It injects a floating panel that watches
`window`, reports which variables change, and lets you **edit values back** to test
what happens — a spy window for page state instead of network traffic.

The panel layout is inspired by [SimpleSpy](https://github.com/78n/SimpleSpy); see
[NOTICE.md](NOTICE.md) for exactly what that means (no code was copied, and the
licences differ).

```
┌──────────────────────────────────────────────┐
│ ● Injection   12 tracked · 480 values   live │
├───────────────┬──────────────────────────────┤
│ CHANGES    12 │ game.cookies                 │
│ ● game.cookies│ kind      number             │
│   game.cps  4 │ value     42                 │
│ ● loop.tick   │ previous  41                 │
│   flag  ×3    │ changes   12 · 2s ago        │
│   tempSession │ ┌──────────────┐ ┌───┐       │
│               │ │ 42           │ │Set│       │
│               │ └──────────────┘ └───┘       │
│               │ [Copy] [JSON] [Export] …     │
├───────────────┴──────────────────────────────┤
│ [Filter path or value…]  ☐ recent  depth 3 ▾ │
└──────────────────────────────────────────────┘
```

## Quick start

```bash
npm install
npm run build     # writes dist/injection.js (IIFE), .mjs (ESM), bookmarklet, userscript
npm run demo      # serves the playground at http://localhost:4173/demo/
```

Then open <http://localhost:4173/demo/>. The demo page loads the real built bundle,
so what you see is the shipped artifact.

### Other ways to run it

| Method | How |
| --- | --- |
| DevTools | Paste the contents of `dist/injection.js` into the console. |
| Bookmarklet | Create a bookmark whose URL is the contents of `dist/bookmarklet.txt`. |
| Userscript | Install `dist/injection.user.js` with Tampermonkey/Violentmonkey. |
| As a library | `import { inject, destroy } from './dist/injection.mjs'` |

Calling `inject()` again never creates a second panel — it reveals the existing one.

## What it does

- **Detects changes** to primitive values on `window` (numbers, strings, booleans),
  including variables that **appear** after the baseline and variables that are
  **deleted**.
- **Writes edits back** by re-resolving the path against the live tree on every
  write, so an object that was replaced by the page is not written into a ghost.
  Read-only, frozen, and rejected assignments report an error instead of a fake
  success.
- **Keeps a bounded history** (500 entries by default) and renders newest-first,
  with a per-path change counter (`×3`).
- **Filters** by free text across path, current value, and previous value, plus a
  "recent only" toggle.
- **Exports** the current view to the clipboard as JSON.
- **Stays out of the page's way**: rendered in a shadow root, no `document`-level
  event handlers, no globals leaked, and a single interval that is cleared on close.

## Keyboard

| Key | Action |
| --- | --- |
| `↑` / `↓` | Move the selection |
| `Enter` | Apply the edit in the focused field |
| `Esc` | Close the panel |

## Limits (by design)

- **Polling, not interception.** Changes are sampled every 400 ms. A value that
  changes and reverts inside one window is not reported.
- **Primitives only.** `Map`, `Set`, typed arrays, and getters/setters on class
  prototypes are not diffed.
- **Depth.** Scans 4 levels by default (adjustable 2–7 in the title bar / footer).
  Paths are dotted only; keys containing `.` or `[` are skipped.
- **Budget.** At most 20,000 values per scan; when the cap is hit the status chip
  reads `capped` so you know the list is partial.
- **Aliasing.** An object reachable from two paths yields one row; the other paths
  are shown as `aliases` in the detail pane.
- The panel refuses to edit a value whose current kind it cannot parse — it will
  not guess that `"no"` means `false`.

## Development

```bash
npm test          # 51 tests: pure scanner logic + jsdom integration
npm run lint      # eslint, with a rule that forbids innerHTML
npm run check     # lint + format + tests
node scripts/smoke.mjs   # verify the built bundles end to end
```

Source layout:

| File | Responsibility |
| --- | --- |
| `src/scanner.js` | Pure diffing/coercion logic. No DOM. Fully unit-tested. |
| `src/panel.js` | The overlay: DOM, styles, rendering, interaction. |
| `src/index.js` | Singleton `inject()` / `destroy()`, auto-mount guard. |
| `build.js` | esbuild bundles + bookmarklet + userscript generation. |
| `scripts/serve.mjs` | Zero-dependency static server for the demo. |
| `scripts/smoke.mjs` | Loads the real bundles in jsdom and drives them. |

`main.js` is the original single-file prototype, kept for reference. It is
superseded by `src/` and is **not** part of the build. Do not ship it.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for the
SimpleSpy attribution and the non-commercial constraint that applies to the
*visual design*.
