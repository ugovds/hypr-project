export type MonitorTransform = 0 | 1 | 2 | 3

export type ProjectionMode = 'pc' | 'extend' | 'mirror' | 'external'

export interface ResolutionGroup {
  width: number
  height: number
  label: string
  refreshRates: number[]
}

export interface DisplayConfig {
  name: string
  description: string
  make: string
  model: string
  serial: string
  width: number
  height: number
  refreshRate: number
  x: number
  y: number
  scale: number
  transform: MonitorTransform
  disabled: boolean
  mirrorOf: string | null
  availableModes: string[]
  focused: boolean
}

export interface ProfileDisplayRule {
  matchDescription?: string
  matchSerial?: string
  fallbackName: string
  width: number
  height: number
  refreshRate: number
  x: number
  y: number
  scale: number
  transform: MonitorTransform
  disabled: boolean
  mirrorOf: string | null
}

export interface SavedProfile {
  id: string
  name: string
  mode: ProjectionMode
  displays: ProfileDisplayRule[]
  builtIn?: boolean
}

export interface WallpaperInfo {
  source: 'swww' | 'fallback' | 'none'
  path: string | null
  dataUrl: string | null
}

export interface ApplyResult {
  ok: boolean
  error?: string
  rollbackSeconds?: number
  pendingConfirm?: boolean
}

export interface HyprlandHookStatus {
  hooked: boolean
  hyprlandLuaPath: string
  monitorsLuaPath: string
}

export interface HyprProjectApi {
  isMock: boolean
  getDisplays: () => Promise<DisplayConfig[]>
  getWallpaper: () => Promise<WallpaperInfo>
  getProfiles: () => Promise<SavedProfile[]>
  saveProfile: (profile: SavedProfile) => Promise<SavedProfile[]>
  deleteProfile: (id: string) => Promise<SavedProfile[]>
  applyLayout: (displays: DisplayConfig[]) => Promise<ApplyResult>
  confirmLayout: () => Promise<{ ok: boolean; hookNeeded: boolean; displays?: DisplayConfig[]; error?: string }>
  revertLayout: () => Promise<DisplayConfig[]>
  getHookStatus: () => Promise<HyprlandHookStatus>
  installHyprlandHook: () => Promise<{ ok: boolean; backupPath?: string; error?: string }>
  onMonitorsChanged: (cb: (displays: DisplayConfig[]) => void) => () => void
  onRollbackTick: (cb: (secondsLeft: number) => void) => () => void
  onRollbackCompleted: (cb: (displays: DisplayConfig[]) => void) => () => void
}

declare global {
  interface Window {
    hyprProject?: HyprProjectApi
  }
}
