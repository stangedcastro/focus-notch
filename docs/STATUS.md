# Focus Notch — status

Updated: **2026-10-15**.

## Where it lives

| Item | Value |
|------|--------|
| Checkout | `~/Projects/focus-notch` |
| Remote | `https://github.com/stangedcastro/focus-notch.git` |
| Branch | `main` |
| Last pushed | `9fd3515` |
| Local ahead | dirty working tree (list/create/compact/install) — not committed |

## Product stance

Quiet direct instrument. Timer is the work surface. Optional task. One obvious next action. Immediate feedback. Visual lock: R2-01 skeleton + Raycast palette; gallery `review/Locked_App.html`.

## Current behavior (local build)

1. Expand notch → set minutes (drag/scroll presets) or open sandwich list.
2. `+` / empty-add → **inline** name + S/M/L row on the list.
3. Play on timer → session runs and notch **compacts** to pill (smooth).
4. Pill click → expand for pause / finish early / list.
5. Completion → next play starts next mode; sandwich/reset remain available.

## Install (macOS)

```bash
cd ~/Projects/focus-notch
npm run install:mac
```

Ad-hoc signed app in `/Applications`, LaunchAgent at login, tray launcher. Unsigned → Gatekeeper may quarantine; Open Anyway or re-run install after signing.

Dev loop: `pkill` stale Electron → `npm start`. Single-instance lock is on.

## Open / later

- Commit + push Oct 14 UI/install deltas.
- Developer ID + notarize (replace ad-hoc / Gatekeeper friction).
- Optional: remove dead `viewCreate` markup once regressions green.
- Full `npm test` / `test:ui` pass after list+compact changes (not re-run this morning).

## Docs map

| Path | Role |
|------|------|
| `docs/CHANGELOG.md` | Dated advancements |
| `docs/STATUS.md` | This snapshot |
| `review/_specs/round3.md` | Locked design contract |
| `review/Locked_App.html` | Visual / flow gallery |
| Everyday `memory/project_pomodoro_notch.md` | Vault durable memory |
