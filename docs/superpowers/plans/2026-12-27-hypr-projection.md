# HyprProject Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a dark-studio, scroll-choreographed Electron + React + TypeScript desktop app for managing Hyprland 0.57.2 displays, projection modes, saved profiles, and 15-second rollback-safe Lua persistence.

**Architecture:** The Electron main process owns all Hyprland IPC (`hyprctl monitors all -j`, `hyprctl eval`, `.socket2.sock` hotplug while open), atomic Lua persistence (`~/.config/hypr/monitors.lua`), profile storage (`~/.config/hypr-project/profiles.json`), wallpaper detection (`swww query` + fallback), and the 15-second rollback timer behind a strict `contextBridge` preload API (`window.hyprProject`). The React + TypeScript + Tailwind CSS v4 + `motion/react` renderer drives a continuous scroll-linked cinema stage (`useScroll` + `useSpring` + `useTransform`) over a pure draft state machine with a mock backend fallback outside Hyprland.

**Tech Stack:** Electron, `electron-vite`, Vite, React 19, TypeScript 5, Tailwind CSS v4 (`@tailwindcss/vite`), Motion (`motion/react`), Vitest, React Testing Library, jsdom.

**Spec:** `docs/superpowers/specs/2026-12-27-hypr-projection-design.md`

## Global Constraints

- Target OS & compositor: Ubuntu 24.04.5 LTS, Wayland, Hyprland 0.57.2 (`~/.config/hypr/hyprland.lua`, `HL.MonitorSpec`).
- Electron Wayland flags: `--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`.
- Electron window: `1120×740`, background `#101115`, `contextIsolation: true`, `nodeIntegration: false`, no direct `file://` or `child_process` in renderer.
- Visual system: Studio Graphite Sombre (`#101115` → `#1B1D23` → `#2D3038`, active `#ECEEF2` on `#111216`, metallic bezel rim `rgba(255,255,255,0.16)` / `0.58`). Strictly NO blinking/pulsing/colored dots, NO top-left boxed logo, NO neon accents, NO native `<select>`, NO animated frequency cadence bar.
- Interaction model: Draft-first preview + explicit `Appliquer` with 15-second rollback safety (`Enter` = Conserver, `Esc` = Rétablir); `+` saves current draft; scroll `0 → 1` glides both displays to top pinned stage while rising settings deck underneath.
- Mirror semantics: External outputs mirror `eDP-1` by default (changeable via source selector; if no `eDP-*`, first active display is source). With 2+ external displays, `Externe seul` keeps the selected external active and disables others.
- No background daemon when closed; `.socket2.sock` active only while the window is open.
- Never silently patch `~/.config/hypr/hyprland.lua`; prompt on first `Conserver`, create timestamped backup (`hyprland.lua.backup.<timestamp>`) before idempotent append of `pcall(dofile, HOME .. "/.config/hypr/monitors.lua")`.
- Omit `vrr`, `bitdepth`, and HDR from v1 controls and `monitors.lua`.
- Language: UI copy and notices in French; code identifiers and commit messages in English.

## Review Focus

1. **Duplicate or malformed `availableModes` strings** (real `HDMI-A-1` output contains duplicate `1920x1080@60.00Hz` and `1280x720@60.00Hz` entries): `parseAvailableModes` must deduplicate within `0.05` Hz, ignore malformed lines, and sort resolutions by pixel count desc and refresh rates desc — pinned by Task 2.
2. **Disabling the sole active monitor** (clicking power off on the last enabled display, or selecting `Externe seul` when only `eDP-1` is connected): must keep at least 1 display active and surface a clear French guard message — pinned by Task 2 & Task 8.
3. **Mirror + disable conflict or dangling `mirrorOf`** (the `nwg-displays` bug): disabling or disconnecting a mirror source must clear `mirrorOf` on followers, and a disabled output must never emit `mirror` in Lua — pinned by Task 2 & Task 3.
4. **Lua special characters in monitor descriptions** (quotes, backslashes, newlines in EDID `description`): `formatMonitorRuleLua` must escape strings safely so `monitors.lua` and `hyprctl eval` never produce a Lua syntax error — pinned by Task 3.
5. **Applying a profile when a saved monitor is unplugged or swapped on the same port** (clicking *Bureau UWQHD* at university with a projector on `HDMI-A-1`): `resolveProfileForMonitors` must match by `description` + `serial` before falling back, preserve ≥1 active display, and return a French notice instead of applying Iiyama's `3440×1440` rule to a projector — pinned by Task 4.

---

### Task 1: Project Scaffolding, Shared Display Types & Git Initialization

**Files:**
- Create: `.gitignore`
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `electron.vite.config.ts`
- Create: `vitest.config.ts`
- Create: `index.html`
- Create: `src/types/display.ts`
- Create: `src/lib/mockData.ts`
- Test: `tests/types.test.ts`

**Interfaces:**
- Produces (`src/types/display.ts`):
  - `export type MonitorTransform = 0 | 1 | 2 | 3`
  - `export type ProjectionMode = 'pc' | 'extend' | 'mirror' | 'external'`
  - `export interface ResolutionGroup { width: number; height: number; label: string; refreshRates: number[] }`
  - `export interface DisplayConfig { name: string; description: string; make: string; model: string; serial: string; width: number; height: number; refreshRate: number; x: number; y: number; scale: number; transform: MonitorTransform; disabled: boolean; mirrorOf: string | null; availableModes: string[]; focused: boolean }`
  - `export interface ProfileDisplayRule { matchDescription?: string; matchSerial?: string; fallbackName: string; width: number; height: number; refreshRate: number; x: number; y: number; scale: number; transform: MonitorTransform; disabled: boolean; mirrorOf: string | null }`
  - `export interface SavedProfile { id: string; name: string; mode: ProjectionMode; displays: ProfileDisplayRule[]; builtIn?: boolean }`
  - `export interface WallpaperInfo { source: 'swww' | 'fallback' | 'none'; path: string | null; dataUrl: string | null }`
  - `export interface ApplyResult { ok: boolean; error?: string; rollbackSeconds?: number; pendingConfirm?: boolean }`
  - `export interface HyprlandHookStatus { hooked: boolean; hyprlandLuaPath: string; monitorsLuaPath: string }`
  - `export interface HyprProjectApi { isMock: boolean; getDisplays: () => Promise<DisplayConfig[]>; getWallpaper: () => Promise<WallpaperInfo>; getProfiles: () => Promise<SavedProfile[]>; saveProfile: (profile: SavedProfile) => Promise<SavedProfile[]>; deleteProfile: (id: string) => Promise<SavedProfile[]>; applyLayout: (displays: DisplayConfig[]) => Promise<ApplyResult>; confirmLayout: () => Promise<{ ok: boolean; hookNeeded: boolean }>; revertLayout: () => Promise<DisplayConfig[]>; getHookStatus: () => Promise<HyprlandHookStatus>; installHyprlandHook: () => Promise<{ ok: boolean; backupPath?: string; error?: string }>; onMonitorsChanged: (cb: (displays: DisplayConfig[]) => void) => () => void; onRollbackTick: (cb: (secondsLeft: number) => void) => () => void; onRollbackCompleted: (cb: (displays: DisplayConfig[]) => void) => () => void }`
- Produces (`src/lib/mockData.ts`):
  - `export const MOCK_DISPLAYS: DisplayConfig[]` (mirrors the user's real `eDP-1` and `HDMI-A-1` Iiyama PL3480WQ including duplicate `availableModes`)
  - `export const MOCK_PROFILES: SavedProfile[]` (*Bureau UWQHD*, *Présentation Fac*, *Double écran*)
  - `export const MOCK_WALLPAPER: WallpaperInfo`

- [ ] **Step 1: Initialize git & scaffold config files**
  Create `.gitignore` (ignoring `node_modules`, `out`, `dist`, `.superpowers`, `*.log`), `package.json` with scripts (`dev`, `build`, `preview`, `typecheck`, `test`), `tsconfig.json`, `electron.vite.config.ts` (using custom `electron/main.ts`, `electron/preload.ts`, and `renderer.root: '.'` with `@tailwindcss/vite` and `@vitejs/plugin-react`), `vitest.config.ts` (`environment: 'jsdom'` with Node override or per-file `@vitest-environment`), and `index.html`.
- [ ] **Step 2: Install dependencies**
  Run: `npm install react react-dom motion && npm install -D electron electron-vite vite @vitejs/plugin-react tailwindcss @tailwindcss/vite typescript @types/react @types/react-dom @types/node vitest @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom`
  Expected: exit 0 with `package-lock.json` created.
- [ ] **Step 3: Write the failing test `tests/types.test.ts`**
  Assert `MOCK_DISPLAYS` has `eDP-1` (1920×1080) and `HDMI-A-1` (3440×1440, serial `1222535100116`), `MOCK_PROFILES` contains `Bureau UWQHD` (`external`), `Présentation Fac` (`mirror`), and `Double écran` (`extend`), and `MOCK_DISPLAYS[1].availableModes` includes duplicate `1920x1080@60.00Hz` entries for realistic mode parsing.
- [ ] **Step 4: Run test to verify it fails**
  Run: `npx vitest run tests/types.test.ts`
  Expected: FAIL (modules not found).
- [ ] **Step 5: Implement `src/types/display.ts` and `src/lib/mockData.ts`**
  Define every exported interface and constant listed in `Interfaces`.
- [ ] **Step 6: Run test and typecheck to verify pass**
  Run: `npx vitest run tests/types.test.ts && npm run typecheck`
  Expected: PASS, 0 TypeScript errors.
- [ ] **Step 7: Commit**
  Run: `git init && git add . && git commit -m "chore: scaffold electron-vite project and shared display types"`

---

### Task 2: Pure Display Mode Engine

**Files:**
- Create: `electron/hyprland/modeEngine.ts`
- Test: `tests/modeEngine.test.ts`

**Interfaces:**
- Consumes: `DisplayConfig`, `ProjectionMode`, `ResolutionGroup` from `src/types/display.ts`.
- Produces (`electron/hyprland/modeEngine.ts`):
  - `export function parseAvailableModes(rawModes: string[]): ResolutionGroup[]`
  - `export function isInternalOutput(name: string): boolean`
  - `export function inferProjectionMode(displays: DisplayConfig[]): ProjectionMode`
  - `export function applyProjectionMode(displays: DisplayConfig[], mode: ProjectionMode, opts?: { selectedExternalName?: string; mirrorSourceName?: string }): { displays: DisplayConfig[]; notice?: string }`
  - `export function validateAndNormalizeLayout(displays: DisplayConfig[]): { displays: DisplayConfig[]; adjusted: boolean; notice?: string }`
  - `export function computeSnappedPosition(moving: DisplayConfig, targetX: number, targetY: number, others: DisplayConfig[], snapThreshold?: number): { x: number; y: number }`
  - `export function orderApplyOperations(displays: DisplayConfig[]): { enableFirst: DisplayConfig[]; disableLast: DisplayConfig[] }`
  - `export function reconcileHotplug(draft: DisplayConfig[], live: DisplayConfig[]): { displays: DisplayConfig[]; changed: boolean; notice?: string }`

- [ ] **Step 1: Write the failing test `tests/modeEngine.test.ts`**
  Cover:
  - `deduplicates modes within 0.05Hz, drops malformed strings, sorts pixels and Hz desc` *(Review Focus #1)*
  - `applyProjectionMode('external') turns off eDP-1 and centers HDMI-A-1 at 0,0`
  - `applyProjectionMode('external') with 2 externals keeps only selectedExternalName active`
  - `applyProjectionMode('external') when only eDP-1 exists keeps eDP-1 active with French notice` *(Review Focus #2)*
  - `applyProjectionMode('mirror') defaults mirrorSource to eDP-1 and never disables follower` *(Review Focus #3)*
  - `applyProjectionMode('mirror') without eDP-* uses first active display as source`
  - `validateAndNormalizeLayout refuses disabling sole active monitor and clears dangling mirrorOf when source is disabled` *(Review Focus #2 & #3)*
  - `computeSnappedPosition snaps within 24px logical threshold to neighbor edges`
  - `orderApplyOperations places enabled/mirror displays before disabled outputs`
  - `reconcileHotplug preserves draft edits on still-connected outputs and clears mirrorOf if source disconnected` *(Review Focus #3)*
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/modeEngine.test.ts`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement `electron/hyprland/modeEngine.ts`**
  Implement pure deterministic functions with no Electron or Node I/O dependencies. Default `snapThreshold = 24`. Round refresh rates to 2 decimals only when needed (e.g. `59.999` → `60`, `119.88` → `119.88`, `47.99` → `47.99`), deduplicate within `0.05` Hz.
- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/modeEngine.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  Run: `git add electron/hyprland/modeEngine.ts tests/modeEngine.test.ts && git commit -m "feat: add pure display mode engine with safety invariants"`

---

### Task 3: Hyprland 0.57.2 Lua Serializer & Atomic Persistence

**Files:**
- Create: `electron/hyprland/luaWriter.ts`
- Test: `tests/luaWriter.test.ts`

**Interfaces:**
- Consumes: `DisplayConfig` from `src/types/display.ts`, `isInternalOutput` from `electron/hyprland/modeEngine.ts`.
- Produces (`electron/hyprland/luaWriter.ts`):
  - `export const HYPR_MONITORS_HOOK_LINE = 'pcall(dofile, os.getenv("HOME") .. "/.config/hypr/monitors.lua")'`
  - `export function escapeLuaString(value: string): string`
  - `export function selectMonitorOutputKey(display: Pick<DisplayConfig, 'name' | 'description'>): string`
  - `export function formatMonitorRuleLua(display: DisplayConfig, opts?: { useConnectorName?: boolean }): string`
  - `export function serializeMonitorsLua(displays: DisplayConfig[]): string`
  - `export async function writeMonitorsLuaAtomic(filePath: string, displays: DisplayConfig[]): Promise<void>`
  - `export async function hasHyprlandMonitorsHook(hyprlandLuaPath: string): Promise<boolean>`
  - `export async function installHyprlandMonitorsHook(hyprlandLuaPath: string): Promise<{ ok: boolean; alreadyPresent: boolean; backupPath?: string }>`

- [ ] **Step 1: Write the failing test `tests/luaWriter.test.ts`**
  Cover:
  - `escapeLuaString escapes quotes, backslashes, and newlines` *(Review Focus #4)*
  - `selectMonitorOutputKey uses desc:<description> for external displays and connector name for eDP-*`
  - `formatMonitorRuleLua omits mirror when disabled is true` *(Review Focus #3)*
  - `formatMonitorRuleLua omits vrr, bitdepth, and hdr fields`
  - `formatMonitorRuleLua emits valid hl.monitor({...}) with mode, position, scale, transform`
  - `serializeMonitorsLua always appends fallback rule output = "" with mode = "preferred"`
  - `writeMonitorsLuaAtomic writes via temp file and leaves no .tmp file behind` (use `os.tmpdir()` temp dir)
  - `installHyprlandMonitorsHook creates timestamped backup, appends hook once, and is idempotent on second call`
  - `hasHyprlandMonitorsHook detects existing uncommented monitors.lua dofile hook and ignores commented references`
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/luaWriter.test.ts`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement `electron/hyprland/luaWriter.ts`**
  Use `node:fs/promises` (`writeFile` to `${filePath}.tmp`, then `rename`). Emit `transform = <0..3>` only when non-zero (or always explicit integer — explicit integer is fine; match test assertions cleanly). Never emit `mirror` on a disabled output. Escape `\`, `"`, `\n`, `\r` in all Lua string literals.
- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/luaWriter.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  Run: `git add electron/hyprland/luaWriter.ts tests/luaWriter.test.ts && git commit -m "feat: add Hyprland 0.57 Lua serializer and atomic writer"`

---

### Task 4: Profiles JSON Store & Wallpaper Detector

**Files:**
- Create: `src/lib/profileMatcher.ts`
- Create: `electron/profiles/store.ts`
- Create: `electron/wallpaper/detector.ts`
- Test: `tests/profilesStore.test.ts`
- Test: `tests/wallpaperDetector.test.ts`

**Interfaces:**
- Consumes: `DisplayConfig`, `ProfileDisplayRule`, `ProjectionMode`, `SavedProfile`, `WallpaperInfo` from `src/types/display.ts`; `applyProjectionMode`, `validateAndNormalizeLayout` from `electron/hyprland/modeEngine.ts`.
- Produces (`src/lib/profileMatcher.ts`, pure — zero Node imports, safe for renderer):
  - `export function createDefaultProfiles(): SavedProfile[]`
  - `export function buildProfileFromDisplays(name: string, mode: ProjectionMode, displays: DisplayConfig[], id?: string): SavedProfile`
  - `export function resolveProfileForMonitors(profile: SavedProfile, liveDisplays: DisplayConfig[]): { displays: DisplayConfig[]; matchedCount: number; missingCount: number; notice?: string }`
- Produces (`electron/profiles/store.ts`):
  - `export { createDefaultProfiles, buildProfileFromDisplays, resolveProfileForMonitors } from '../../src/lib/profileMatcher'`
  - `export async function loadProfiles(filePath: string): Promise<SavedProfile[]>`
  - `export async function saveProfile(filePath: string, profile: SavedProfile): Promise<SavedProfile[]>`
  - `export async function deleteProfile(filePath: string, id: string): Promise<SavedProfile[]>`
- Produces (`electron/wallpaper/detector.ts`):
  - `export function parseSwwwQuery(output: string): string | null`
  - `export async function detectWallpaper(opts?: { runCommand?: (cmd: string, args: string[]) => Promise<string>; fallbackPath?: string; readFileBytes?: (p: string) => Promise<Buffer> }): Promise<WallpaperInfo>`

- [ ] **Step 1: Write failing tests `tests/profilesStore.test.ts` and `tests/wallpaperDetector.test.ts`**
  Cover:
  - `loadProfiles seeds default profiles when file does not exist or is invalid JSON`
  - `saveProfile creates or updates profile atomically and persists across loadProfiles`
  - `deleteProfile removes target profile and ignores unknown id`
  - `resolveProfileForMonitors matches Iiyama by description+serial and ignores unrelated projector on HDMI-A-1 with French notice` *(Review Focus #5)*
  - `resolveProfileForMonitors keeps at least 1 display active when saved active external monitor is unplugged` *(Review Focus #5)*
  - `parseSwwwQuery extracts image path from swww query output and returns null on empty/error`
  - `detectWallpaper prefers swww query, falls back to .wallpaper_current, returns source='none' when absent, and encodes dataUrl with detected MIME`
- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/profilesStore.test.ts tests/wallpaperDetector.test.ts`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement `src/lib/profileMatcher.ts`, `electron/profiles/store.ts`, and `electron/wallpaper/detector.ts`**
  Keep `src/lib/profileMatcher.ts` pure (zero Node imports). Match rules by `matchDescription && matchSerial` first, then `matchDescription`, then `fallbackName` (only if the live monitor's description doesn't conflict with another known non-empty `matchDescription`). Keep `detectWallpaper` pure-injectable with safe MIME detection (`.jpg`/`.jpeg` → `image/jpeg`, `.png` → `image/png`, `.webp` → `image/webp`).
- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/profilesStore.test.ts tests/wallpaperDetector.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  Run: `git add src/lib/profileMatcher.ts electron/profiles/store.ts electron/wallpaper/detector.ts tests/profilesStore.test.ts tests/wallpaperDetector.test.ts && git commit -m "feat: add profiles store and swww wallpaper detector"`

---

### Task 5: Hyprland IPC Client & 15s Rollback Manager

**Files:**
- Create: `electron/hyprland/client.ts`
- Create: `electron/hyprland/rollbackManager.ts`
- Test: `tests/hyprlandClient.test.ts`
- Test: `tests/rollbackManager.test.ts`

**Interfaces:**
- Consumes: `DisplayConfig` from `src/types/display.ts`, `orderApplyOperations` from `electron/hyprland/modeEngine.ts`, `formatMonitorRuleLua` from `electron/hyprland/luaWriter.ts`.
- Produces (`electron/hyprland/client.ts`):
  - `export type CommandRunner = (cmd: string, args: string[]) => Promise<string>`
  - `export function parseHyprctlMonitorsJson(rawJson: string): DisplayConfig[]`
  - `export class HyprlandClient` with:
    - `constructor(runner?: CommandRunner)`
    - `getMonitors(): Promise<DisplayConfig[]>`
    - `applyDisplays(displays: DisplayConfig[]): Promise<void>` (applies `enableFirst` via `hyprctl eval`, waits, then `disableLast`; uses connector names for live `hyprctl eval` targeting)
    - `subscribeHotplug(onChange: () => void): () => void` (connects to `$XDG_RUNTIME_DIR/hypr/$HYPRLAND_INSTANCE_SIGNATURE/.socket2.sock`, triggers debounced `onChange` on `monitoradded`, `monitoraddedv2`, `monitorremoved`, `monitorremovedv2`; returns cleanup fn)
- Produces (`electron/hyprland/rollbackManager.ts`):
  - `export interface RollbackCallbacks { onTick: (secondsLeft: number) => void; onRevert: (restored: DisplayConfig[]) => Promise<void> }`
  - `export class RollbackManager` with:
    - `constructor(durationSeconds?: number)` (default `15`)
    - `isPending(): boolean`
    - `getPreviousSnapshot(): DisplayConfig[] | null`
    - `begin(previousSnapshot: DisplayConfig[], callbacks: RollbackCallbacks): void`
    - `confirm(): DisplayConfig[] | null`
    - `revert(stillConnectedNames?: string[]): Promise<DisplayConfig[] | null>`
    - `revertIfPending(stillConnectedNames?: string[]): Promise<DisplayConfig[] | null>`

- [ ] **Step 1: Write failing tests `tests/hyprlandClient.test.ts` and `tests/rollbackManager.test.ts`**
  Cover:
  - `parseHyprctlMonitorsJson maps mirrorOf='none' to null and preserves serial/availableModes/transform`
  - `applyDisplays runs hyprctl eval for enabled outputs before disabled outputs`
  - `applyDisplays rolls back previous state when second hyprctl eval throws`
  - `RollbackManager counts down 15 -> 0 using fake timers and invokes onRevert automatically`
  - `RollbackManager.confirm cancels timer so onRevert is never called`
  - `RollbackManager.revert filters out disconnected monitors and ensures at least 1 remains active`
  - `RollbackManager.revertIfPending reverts immediately when pending and is a no-op otherwise`
- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/hyprlandClient.test.ts tests/rollbackManager.test.ts`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement `electron/hyprland/client.ts` and `electron/hyprland/rollbackManager.ts`**
  In `client.ts`, default `runner` uses `node:child_process` `execFile` with a 4s timeout. In `subscribeHotplug`, return a no-op unsubscribe cleanly if env vars or socket are unavailable. In `rollbackManager.ts`, default `durationSeconds = 15`.
- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/hyprlandClient.test.ts tests/rollbackManager.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  Run: `git add electron/hyprland/client.ts electron/hyprland/rollbackManager.ts tests/hyprlandClient.test.ts tests/rollbackManager.test.ts && git commit -m "feat: add Hyprland IPC client and 15s rollback manager"`

---

### Task 6: Electron Main Process & Typed Preload Bridge

**Files:**
- Create: `electron/main.ts`
- Create: `electron/preload.ts`
- Test: `tests/preloadContract.test.ts`

**Interfaces:**
- Consumes: `HyprlandClient`, `RollbackManager`, `writeMonitorsLuaAtomic`, `hasHyprlandMonitorsHook`, `installHyprlandMonitorsHook`, `loadProfiles`, `saveProfile`, `deleteProfile`, `detectWallpaper`, `validateAndNormalizeLayout`, `HyprProjectApi`.
- Produces:
  - IPC channels: `displays:get`, `displays:apply`, `displays:confirm`, `displays:revert`, `wallpaper:get`, `profiles:get`, `profiles:save`, `profiles:delete`, `hook:status`, `hook:install`.
  - Push events: `monitors:changed`, `rollback:tick`, `rollback:completed`.
  - `window.hyprProject: HyprProjectApi` exposed via `contextBridge.exposeInMainWorld`.

- [ ] **Step 1: Write failing test `tests/preloadContract.test.ts`**
  Mock `electron` (`contextBridge.exposeInMainWorld`, `ipcRenderer.invoke`, `ipcRenderer.on`, `ipcRenderer.removeListener`) and assert `electron/preload.ts` exposes every method of `HyprProjectApi`, maps to the exact IPC channel names, and returns working unsubscribe functions for all 3 listeners.
- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/preloadContract.test.ts`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement `electron/preload.ts` and `electron/main.ts`**
  In `electron/main.ts`:
  - Configure `BrowserWindow` with `width: 1120`, `height: 740`, `minWidth: 860`, `minHeight: 620`, `backgroundColor: '#101115'`, `autoHideMenuBar: true`, `webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }`.
  - On `displays:apply`: validate via `validateAndNormalizeLayout`, snapshot live state, apply via `HyprlandClient.applyDisplays`, start `RollbackManager.begin(snapshot, ...)`.
  - On `displays:confirm`: cancel rollback, write `~/.config/hypr/monitors.lua` atomically, check `hasHyprlandMonitorsHook` and return `{ ok: true, hookNeeded: !hooked }`.
  - On `displays:revert`: trigger `rollbackManager.revert(stillConnected)`.
  - On `app.on('before-quit', ...)`: if `rollbackManager.isPending()`, prevent default, await `rollbackManager.revertIfPending()`, then exit cleanly.
  - Subscribe `.socket2.sock` on window creation and clean up on window close (zero background process).
- [ ] **Step 4: Run test and typecheck to verify pass**
  Run: `npx vitest run tests/preloadContract.test.ts && npm run typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  Run: `git add electron/main.ts electron/preload.ts tests/preloadContract.test.ts && git commit -m "feat: wire Electron main process, IPC handlers, and preload bridge"`

---

### Task 7: Renderer Draft State Hook & Scroll-Driven Display Stage

**Files:**
- Create: `src/index.css`
- Create: `src/hooks/useProjectionState.ts`
- Create: `src/components/HyprWorkspacePreview.tsx`
- Create: `src/components/DisplayChassis.tsx`
- Create: `src/components/StageCanvas.tsx`
- Test: `tests/useProjectionState.test.ts`

**Interfaces:**
- Consumes: `DisplayConfig`, `ProjectionMode`, `SavedProfile`, `WallpaperInfo`, `HyprProjectApi` from `src/types/display.ts`; pure functions from `electron/hyprland/modeEngine.ts` (zero Node imports); `buildProfileFromDisplays`, `resolveProfileForMonitors` from `src/lib/profileMatcher.ts` (zero Node imports).
- Produces:
  - `export function useProjectionState(api?: HyprProjectApi)` returning `{ displays, draft, selectedName, mode, activeProfileId, profiles, wallpaper, notice, dirty, showWorkspaceOverlay, hoverPreview, rollbackSeconds, hookNeeded, selectDisplay, setMode, setResolution, setRefreshRate, setScale, setTransform, togglePower, swapExtendOrder, moveDisplayPosition, loadProfile, saveCurrentAsProfile, removeProfile, resetDraft, setShowWorkspaceOverlay, setHoverPreview, applyDraft, confirmApply, revertApply, installHook, dismissNotice, dismissHookDialog }`
  - `StageCanvas` (accepts `scrollProgress: MotionValue<number>`, `draft`, `selectedName`, `mode`, `wallpaper`, `showWorkspaceOverlay`, `hoverPreview`, `onSelect`, `onMoveDisplay`)
  - `DisplayChassis` (realistic anodized dark bezel + metallic rim light + live wallpaper + subtle 3D hover tilt at `scroll = 0` + smooth physical rotation + drag handler in `Étendre` mode)
  - `HyprWorkspacePreview` (simulated Waybar + tiled monochrome window wireframes reacting live to resolution, scale, and rotation; hidden in pure wallpaper mode and hero view)

- [ ] **Step 1: Write failing test `tests/useProjectionState.test.ts`**
  Using a fake in-memory `HyprProjectApi`, verify:
  - Changing mode updates `draft` and `dirty` **without** calling `api.applyLayout` *(draft-first rule)*
  - `applyDraft` invokes `api.applyLayout(draft)` and sets `rollbackSeconds`
  - `togglePower` on the sole active display leaves it enabled and sets a French `notice`
  - `saveCurrentAsProfile` persists the current `draft` (not live state)
  - `confirmApply` calls `api.confirmLayout` and flips `hookNeeded` when reported
  - `revertApply` restores `api.revertLayout` result into `draft`
  - `swapExtendOrder` swaps X coordinates cleanly in `extend` mode
- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/useProjectionState.test.ts`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement `src/index.css`, `src/hooks/useProjectionState.ts`, `HyprWorkspacePreview.tsx`, `DisplayChassis.tsx`, `StageCanvas.tsx`**
  - In `src/index.css`: Tailwind v4 `@import "tailwindcss";`, Studio Graphite Sombre radial background (`#2D3038` → `#1B1D23` → `#101115`), metallic bezel styles, frosted pill utilities, zero neon, zero pulsing animations.
  - In `StageCanvas.tsx`: use `useTransform` on `scrollProgress` (`0 → 1`) to smoothly glide displays from hero center (`scale ~1.0`, generous spacing) up to the top pinned cinema band (`scale ~0.68`, top ~36% of window) while revealing `HyprWorkspacePreview` above `scrollProgress > 0.25`. Support drag-and-drop with `computeSnappedPosition` when `mode === 'extend'`.
  - In `DisplayChassis.tsx`: unobscured live wallpaper (`object-cover` or continuous span in `extend`), subtle off-glass reflection when disabled, zero labels slapped inside the screen, labels cleanly below chassis.
- [ ] **Step 4: Run test to verify pass**
  Run: `npx vitest run tests/useProjectionState.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  Run: `git add src/index.css src/hooks/useProjectionState.ts src/components/HyprWorkspacePreview.tsx src/components/DisplayChassis.tsx src/components/StageCanvas.tsx tests/useProjectionState.test.ts && git commit -m "feat: add draft state hook and scroll-choreographed display stage"`

---

### Task 8: Floating Chrome, Settings Deck, Profile CRUD & 15s Rollback UI

**Files:**
- Create: `src/components/FloatingProfileBar.tsx`
- Create: `src/components/ProjectionModeDock.tsx`
- Create: `src/components/SettingsDeck.tsx`
- Create: `src/components/ConfirmRollbackBar.tsx`
- Create: `src/components/ProfileSavePopover.tsx`
- Create: `src/components/HyprlandHookDialog.tsx`
- Create: `src/App.tsx`
- Create: `src/main.tsx`
- Test: `tests/app.integration.test.tsx`

**Interfaces:**
- Consumes: `useProjectionState`, `StageCanvas`, `parseAvailableModes` (`electron/hyprland/modeEngine.ts`), `DisplayConfig`, `ProjectionMode`, `SavedProfile`.
- Produces: Complete mounted app in `src/App.tsx` using `useScroll({ container: scrollRef })` + `useSpring(scrollYProgress, { stiffness: 180, damping: 28, mass: 0.4 })` from `motion/react` to drive `StageCanvas`, dock fade-out, and `SettingsDeck` glide-in.

- [ ] **Step 1: Write failing integration test `tests/app.integration.test.tsx`**
  Render `<App api={fakeApi} />` and verify:
  - No native `<select>`, no blinking/pulsing classes, no animated cadence bar (`cadence` / `Cadence`)
  - Clicking mode `Externe seul` updates draft preview without calling `fakeApi.applyLayout`; clicking `Appliquer` calls `fakeApi.applyLayout`
  - Power toggle cannot disable the last active monitor and displays the French guard notice *(Review Focus #2)*
  - Saving a new profile via `+` popover stores the draft and shows it in the profile bar; deleting a custom profile removes it
  - When rollback is active, `ConfirmRollbackBar` renders countdown, `Enter` calls `confirmLayout`, `Esc` calls `revertLayout`
  - When `confirmLayout` returns `{ ok: true, hookNeeded: true }`, `HyprlandHookDialog` opens and clicking confirm calls `installHyprlandHook`
- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/app.integration.test.tsx`
  Expected: FAIL (`Cannot find module`).
- [ ] **Step 3: Implement all UI components, `src/App.tsx`, and `src/main.tsx`**
  - `FloatingProfileBar.tsx`: sliding `layoutId="profile-pill"` indicator, profile pills, subtle `+` button opening `ProfileSavePopover`, manage/delete action on non-built-in profiles, quiet scroll toggle (`Réglages ↓` / `Vue d'ensemble ↑`).
  - `ProjectionModeDock.tsx`: 4 geometric wireframe mode buttons (`PC seul`, `Étendre`, `Miroir`, `Externe seul`) with `layoutId="mode-pill"`, contextual `Inverser gauche ↔ droite` in `Étendre`, `Appliquer` CTA, subtle `Défiler pour régler ↓`.
  - `SettingsDeck.tsx`: selected display switcher, `Aperçu bureau / Fond pur` toggle, `Actif / Coupé` switch, mirror source selector (visible in `Miroir` mode), clean resolution buttons (deduplicated via `parseAvailableModes`, hover = live preview), clean **Hz buttons only (NO animated cadence bar)**, clean scale buttons (hover = live preview), clean rotation buttons (`0°`, `90°`, `180°`, `270°`), compact mode pills, `Réinitialiser`, `Appliquer`.
  - `ConfirmRollbackBar.tsx`: monochrome dark bar with linear shrinking progress bar (`15 s → 0 s`), `Rétablir` (`Esc`), `Conserver` (`Enter`).
  - `HyprlandHookDialog.tsx`: concise French confirmation modal explaining the idempotent append to `~/.config/hypr/hyprland.lua` with timestamped backup, plus `Refuser (session uniquement)`.
  - `src/App.tsx`: falls back gracefully to a mock `HyprProjectApi` (wrapping `MOCK_DISPLAYS`, `MOCK_PROFILES`, `MOCK_WALLPAPER`) when `window.hyprProject` is absent so browser previews work cleanly.
- [ ] **Step 4: Run full test suite and typecheck**
  Run: `npx vitest run && npm run typecheck`
  Expected: All unit and integration tests PASS, 0 TypeScript errors.
- [ ] **Step 5: Commit**
  Run: `git add src tests/app.integration.test.tsx && git commit -m "feat: build scroll-driven UI chrome, settings deck, profiles, and rollback bar"`

---

### Task 9: Production Build, Wayland Launcher & Live Hyprland Verification

**Files:**
- Create: `scripts/launch-wayland.sh`
- Create: `scripts/hypr-project.desktop.example`

**Interfaces:**
- Consumes: built bundle in `out/` produced by `electron-vite build`.
- Produces: runnable Wayland launcher (`--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`) and example `.desktop` entry + optional Hyprland Lua snippet (`SUPER + SHIFT + P`, floating `1120×740`, NOT auto-injected into `~/.config/hypr/hyprland.lua`).

- [ ] **Step 1: Create `scripts/launch-wayland.sh` and `scripts/hypr-project.desktop.example`**
  Ensure `launch-wayland.sh` is executable (`chmod +x`) and runs Electron with `--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`. Include commented example rule/bind snippet (`SUPER + SHIFT + P`) in README or header comments of `hypr-project.desktop.example`.
- [ ] **Step 2: Run full verification pipeline**
  Run: `npm run typecheck && npm test && npm run build && hyprctl configerrors`
  Expected:
  - `npm run typecheck`: exit 0
  - `npm test`: all tests PASS
  - `npm run build`: `out/main/index.js`, `out/preload/index.js`, and `out/renderer/` generated cleanly
  - `hyprctl configerrors`: empty / no errors
- [ ] **Step 3: Quick smoke check of Electron bundle imports**
  Verify `out/renderer` contains zero `node:fs` references and `out/main/index.js` + `out/preload/index.js` exist with non-zero size.
- [ ] **Step 4: Commit**
  Run: `git add scripts && git commit -m "chore: add Wayland launcher script and desktop entry example"`
