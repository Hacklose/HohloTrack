# Support Desk Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the 1336-line `Panel.tsx` into the MONO layer architecture and restructure the device page into the approved Support Desk layout, keeping every existing function working exactly as before.

**Architecture:** Extract pure types/utils/config/router first (behavior-preserving), then presentational components, then three hooks (`useAppSettings`, `useDiagnostics`, `useDeviceSession`), then the layout shell and route pages, leaving `Panel.tsx` as a thin orchestrator. Phase B then re-layouts the device page to match the approved mockup, reusing the extracted components so data wiring stays identical.

**Tech Stack:** React 18.3.1, TypeScript 5.7.3 (strict), Vite 6.4.6, Tailwind 3.4.17, lucide-react 0.468.0. Test harness: `node --test` on CommonJS-compiled pure modules only.

**Spec:** `docs/mockups/support-desk.html` (the approved visual mockup) + the original brief (architecture layers, MONO tokens, keep all functions).

## Global Constraints

- Logic modules are immutable and must not change: `api.ts`, `channel.ts`, `control.ts`, `webrtc.ts`, `frames.ts`, `record.ts`, `telemetry.ts`, `signal.ts`, `token.ts`.
- Keep all 8 modes (`screen/camera/mic/control/files/sms/contacts/history`) and all 13 data tiles (text, notifications, clipboard, location, live screen, files, sms, contacts+calls, recordings, browser, control, telemetry, journal).
- No invented APIs, data, or capabilities — every wired value must already exist in `api.ts` / `frames.ts` / channel message types.
- Do not claim a function works unless verified. UI verification = `npx tsc --noEmit`, `npm run build`, `npm test`, and the manual smoke checklist below.
- MONO tokens already live in `style.css` (`--bg`, `--sidebar`, `--raised`, `--border`, `--fg`, `--muted`, `--success`, `--danger`, `--radius`); Phase B only extends them, never renames.

## Verification story (why no per-task React "failing test")

There is no React component test harness in this repo, and adding one (`vitest` + `@testing-library/react`) is out of scope and would touch `package.json`/deps for no user-facing benefit. So:

- **Pure modules** (`utils.ts`, `router.ts`) get real TDD: write `node --test` cases, watch them fail, implement, watch them pass.
- **React extraction/redesign tasks** are verified by three gates, each with exact expected output:
  1. `cd web && npx tsc --noEmit` → exit 0, no output.
  2. `cd web && npm run build` → `vite build` completes with no errors.
  3. `cd web && npm test` → all existing suites still pass (proves the immutable logic modules are untouched).
  4. Manual smoke checklist (below) — the only way to confirm visual/behavioral parity, since live Android streams cannot be exercised without a device.

**Manual smoke checklist** (final gate, run once at the end of Phase A and again after Phase B): `npm run dev`, open the app, and confirm: pairing page renders → dashboard shows 4 metrics + device table + recent events → a device opens to the live panel → modebar renders all 8 mode buttons → live-row renders screen/camera/mic tiles with "ожидает сеанс" → all 13 tiles render their empty/placeholder state → theme + density toggles persist → Ctrl+K opens the command modal → sidebar collapse works → all 5 nav pages render. Note honestly in the completion report which paths are type/build/regression-verified only (live WebRTC streams, real device frames) versus verified by smoke.

---

## File Structure

```
web/src/
  # unchanged (immutable logic):
  api.ts, channel.ts, control.ts, frames.ts, record.ts, signal.ts, telemetry.ts, token.ts, webrtc.ts
  # unchanged UI primitives:
  components/ui/button.tsx, components/ui/card.tsx

  # NEW pure modules:
  types.ts          # TextEntry, NotifyEntry, ClipEntry, LocEntry, SmsEntry, Recording, PendingFile, ActiveSession, PanelProps
  utils.ts          # kindLabel, formatBytes, isObject, activeSessionOf, activeSessionsByMode  (pure, testable)
  config.ts         # NAV, MODES  (imports lucide-react — NOT node-testable, app-only)
  router.ts         # parseRoute  (pure, testable)

  # NEW hooks:
  hooks/useAppSettings.ts   # theme, density, hash routing, collapsed, menu, modal, commandQuery, confirmReconnect
  hooks/useDiagnostics.ts   # 5s poll, failed/unauthorized handling, onSessionEnded callback
  hooks/useDeviceSession.ts # channel lifecycle, receivers, all log state + capture/file/session actions

  # NEW components:
  components/Brand.tsx, Heading.tsx, Metric.tsx, Journal.tsx, DeviceTable.tsx
  components/media/MediaTile.tsx, LiveVideo.tsx, LiveAudio.tsx, ControlOverlay.tsx, ModeReceiver.tsx
  components/tiles/  # 13 presentational tiles (one file each)

  # NEW layout + pages:
  layouts/Shell.tsx
  pages/DashboardPage.tsx, DevicesPage.tsx, DevicePage.tsx, ActivityPage.tsx, SettingsPage.tsx, ConnectPage.tsx

  # Rewritten:
  Panel.tsx          # thin orchestrator: 3 hooks + Shell + page switch
```

Layer mapping to the brief: **Layouts** → `layouts/`, **Pages** → `pages/`, **Features** → `components/tiles/` + `hooks/useDeviceSession.ts`, **Components** → `components/`, **Hooks** → `hooks/`, **API client** → `api.ts` (existing), **Types** → `types.ts`, **Utilities** → `utils.ts`/`router.ts`, **Design tokens** → `style.css` (existing, extended in Phase B).

---

## Phase A — Behavior-preserving architecture split

### Task 1: Extract pure types, utils, config, router

**Files:**
- Create: `web/src/types.ts`, `web/src/utils.ts`, `web/src/config.ts`, `web/src/router.ts`
- Test: `web/tests/utils.test.cjs`, `web/tests/router.test.cjs`
- Modify: `web/src/Panel.tsx` (replace local defs with imports), `web/package.json` (add `src/utils.ts src/router.ts` to the `test` compile list)

**Interfaces:**
- Consumes: the existing top-of-file definitions in `Panel.tsx`.
- Produces:
  - `types.ts`: `export type TextEntry`, `NotifyEntry`, `ClipEntry`, `LocEntry`, `SmsEntry`, `Recording`, `PendingFile`, `ActiveSession`, `PanelProps`.
  - `utils.ts`: `export function kindLabel(kind: string): string`, `export function formatBytes(n: number): string`, `export function isObject(v: unknown): v is Record<string, unknown>`, `export function activeSessionOf(device: DeviceDiagnostic): ActiveSession | null`, `export function activeSessionsByMode(devices: DeviceDiagnostic[]): Map<string, ActiveSession>`.
  - `config.ts`: `export const NAV = [...] as const`, `export const MODES = [...] as const` (verbatim arrays).
  - `router.ts`: `export function parseRoute(hash: string): { page: string; id?: string }`.

- [ ] **Step 1: Write failing tests** in `tests/utils.test.cjs` and `tests/router.test.cjs`

`utils.test.cjs` asserts: `kindLabel('bookmark')==='Закладка'`, `kindLabel('search')==='Поиск'`, `kindLabel('x')==='История'`; `formatBytes(0)==='—'`, `formatBytes(1536)==='1.5 КБ'`, `formatBytes(1048576)==='1.0 МБ'`; `activeSessionsByMode([]).size===0`; given two devices where the first has an `active_session` of `{state:'active',id:'a',mode:'screen'}` and the second has `{state:'active',id:'b',mode:'screen'}`, the map has size 1 and `get('screen').id==='a'` (first device wins). `router.test.cjs` asserts `parseRoute('')==={page:'dashboard'}`, `parseRoute('#/devices/x1')==={page:'devices',id:'x1'}`, `parseRoute('#devices')==={page:'devices'}`.

- [ ] **Step 2: Run tests to verify they fail** (modules don't exist yet)

Run: `cd web && node --test tests/utils.test.cjs tests/router.test.cjs`
Expected: FAIL with "Cannot find module".

- [ ] **Step 3: Create the four modules**, moving the definitions verbatim from `Panel.tsx` (no logic change).

- [ ] **Step 4: Point `Panel.tsx` at the imports** — delete the moved local definitions and add `import type { ... } from './types'` and `import { kindLabel, formatBytes, isObject, activeSessionOf, activeSessionsByMode } from './utils'`, `import { NAV } from './config'`, `import { MODES } from './config'`, `import { parseRoute } from './router'`. (`isObject` is still used by `Panel`'s channel-frame switch.)

- [ ] **Step 5: Add `src/utils.ts src/router.ts` to the `test` script's `tsc` source list** in `web/package.json`.

- [ ] **Step 6: Verify**

Run: `cd web && npm test && npx tsc --noEmit`
Expected: new tests PASS, existing suites PASS, tsc exits 0.

- [ ] **Step 7: Commit**

```bash
git add web/src/types.ts web/src/utils.ts web/src/config.ts web/src/router.ts web/src/Panel.tsx web/tests/utils.test.cjs web/tests/router.test.cjs web/package.json
git commit -m "refactor(web): extract pure types, utils, config, router from Panel"
```

### Task 2: Extract presentational leaf components

**Files:**
- Create: `web/src/components/Brand.tsx`, `Heading.tsx`, `Metric.tsx`, `Journal.tsx`, `DeviceTable.tsx`
- Modify: `web/src/Panel.tsx` (import + remove local defs)

**Interfaces:**
- Produces (props identical to current local signatures):
  - `Brand`: no props.
  - `Heading`: `{ title: string; description: string; action?: ReactNode }`.
  - `Metric`: `{ label: string; value: string; detail: string }`.
  - `Journal`: `{ events: unknown[]; limit?: number }`.
  - `DeviceTable`: `{ devices: DeviceDiagnostic[] }` (keeps its own local `query`/`filter` state).

- [ ] **Step 1: Create the five components**, moving JSX and their own state (`DeviceTable`'s `query`/`filter`) verbatim.

- [ ] **Step 2: Rewire `Panel.tsx`** — import and use them, remove the local `Brand`, `Heading`, `Metric`, `Journal`, `DeviceTable` definitions.

- [ ] **Step 3: Verify**

Run: `cd web && npx tsc --noEmit && npm run build && npm test`
Expected: all exit 0.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/Brand.tsx web/src/components/Heading.tsx web/src/components/Metric.tsx web/src/components/Journal.tsx web/src/components/DeviceTable.tsx web/src/Panel.tsx
git commit -m "refactor(web): extract presentational components from Panel"
```

### Task 3: Extract media components and ModeReceiver

**Files:**
- Create: `web/src/components/media/MediaTile.tsx`, `LiveVideo.tsx`, `LiveAudio.tsx`, `ControlOverlay.tsx`, `ModeReceiver.tsx`
- Modify: `web/src/Panel.tsx`

**Interfaces:**
- Produces (verbatim signatures):
  - `MediaTile`: `{ title: string; active: boolean; children?: ReactNode }`.
  - `LiveVideo`: `{ stream: MediaStream | null }`.
  - `LiveAudio`: `{ stream: MediaStream | null }`.
  - `ControlOverlay`: `{ screenW: number; screenH: number; onPoint: (x:number,y:number)=>void; onScroll: (dir:string,x:number,y:number)=>void }`.
  - `ModeReceiver`: `{ mode, sessionId, baseUrl, token, register, unregister, onText, onClosed, render }` with types exactly as the current local component.
  - `export type ModeStatus = 'connecting' | 'failed' | null` lives with `ModeReceiver.tsx`.

- [ ] **Step 1: Create the five media files**, moving the JSX/effects verbatim (do not reorder `useEffect` deps; keep `key="screen"` etc. at call sites).

- [ ] **Step 2: Rewire `Panel.tsx`** — import and use, remove local defs.

- [ ] **Step 3: Verify** `npx tsc --noEmit && npm run build && npm test` → exit 0.

- [ ] **Step 4: Commit** the five files + `Panel.tsx`.

### Task 4: Extract `useAppSettings` hook

**Files:**
- Create: `web/src/hooks/useAppSettings.ts`
- Modify: `web/src/Panel.tsx`

**Interfaces:**
- Produces: `export function useAppSettings(): AppSettings` where `AppSettings` returns `{ hash, route, collapsed, setCollapsed, menu, setMenu, theme, setTheme, changeTheme, density, setDensity, changeDensity, modal, setModal, commandQuery, setCommandQuery, confirmReconnect, setConfirmReconnect }`. Owns the three effects for `theme`/`density` persistence, `hashchange`, and the Ctrl+K keydown listener, plus `parseRoute(hash)`.

- [ ] **Step 1: Create `useAppSettings.ts`**, moving the `hash/collapsed/menu/theme/density/modal/commandQuery/confirmReconnect` state, their setters, and the three UI effects verbatim. `changeTheme`/`changeDensity` move in as-is.

- [ ] **Step 2: Rewire `Panel.tsx`** to call `const settings = useAppSettings();` and use `settings.*` where those values were read.

- [ ] **Step 3: Verify** `npx tsc --noEmit && npm run build && npm test` → exit 0.

- [ ] **Step 4: Commit**.

### Task 5: Extract `useDiagnostics` hook

**Files:**
- Create: `web/src/hooks/useDiagnostics.ts`
- Modify: `web/src/Panel.tsx`

**Interfaces:**
- Consumes: `diagnostics(baseUrl, token)` from `api.ts`; `activeSessionsByMode` from `utils.ts`.
- Produces: `export function useDiagnostics(baseUrl: string, token: string, onLogout: () => void, onSessionEnded: () => void): { data: Diagnostics | null; failed: boolean }`.
  - Internally owns the poll loop, `prevHasActiveSessionRef`, `inflight`, and `timer`. When a poll finds `nextHasActive === false` while the previous was true, it calls `onSessionEnded()` (this replaces the inline `setTextLog([]); setTextEvents([]); setClosedReason(null)`).

- [ ] **Step 1: Create `useDiagnostics.ts`** with the poll effect verbatim, except the three reset setters become a single `onSessionEnded()` call.

- [ ] **Step 2: Rewire `Panel.tsx`** — replace the inline poll effect with `useDiagnostics(baseUrl, token, onLogout, resetDeviceLogs)`. Define `resetDeviceLogs` to clear the three device-log setters (they still live in `Panel` until Task 6 moves them into `useDeviceSession`).

- [ ] **Step 3: Verify** `npx tsc --noEmit && npm run build && npm test` → exit 0.

- [ ] **Step 4: Commit**.

### Task 6: Extract `useDeviceSession` hook (the device feature)

**Files:**
- Create: `web/src/hooks/useDeviceSession.ts`
- Modify: `web/src/Panel.tsx`

**Interfaces:**
- Consumes: `Channel`, `Receiver`, all `frames.ts` parsers, `recordWavDataUrl`, `assembleScreenshot`/`autoFrameJson`/`clickJson`/`fileGetJson`/`globalJson`/`screenshotJson`/`scrollJson`/`sessionJoinJson`/`typeJson`/`mapVideoTap`/`scrollDir`, `pushCapped`, `downloadFile`/`createSession`/`endSession`/`channelUrl`/`signalUrl`, `formatBytes`, `isObject`.
- Produces: `export function useDeviceSession(baseUrl: string, token: string, sessionsById: Map<string, ActiveSession>): DeviceSession` where `DeviceSession` returns exactly the state + actions the device page consumes:
  - state: `textLog`, `textEvents`, `closedReason`, `notifyLog`, `shot`, `liveFrame`, `autoCapturing`, `channelClosed`, `typeValue`/`setTypeValue`, `clipLog`, `locLog`, `files`, `imagePreview`, `imagePreviewName`, `smsLog`, `contacts`, `calls`, `history`, `recordings`.
  - actions: `register`, `unregister`, `onText`, `onClosed`, `sendFrame`, `requestScreenshot`, `toggleAutoCapture`, `requestFile`, `closeImagePreview`, `startMode`, `handleEnd`, `setShot`, `resetLogs`.
  - `resetLogs` clears `textLog`/`textEvents`/`closedReason` (the `onSessionEnded` hook from Task 5 now points at this).

- [ ] **Step 1: Create `useDeviceSession.ts`** — move the channel effect, `onChannelFrame`, `sendFrame`, `requestScreenshot`, `toggleAutoCapture`, `requestFile`, `closeImagePreview`, `startMode`, `handleEnd`, all log state + seq/`chunks`/`total`/`pending`/`receivers`/`channel` refs verbatim. `handleEnd` keeps using the `sessionsById` passed in.

- [ ] **Step 2: Rewire `Panel.tsx`** — call `useDeviceSession(...)`, delete the moved state/refs/effects/handlers, and point `resetDeviceLogs` (Task 5) at `session.resetLogs`.

- [ ] **Step 3: Verify** `npx tsc --noEmit && npm run build && npm test` → exit 0 (this is the highest-risk task: confirm the channel effect deps and the `onChannelFrame` callback identity are unchanged).

- [ ] **Step 4: Commit**.

### Task 7: Extract `layouts/Shell.tsx`, `pages/*`, and thin `Panel.tsx`

**Files:**
- Create: `web/src/layouts/Shell.tsx`, `web/src/pages/DashboardPage.tsx`, `DevicesPage.tsx`, `DevicePage.tsx`, `ActivityPage.tsx`, `SettingsPage.tsx`, `ConnectPage.tsx`
- Modify: `web/src/Panel.tsx` (rewrite as orchestrator)

**Interfaces:**
- `Shell`: receives `{ settings, content, overlays }` (or an equivalent narrow prop set) and renders the `.shell` aside/topbar/main frame plus the modal + screenshot/image overlays. Keeps the `density`/`collapsed`/`menu` class assembly.
- Each page is a pure component taking data + handlers as props (e.g. `DevicePage` takes `{ selected, selectedView, devices, sessions, session: DeviceSession }` and renders `modebar` + `live-row` + `tiles` exactly as today).
- `Panel.tsx` becomes: call the 3 hooks → compute `devices/events/selected/sessionsById/activeSessions` → render `<Shell>{switch(route.page) ...}</Shell>`.

- [ ] **Step 1: Create `Shell.tsx`** moving the outer `.shell` JSX, topbar, sidebar, modal, and the two overlay dialogs verbatim.

- [ ] **Step 2: Create the six pages**, moving each `content` branch verbatim (dashboard/devices/device/activity/settings/connect). The device branch keeps the current `modebar` + `live-row` + 13-tile JSX exactly as-is for now (Phase B re-layouts it).

- [ ] **Step 3: Rewrite `Panel.tsx`** as the orchestrator described above; keep `PanelProps` exported from `types.ts`.

- [ ] **Step 4: Verify** `npx tsc --noEmit && npm run build && npm test` → exit 0.

- [ ] **Step 5: Run the full manual smoke checklist** (in the header) and note results.

- [ ] **Step 6: Commit**.

Phase A done: architecture split complete, behavior unchanged. Run smoke checklist and `npm test` once more, then report before Phase B.

---

## Phase B — Support Desk re-layout (match the mockup)

Phase B changes presentation only; every data source and handler stays wired as in Phase A. Each task ends with `tsc` + `build` + `npm test` + a smoke check of the affected section.

### Task 8: Extend design tokens to the mockup palette

**Files:**
- Modify: `web/src/style.css`

**Interfaces:** add/align the missing MONO tokens used by the mockup (`--warning: #eab308`, `--success: #22c55e`, and the light-theme block) while keeping existing names stable so no component breaks. `--success`/`--danger` already exist; only add what the mockup needs and is absent.

- [ ] **Step 1:** Add the missing tokens to `:root` and the `[data-theme="light"]` block.

- [ ] **Step 2: Verify** `npm run build` → exit 0; smoke-check a page in both themes.

- [ ] **Step 3: Commit**.

### Task 9: Replace the 13-tile grid with section components

**Files:**
- Create: `web/src/components/tiles/*.tsx` (13 files: `TextInputTile`, `NotificationsTile`, `ClipboardTile`, `LocationTile`, `LiveScreenTile`, `FilesTile`, `SmsTile`, `ContactsTile`, `RecordingsTile`, `BrowserTile`, `ControlTile`, `TelemetryTile`, `JournalTile`)
- Modify: `web/src/pages/DevicePage.tsx`

**Interfaces:** each tile is a presentational component taking only the data + handlers it already uses (e.g. `FilesTile({ files, onView, onDownload })`, `ControlTile({ typeValue, setTypeValue, onGlobal })`). `DevicePage` keeps the same layout container and passes props through.

- [ ] **Step 1:** Extract each tile verbatim into its own file with a narrow prop interface.

- [ ] **Step 2:** Rewire `DevicePage` to render the 13 tiles from the new components.

- [ ] **Step 3: Verify** `tsc --noEmit && npm run build && npm test` → exit 0; smoke-check the device page renders all 13 tiles.

- [ ] **Step 4: Commit**.

### Task 10: Re-layout the device page to the Support Desk structure

**Files:**
- Modify: `web/src/pages/DevicePage.tsx`, `web/src/style.css`

**Interfaces:** restructure the device page from the flat `modebar + live-row + tiles` grid into the mockup's grouped sections (screen/camera/mic live group; then grouped data sections for control, files, sms, contacts, calls, browser, clipboard, location, notifications, diagnostics/history) with the 9 states (default/loading/empty/offline/awaiting_consent/active/permission_denied/error/completed) applied per section where they map to real conditions (active = has session; empty = no data; offline = device offline; permission_denied/awaiting_consent = session `state` values already present in `active_session`). No new data; states are derived from existing `active_session.state`, `online`, and log emptiness.

- [ ] **Step 1:** Map each existing value to a section + state (document the mapping in the task; do not invent fields).

- [ ] **Step 2:** Restructure `DevicePage` JSX and add the section/state CSS to `style.css`.

- [ ] **Step 3: Verify** `tsc --noEmit && npm run build && npm test` → exit 0; smoke-check each section renders with the correct empty/placeholder/active state.

- [ ] **Step 4: Commit**.

### Task 11: Final verification and smoke checklist

- [ ] **Step 1:** Run `cd web && npm test && npm run build` → all green.

- [ ] **Step 2:** Run the full manual smoke checklist and record, per section, which state is verified live vs. which requires a real device (live WebRTC streams, real device frames).

- [ ] **Step 3:** Report results honestly (per the "don't claim it works if unverified" rule), then commit any final CSS fixes.

---

## Review Focus

The inputs most likely to bite a real user that no single task's tests exercise, and where each is pinned:

1. **Active-session edge after the split** — a session ending must still clear the text/event logs exactly once (the `prevHasActiveSessionRef` transition). Pinned by Task 5's `onSessionEnded` wiring and the Task 6 `resetLogs`; verify in smoke by ending a session and confirming logs clear.
2. **Channel callback identity** — `onChannelFrame` must not be recreated per render (it would reconnect the WebSocket). Pinned by Task 6 keeping `useCallback` deps `[baseUrl, token]` verbatim; verify no reconnect churn in the browser Network tab.
3. **`ModeReceiver` effect deps** — must stay `[mode, sessionId, baseUrl, token, register, unregister, onText, onClosed]` or live streams tear down/reconnect. Pinned by Task 3 moving it verbatim.
4. **Device-page keys** — `key="screen"/"camera"/"mic"` on `ModeReceiver` and tile keys must be preserved or React remounts receivers and drops streams. Pinned by Tasks 3/7/9.
5. **File preview URL leak** — `closeImagePreview` must still revoke `imagePreview` object URLs on close/unmount. Pinned by Task 6 moving it verbatim; smoke-check a file preview closes without a leak warning.
