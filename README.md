# Injection

A live variable watcher for the browser, delivered as a **bookmarklet**. Click it
on any page and a floating panel opens that watches `window`, reports which
variables change, and lets you **edit values back** to test what happens — a spy
window for page state instead of network traffic.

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

## Install (bookmarklet)

```bash
npm install
npm run build
```

Then copy the **entire** contents of `dist/bookmarklet.txt`:

1. Create a bookmark (any page, e.g. the bookmark manager).
2. Set its **name** to `Injection`.
3. Set its **URL** to the pasted content — it starts with `javascript:`.
4. Open any site and click the bookmark. The panel appears.

`dist/bookmarklet.txt` is a single line (~45 kB, ~33 kB of actual script). It is
**fully self-contained**: no network request, no install, works offline, and
nothing is left behind after you close it.

### Loader bookmarklet (optional)

`dist/loader-bookmarklet.txt` is a ~400-byte bookmarklet that fetches the latest
published build instead of carrying it inline. It needs a published release (see
[Releasing](#releasing)) and a network connection, so it is a convenience, not the
default.

### Running the marker straight from the repo

If you would rather not build locally, the library build can be fetched and run at
runtime. This is a **development** path: it depends on GitHub being reachable and
on `dist/` being published.

```js
// In a DevTools console, or wrap it in your own bookmarklet:
const src = await (
  await fetch('https://github.com/285190-tech/injection/releases/latest/download/injection.mjs')
).text();
const mod = await import(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
mod.inject();
```

### Other entry points

| Artifact | Use |
| --- | --- |
| `dist/bookmarklet.txt` | The bookmarklet. **This is the main deliverable.** |
| `dist/injection.min.js` | Runnable IIFE, smallest script-tag option. Mounts on load, sets `window.injection`. |
| `dist/injection.js` | Same, unminified, for reading and debugging. |
| `dist/injection.mjs` | Library ESM. Importing it never mounts anything. |
| `dist/injection.user.js` | Userscript with a metadata header (Tampermonkey/Violentmonkey). |

## Scripting it

The runnable builds publish `window.injection` on the host page:

```js
injection.inject();      // open the panel, or reveal it if already open
injection.destroy();     // remove it and clear the timer
injection.isMounted();   // boolean
injection.panel;         // the live VariableWatcherPanel
injection.version;       // e.g. "2.0.0"
```

Clicking the bookmarklet a second time is safe: it reveals the existing panel
rather than adding a second one, and never starts a second scan timer.

## What it does

- **Detects changes** to primitive values on `window` (numbers, strings, booleans),
  including variables that **appear** after the baseline and variables that are
  **deleted**.
- **Writes edits back** by re-resolving the path against the live tree on every
  write, so an object that was replaced by the page is not written into a ghost.
  Read-only, frozen, and rejected assignments report an error instead of a fake
  success.
- **Keeps a bounded history** (500 entries by default), renders newest-first, with
  a per-path change counter (`×3`).
- **Filters** by free text across path, current value, and previous value.
- **Exports** the current view to the clipboard as JSON.
- **Stays out of the page's way**: rendered in a shadow root, no `document`-level
  event handlers, no globals leaked beyond `window.injection`, and a single
  interval that is cleared on close.

## Keyboard

| Key | Action |
| --- | --- |
| `↑` / `↓` | Move the selection |
| `Enter` | Apply the edit in the focused field |
| `Esc` | Close the panel |

## Limits (by design)

- **Polling, not interception.** Changes are sampled every 400 ms. A value that
  changes and reverts inside one window is not reported.
- **Primitives only.** `Map`, `Set`, typed arrays, and prototype getters/setters
  are not diffed.
- **Depth.** Scans 4 levels by default (adjustable 2–7). Paths are dotted only.
- **Budget.** At most 20,000 values per scan; when capped, the status chip says
  `capped` so you know the list is partial.
- **Aliasing.** An object reachable from two paths yields one row; other paths are
  listed as `aliases` in the detail pane.
- **CSP.** Some sites (GitHub itself, for example) forbid inline script via
  Content-Security-Policy, which blocks `javascript:` bookmarklets. That is a site
  policy, not a bug here.

## Development

```bash
npm run build     # all artifacts into dist/
npm run demo      # playground at http://localhost:4173/demo/
npm test          # 60 tests: scanner logic, panel DOM, bookmarklet artifact
npm run check     # lint + format + tests
node scripts/smoke.mjs   # drives the real built artifacts
```

Source layout:

| File | Responsibility |
| --- | --- |
| `src/scanner.js` | Pure diffing/coercion logic. No DOM. Fully unit-tested. |
| `src/panel.js` | The overlay: DOM, styles, rendering, interaction. |
| `src/index.js` | Library API: singleton `inject()` / `destroy()`. No side effects. |
| `src/boot.js` | **Runnable entry**: mounts on load, publishes `window.injection`. |
| `build.js` | Bundles + bookmarklet encoding + userscript generation. |
| `test/bookmarklet.test.js` | Clicks the actual encoded artifact in jsdom. |
| `scripts/serve.mjs` | Zero-dependency static server for the demo. |
| `scripts/smoke.mjs` | Loads the real bundles and the bookmarklet end to end. |

The split between `index.js` and `boot.js` is deliberate: importing the library
must never open a panel, while a bookmarklet must always open one. Making that a
property of the *bundle* rather than a global flag is what stops "the bookmarklet
does nothing" from happening again — see the tests in `test/bookmarklet.test.js`.

`main.js` is the original single-file prototype, kept for reference. It is
superseded by `src/` and is **not** part of the build.

## Releasing

`dist/` is gitignored, so builds are published as release assets:

```bash
git tag v2.0.0
git push origin v2.0.0
```

`.github/workflows/release.yml` then lints, tests, builds, verifies that the
bookmarklet mounts, and attaches the artifacts to the release. The stable URL
`https://github.com/285190-tech/injection/releases/latest/download/injection.min.js`
is what the loader bookmarklet uses.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for the
SimpleSpy attribution and the non-commercial constraint that applies to the
*visual design*.
