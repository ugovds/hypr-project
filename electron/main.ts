import { app, BrowserWindow, ipcMain } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ApplyResult, DisplayConfig, HyprlandHookStatus, SavedProfile } from '../src/types/display'
import { HyprlandClient } from './hyprland/client'
import {
  hasHyprlandMonitorsHook,
  installHyprlandMonitorsHook,
  writeMonitorsLuaAtomic
} from './hyprland/luaWriter'
import { validateAndNormalizeLayout } from './hyprland/modeEngine'
import { RollbackManager } from './hyprland/rollbackManager'
import { deleteProfile, loadProfiles, saveProfile } from './profiles/store'
import { detectWallpaper } from './wallpaper/detector'

const HYPR_DIR = join(homedir(), '.config/hypr')
const HYPRLAND_LUA_PATH = join(HYPR_DIR, 'hyprland.lua')
const MONITORS_LUA_PATH = join(HYPR_DIR, 'monitors.lua')
const PROFILES_PATH = join(homedir(), '.config/hypr-project/profiles.json')

const client = new HyprlandClient()
const rollback = new RollbackManager(15)

let mainWindow: BrowserWindow | null = null
let unsubscribeHotplug: (() => void) | null = null
let lastAppliedDisplays: DisplayConfig[] | null = null
let quittingAfterRevert = false

function sendToWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

async function getCurrentConnectedNames(): Promise<string[] | undefined> {
  try {
    const live = await client.getMonitors()
    return live.map((d) => d.name)
  } catch {
    return undefined
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('displays:get', async (): Promise<DisplayConfig[]> => {
    return client.getMonitors()
  })

  ipcMain.handle('wallpaper:get', async () => {
    return detectWallpaper()
  })

  ipcMain.handle('profiles:get', async (): Promise<SavedProfile[]> => {
    return loadProfiles(PROFILES_PATH)
  })

  ipcMain.handle('profiles:save', async (_event, profile: SavedProfile): Promise<SavedProfile[]> => {
    return saveProfile(PROFILES_PATH, profile)
  })

  ipcMain.handle('profiles:delete', async (_event, id: string): Promise<SavedProfile[]> => {
    return deleteProfile(PROFILES_PATH, id)
  })

  ipcMain.handle('displays:apply', async (_event, rawDisplays: DisplayConfig[]): Promise<ApplyResult> => {
    const { displays } = validateAndNormalizeLayout(rawDisplays)
    if (displays.length === 0) {
      return { ok: false, error: 'Aucun écran détecté.' }
    }

    let previousSnapshot: DisplayConfig[]
    try {
      previousSnapshot = rollback.getPreviousSnapshot() ?? (await client.getMonitors())
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Impossible de lire les écrans actuels.'
      }
    }

    try {
      await client.applyDisplays(displays, previousSnapshot)
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Échec de l’application via hyprctl.'
      }
    }

    lastAppliedDisplays = displays
    rollback.begin(previousSnapshot, {
      onTick: (secondsLeft) => sendToWindow('rollback:tick', secondsLeft),
      onRevert: async (restored) => {
        try {
          const connected = await getCurrentConnectedNames()
          const filtered = connected
            ? restored.filter((d) => connected.includes(d.name))
            : restored
          const safe = validateAndNormalizeLayout(filtered).displays
          await client.applyDisplays(safe)
          lastAppliedDisplays = null
          sendToWindow('rollback:completed', safe)
        } catch {
          lastAppliedDisplays = null
          sendToWindow('rollback:completed', restored)
        }
      }
    })

    return { ok: true, rollbackSeconds: 15, pendingConfirm: true }
  })

  ipcMain.handle('displays:confirm', async (): Promise<{ ok: boolean; hookNeeded: boolean }> => {
    const prev = rollback.confirm()
    const target = lastAppliedDisplays ?? prev ?? (await client.getMonitors())
    lastAppliedDisplays = null
    await writeMonitorsLuaAtomic(MONITORS_LUA_PATH, target)
    const hooked = await hasHyprlandMonitorsHook(HYPRLAND_LUA_PATH)
    return { ok: true, hookNeeded: !hooked }
  })

  ipcMain.handle('displays:revert', async (): Promise<DisplayConfig[]> => {
    const connected = await getCurrentConnectedNames()
    const restored = await rollback.revert(connected)
    if (restored) return restored
    return client.getMonitors()
  })

  ipcMain.handle('hook:status', async (): Promise<HyprlandHookStatus> => {
    const hooked = await hasHyprlandMonitorsHook(HYPRLAND_LUA_PATH)
    return {
      hooked,
      hyprlandLuaPath: HYPRLAND_LUA_PATH,
      monitorsLuaPath: MONITORS_LUA_PATH
    }
  })

  ipcMain.handle('hook:install', async () => {
    try {
      const res = await installHyprlandMonitorsHook(HYPRLAND_LUA_PATH)
      return { ok: res.ok, backupPath: res.backupPath }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Échec de la mise à jour de hyprland.lua.'
      }
    }
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 860,
    minHeight: 620,
    backgroundColor: '#101115',
    autoHideMenuBar: true,
    title: 'HyprProject',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('closed', () => {
    if (unsubscribeHotplug) {
      unsubscribeHotplug()
      unsubscribeHotplug = null
    }
    mainWindow = null
  })

  unsubscribeHotplug = client.subscribeHotplug(() => {
    void client
      .getMonitors()
      .then((displays) => sendToWindow('monitors:changed', displays))
      .catch(() => {})
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (event) => {
  if (!quittingAfterRevert && rollback.isPending()) {
    event.preventDefault()
    quittingAfterRevert = true
    void (async () => {
      try {
        const connected = await getCurrentConnectedNames()
        await rollback.revertIfPending(connected)
      } finally {
        app.quit()
      }
    })()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
