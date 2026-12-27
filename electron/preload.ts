import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DisplayConfig, HyprProjectApi, SavedProfile } from '../src/types/display'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => {
    cb(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: HyprProjectApi = {
  isMock: false,
  getDisplays: () => ipcRenderer.invoke('displays:get'),
  getWallpaper: () => ipcRenderer.invoke('wallpaper:get'),
  getProfiles: () => ipcRenderer.invoke('profiles:get'),
  saveProfile: (profile: SavedProfile) => ipcRenderer.invoke('profiles:save', profile),
  deleteProfile: (id: string) => ipcRenderer.invoke('profiles:delete', id),
  applyLayout: (displays: DisplayConfig[]) => ipcRenderer.invoke('displays:apply', displays),
  confirmLayout: () => ipcRenderer.invoke('displays:confirm'),
  revertLayout: () => ipcRenderer.invoke('displays:revert'),
  getHookStatus: () => ipcRenderer.invoke('hook:status'),
  installHyprlandHook: () => ipcRenderer.invoke('hook:install'),
  onMonitorsChanged: (cb) => subscribe<DisplayConfig[]>('monitors:changed', cb),
  onRollbackTick: (cb) => subscribe<number>('rollback:tick', cb),
  onRollbackCompleted: (cb) => subscribe<DisplayConfig[]>('rollback:completed', cb)
}

contextBridge.exposeInMainWorld('hyprProject', api)
