# Focus Notch — changelog

Local product log for `~/Projects/focus-notch`. Newest first.

## 2026-10-14 — Instrument list + play compact (local, uncommitted)

Shipped in working tree on `main` (not yet committed/pushed). Runtime verified via `npm start`.

### Tasks list (S02 instrument)

- Restored task **list** as the work surface (sandwich opens list; `+` creates).
- Create stays on the list: **inline compose row** (title + S/M/L focus length). Enter/check saves; Esc/X cancels. No full-screen create takeover.
- Icon-only row tools (reorder / edit / delete) behind progressive disclosure.
- Soft-archive delete; play on a row arms that task + its size onto the timer.

### Timer / session

- **Finish early** for focus and break while expanded.
- **Play starts → auto-compact** to the running pill with smooth morph (`420ms` `--ease-drawer` on island + shoulders). Click pill to expand for pause / finish early.
- Post-complete: sandwich + reset stay usable (unlock when not busy).

### Persistence / install

- GitHub: `https://github.com/stangedcastro/focus-notch` · branch `main`.
- Last remote commit: `9fd3515` (presets + multi-create + play-to-arm).
- Local since then: UI/list/install deltas in `index.html`, `renderer.js`, `main.js`, `package.json`, `scripts/install-mac.js`.
- Packaged install path: `npm run install:mac` → `/Applications/Focus Notch.app`, ad-hoc codesign, LaunchAgent `com.focusnotch.app`, menubar tray. Gatekeeper may still need Open Anyway until Developer ID + notarize.

### Defaults still in force

| Preset | Focus | Break |
|--------|------:|------:|
| Short  | 15m   | 5m    |
| Medium | 30m   | 10m   |
| Long   | 60m   | 15m   |

Scroll on duration cycles presets. Stance: quiet direct instrument (`review/Locked_App.html`, S02).

## 2026-10-14 — Presets, multi-create, play-to-arm (`9fd3515`)

Committed and pushed to `origin/main`.

- Focus/break short · medium · long stops with editable preset minutes.
- Multi-task create with per-task size; play arms timer from selected task.
- Single `main` branch; prior launch branch folded in.

## 2026-10-11 — Direct instrument revision

SF Pro Light numerals, Rinter labels, drag-to-set minutes, X-only top pin, 10s focus-start wash + soft cue. See vault memory `project_pomodoro_notch.md` and `review/_specs/round3.md`.

## 2026-10-09 — Round 3 implementation baseline

Twelve shared timer states + Stack destinations in standalone Electron checkout. Evidence: `review/Locked_App.html`, `review/visual/`, `review/_specs/round3.md`.
