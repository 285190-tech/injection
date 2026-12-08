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

The built bookmarklet is committed, so **no build step is needed**. Copy the
entire contents of [`dist/bookmarklet.txt`](dist/bookmarklet.txt) — the raw file
is also linkable directly:

```
https://raw.githubusercontent.com/285190-tech/injection/main/dist/bookmarklet.txt
```

Then:

1. Create a bookmark (any page, e.g. the bookmark manager).
2. Set its **name** to `Injection`.
3. Set its **URL** to the pasted content — it starts with `javascript:`.
4. Open any site and click the bookmark. The panel appears.

`dist/bookmarklet.txt` is a single line (~45 kB, ~33 kB of actual script). It is
**fully self-contained**: no network request, no install, works offline, and
nothing is left behind after you close it.

To rebuild it after changing `src/`:

```bash
npm install
npm run build
npm run verify:dist   # confirms the committed artifact matches a fresh build
```

### One-line loader bookmarklet

If you would rather not paste 45 kB, use this instead. It is the whole thing —
create a bookmark named `Injection` and set its URL to exactly this line:

```js
javascript:(async()=>{try{const t=await(await fetch("https://raw.githubusercontent.com/285190-tech/injection/main/dist/bookmarklet.txt")).text();new Function(decodeURIComponent(t.trim().replace(/^javascript:/,"")))()}catch(e){console.error("[injection] loader failed:",e)}})()
```

That is ~280 bytes. Clicking it fetches
[`dist/bookmarklet.txt`](dist/bookmarklet.txt), drops the `javascript:` scheme,
decodes it, and runs it — so you always get whatever is currently on `main`, with
no build step and no version to maintain. The same string is committed as
[`dist/loader-remote.txt`](dist/loader-remote.txt).

Trade-offs versus the inline bookmarklet:

| | Inline (`dist/bookmarklet.txt`) | Loader (above) |
| --- | --- | --- |
| Works offline | ✅ | ❌ needs GitHub |
| Trusts remote code | ❌ fixed snapshot | ⚠️ runs `main` on every click |
| Size to paste | ~45 kB | ~280 bytes |
| Stays current | only when you re-paste | ✅ |

**Security note:** the loader executes whatever is at that URL, so it inherits the
repository's trust. Pin it to a tag (`.../v2.0.0/dist/bookmarklet.txt`) if you want a
fixed version instead of `main`.

### Loader bookmarklet (optional)

`dist/loader-bookmarklet.txt` is a ~340-byte bookmarklet that fetches the latest
released build instead of carrying it inline. It needs a published release and a
network connection, so it is a convenience, not the default.

### Running it straight from the repo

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
| `dist/bookmarklet.txt` | The bookmarklet. **This is the main deliverable.** Committed. |
| `dist/injection.min.js` | Runnable IIFE, smallest script-tag option. Mounts on load, sets `window.injection`. |
| `dist/injection.js` | Same, unminified, for reading and debugging (or pasting into DevTools). |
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
  `capped` so you know the list is partial. Unvisited paths are retained until a
  complete scan can confirm a deletion.
- **Path syntax.** Paths use dotted identifiers. Own keys containing dots,
  brackets, or empty strings are skipped because they cannot be safely resolved
  by the editor.
- **Aliasing.** An object reachable from two paths yields one row; aliases are
  recalculated from the current tree and listed in the detail pane.
- **CSP.** Some sites (GitHub itself, for example) forbid inline script via
  Content-Security-Policy, which blocks `javascript:` bookmarklets. That is a site
  policy, not a bug here.

## Development

```bash
npm run build        # all artifacts into dist/
npm run verify:dist  # fail if the committed dist/ is stale or malformed
npm run demo         # playground at http://localhost:4173/demo/
npm test             # scanner logic, panel DOM, and bookmarklet artifact tests
npm run check        # lint + format + tests + verify:dist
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
| `scripts/serve.mjs` | Zero-dependency static server for the demo; serves only `/demo/` and `/dist/` assets. |
| `scripts/smoke.mjs` | Loads the real bundles and the bookmarklet end to end. |
| `scripts/verify-dist.mjs` | Byte-compares committed `dist/` against a fresh build. |

The split between `index.js` and `boot.js` is deliberate: importing the library
must never open a panel, while a bookmarklet must always open one. Making that a
property of the *bundle* rather than a global flag is what stops "the bookmarklet
does nothing" from happening again — see the tests in `test/bookmarklet.test.js`.

`main.js` is the original single-file prototype, kept for reference. It is
superseded by `src/` and is **not** part of the build.

## Releasing

`dist/` is committed, and it is also attached to tagged releases for the loader
bookmarklet and anyone who prefers a versioned download:

```bash
git tag v2.0.0
git push origin v2.0.0
```

`.github/workflows/release.yml` then lints, tests, builds, verifies the committed
`dist/` is not stale, checks that the bookmarklet mounts, and attaches the
artifacts. The stable URL
`https://github.com/285190-tech/injection/releases/latest/download/injection.min.js`
is what the loader bookmarklet uses.

### Why `dist/` is committed

The bookmarklet *is* the deliverable — a repo you have to build before you can use
it is a repo that gets abandoned. CI (`npm run verify:dist`) rebuilds into a
scratch directory and fails if the committed artifact differs by a single byte, so
the checked-in build cannot drift from `src/`.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for the
SimpleSpy attribution and the non-commercial constraint that applies to the
*visual design*.
