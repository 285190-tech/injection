# NOTICE

## Origin of the look and feel

The User Interface of this project — a compact dark spy window with a title bar, a
log list of entries on the left, and a detail/actions pane on the right — is
**inspired by** [SimpleSpy V3](https://github.com/78n/SimpleSpy) by
[78n](https://github.com/78n).

- **No SimpleSpy source code, assets, or images are included in this repository.**
  The panel is written from scratch in plain DOM and CSS.
- SimpleSpy is licensed **CC BY-NC 4.0** (Creative Commons
  Attribution-NonCommercial 4.0 International). This project is **GPL-3.0-or-later**.
  These licences are not interchangeable, so no code was copied.

### What was borrowed

Only the *visual arrangement* — the general shape of the panel, its proportions,
and the light-on-dark palette (grays around `#252427`, an accent blue, and
per-type colour coding):

| SimpleSpy (Roblox, Lua) | This project (web, JS/CSS) |
| --- | --- |
| `SimpleSpySource.lua:232-239` title bar + min/max/close | `.titlebar` / `.winbtn` in `src/panel.js` |
| `SimpleSpySource.lua:225-227` left log list | `.nav` + `.log` |
| `SimpleSpySource.lua:228-230` right detail + code box | `.detail` + `.actions` |
| `SimpleSpySource.lua:246-247` selected/deselected colours | `--accent`, `.entry.selected` |
| `SimpleSpySource.lua:224` window position/size | `.panel` defaults, drag + resize |

### Attribution requirement

If you redistribute or publicly use a modified version whose interface is derived
from SimpleSpy, CC BY-NC 4.0 requires that you:

1. give appropriate credit to 78n for SimpleSpy and link to the licence,
2. indicate that changes were made,
3. do not suggest that 78n endorses this project, and
4. **not use the material for commercial purposes.**

This repository satisfies (1) and (2) via this file and `README.md`; it makes no
endorsement claim. If you need commercial use of the visual design, you must
obtain separate permission from the SimpleSpy author, or replace the stylesheet
in `src/panel.js`.

## Unrelated to

This project is not affiliated with, endorsed by, or derived from Roblox
Corporation, Synapse, or any exploit platform. SimpleSpy is a Roblox remote-event
spy; this project watches browser `window` variables. The two share a visual
metaphor and nothing else.
