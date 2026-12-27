import { app, BrowserWindow, ipcMain, nativeImage } from 'electron'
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
let ipcQueue: Promise<unknown> = Promise.resolve()

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = ipcQueue.then(fn, fn)
  ipcQueue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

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

function resizeWallpaperBytes(bytes: Buffer, mime: string): { bytes: Buffer; mime: string } {
  try {
    const img = nativeImage.createFromBuffer(bytes)
    if (img.isEmpty()) return { bytes, mime }
    const size = img.getSize()
    if (size.width <= 1280) return { bytes, mime }
    const resized = img.resize({ width: 1280, quality: 'good' })
    return { bytes: resized.toJPEG(82), mime: 'image/jpeg' }
  } catch {
    return { bytes, mime }
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('displays:get', async (): Promise<DisplayConfig[]> => {
    return client.getMonitors()
  })

  ipcMain.handle('wallpaper:get', async () => {
    return detectWallpaper({ resizeImage: resizeWallpaperBytes })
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

  ipcMain.handle('displays:apply', (_event, rawDisplays: DisplayConfig[]): Promise<ApplyResult> =>
    enqueue(async () => {
      const { displays } = validateAndNormalizeLayout(rawDisplays)
      if (displays.length === 0) {
        return { ok: false, error: 'Aucun écran détecté.' }
      }

      const previousSnapshot = rollback.getPreviousSnapshot() ?? (await client.getMonitors().catch(() => null))
      if (!previousSnapshot) {
        return { ok: false, error: 'Impossible de lire les écrans actuels.' }
      }

      // Cancel any ticking timer before issuing hyprctl eval so it cannot race mid-apply
      rollback.confirm()
      lastAppliedDisplays = null

      try {
        await client.applyDisplays(displays, previousSnapshot)
      } catch (error) {
        sendToWindow('rollback:completed', previousSnapshot)
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Échec de l’application via hyprctl.'
        }
      }

      lastAppliedDisplays = displays
      rollback.begin(previousSnapshot, {
        onTick: (secondsLeft) => sendToWindow('rollback:tick', secondsLeft),
        onRevert: async (restored) => {
          // Clear synchronously before awaiting so concurrent confirm cannot persist stale state
          lastAppliedDisplays = null
          try {
            const live = await client.getMonitors().catch(() => null)
            const connected = live?.map((d) => d.name)
            const filtered = connected
              ? restored.filter((d) => connected.includes(d.name))
              : restored
            const safe = validateAndNormalizeLayout(filtered).displays
            await client.applyDisplays(safe, live ?? undefined)
            sendToWindow('rollback:completed', safe)
          } catch {
            sendToWindow('rollback:tick', 0)
          }
        }
      })

      return { ok: true, rollbackSeconds: 15, pendingConfirm: true }
    })
  )

  ipcMain.handle('displays:confirm', () =>
    enqueue(async () => {
      if (!rollback.isPending() || rollback.isReverting() || !lastAppliedDisplays) {
        return { ok: false, hookNeeded: false, error: 'Aucune configuration en attente de validation.' }
      }

      const target = lastAppliedDisplays
      try {
        await writeMonitorsLuaAtomic(MONITORS_LUA_PATH, target)
      } catch (error) {
        return {
          ok: false,
          hookNeeded: false,
          error: error instanceof Error ? error.message : 'Échec de l’écriture de monitors.lua.'
        }
      }

      rollback.confirm()
      lastAppliedDisplays = null
      const hooked = await hasHyprlandMonitorsHook(HYPRLAND_LUA_PATH)
      return { ok: true, hookNeeded: !hooked, displays: target }
    })
  )

  ipcMain.handle('displays:revert', (): Promise<DisplayConfig[]> =>
    enqueue(async () => {
      lastAppliedDisplays = null
      const connected = await getCurrentConnectedNames()
      const restored = await rollback.revert(connected)
      if (restored) return restored
      return client.getMonitors()
    })
  )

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

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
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
        lastAppliedDisplays = null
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
