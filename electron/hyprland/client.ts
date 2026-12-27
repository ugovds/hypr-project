import { execFile, spawn } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { DisplayConfig, MonitorTransform } from '../../src/types/display'
import { escapeLuaString, formatMonitorRuleLua } from './luaWriter'
import { orderApplyOperations } from './modeEngine'

const execFileAsync = promisify(execFile)

export type CommandRunner = (cmd: string, args: string[]) => Promise<string>

export interface HyprlandClientOptions {
  sleep?: (ms: number) => Promise<void>
  fallbackWallpaperPath?: string
  fallbackWallpaperPaths?: string[]
  fileExists?: (path: string) => Promise<boolean>
  hyprlandConfigPath?: string
  spawnDetached?: (cmd: string, args: string[]) => void
}

export interface AgsInstance {
  pid: number
  busName: string | null
  configPath: string | null
}

const AGS_ONESHOT_FLAGS = new Set(['-q', '--quit', '-t', '--toggle-window', '-r', '--run-js'])

export function parseRunningAgsInstances(psOutput: string): AgsInstance[] {
  if (!psOutput) return []
  const seen = new Set<string>()
  const instances: AgsInstance[] = []

  for (const rawLine of psOutput.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(rawLine)
    if (!match) continue
    const pid = Number(match[1])
    const argsStr = match[2].trim()
    if (!Number.isInteger(pid) || pid <= 0 || !argsStr.includes('com.github.Aylur.ags')) {
      continue
    }

    const tokens = argsStr.split(/\s+/)
    const entryIdx = tokens.findIndex((t) => t.includes('com.github.Aylur.ags'))
    if (entryIdx === -1) continue
    const cliTokens = tokens.slice(entryIdx + 1)

    if (cliTokens.some((t) => AGS_ONESHOT_FLAGS.has(t))) {
      continue
    }

    let busName: string | null = null
    let configPath: string | null = null
    for (let i = 0; i < cliTokens.length; i += 1) {
      const tok = cliTokens[i]
      if ((tok === '-b' || tok === '--bus-name') && cliTokens[i + 1]) {
        busName = cliTokens[i + 1]
        i += 1
      } else if ((tok === '-c' || tok === '--config') && cliTokens[i + 1]) {
        configPath = cliTokens[i + 1]
        i += 1
      }
    }

    const key = `${busName ?? ''}|${configPath ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    instances.push({ pid, busName, configPath })
  }

  return instances
}

interface RawHyprMonitor {
  id?: number
  name?: string
  description?: string
  make?: string
  model?: string
  serial?: string
  width?: number
  height?: number
  refreshRate?: number
  x?: number
  y?: number
  scale?: number
  transform?: number
  disabled?: boolean
  mirrorOf?: string
  availableModes?: string[]
  focused?: boolean
}

function normalizeTransform(val: number | undefined): MonitorTransform {
  if (val === 1 || val === 2 || val === 3) return val
  return 0
}

function roundHz(hz: number | undefined): number {
  if (typeof hz !== 'number' || !Number.isFinite(hz) || hz <= 0) return 60
  const nearestInt = Math.round(hz)
  return Math.abs(hz - nearestInt) < 0.05 ? nearestInt : Math.round(hz * 100) / 100
}

export function parseHyprctlMonitorsJson(rawJson: string): DisplayConfig[] {
  const parsed = JSON.parse(rawJson) as unknown
  if (!Array.isArray(parsed)) return []

  const valid = (parsed as RawHyprMonitor[]).filter(
    (m): m is RawHyprMonitor & { name: string } => typeof m?.name === 'string' && m.name.length > 0
  )

  // Hyprland 0.57 returns numeric monitor IDs (e.g. "0") in mirrorOf
  const idToName = new Map<string, string>()
  for (const m of valid) {
    if (typeof m.id === 'number' && Number.isFinite(m.id)) {
      idToName.set(String(m.id), m.name)
    }
  }

  return valid.map((m) => {
    const rawMirror =
      typeof m.mirrorOf === 'string' && m.mirrorOf.length > 0 && m.mirrorOf !== 'none'
        ? m.mirrorOf
        : null
    const resolvedMirror = rawMirror ? (idToName.get(rawMirror) ?? rawMirror) : null

    return {
      name: m.name,
      description: typeof m.description === 'string' ? m.description : '',
      make: typeof m.make === 'string' ? m.make : '',
      model: typeof m.model === 'string' ? m.model : '',
      serial: typeof m.serial === 'string' ? m.serial : '',
      width: typeof m.width === 'number' && m.width > 0 ? m.width : 1920,
      height: typeof m.height === 'number' && m.height > 0 ? m.height : 1080,
      refreshRate: roundHz(m.refreshRate),
      x: typeof m.x === 'number' ? Math.round(m.x) : 0,
      y: typeof m.y === 'number' ? Math.round(m.y) : 0,
      scale: typeof m.scale === 'number' && m.scale > 0 ? m.scale : 1,
      transform: normalizeTransform(m.transform),
      disabled: Boolean(m.disabled),
      mirrorOf: resolvedMirror,
      availableModes: Array.isArray(m.availableModes)
        ? m.availableModes.filter((x): x is string => typeof x === 'string')
        : [],
      focused: Boolean(m.focused)
    }
  })
}

const defaultRunner: CommandRunner = async (cmd: string, args: string[]) => {
  const { stdout } = await execFileAsync(cmd, args, { timeout: 4000 })
  return stdout
}

const HOTPLUG_EVENTS = new Set([
  'monitoradded',
  'monitoraddedv2',
  'monitorremoved',
  'monitorremovedv2'
])

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

const defaultFileExists = async (path: string): Promise<boolean> => {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

const defaultSpawnDetached = (cmd: string, args: string[]): void => {
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
}

export class HyprlandClient {
  private readonly runner: CommandRunner
  private readonly sleep: (ms: number) => Promise<void>
  private readonly fallbackWallpaperPaths: string[]
  private readonly fileExists: (path: string) => Promise<boolean>
  private readonly hyprlandConfigPath: string
  private readonly spawnDetached: (cmd: string, args: string[]) => void
  private baseNoHardwareCursors: number | null = null
  private lastWallpaperPath: string | null = null

  constructor(runner: CommandRunner = defaultRunner, opts?: HyprlandClientOptions) {
    this.runner = runner
    this.sleep = opts?.sleep ?? defaultSleep
    if (opts?.fallbackWallpaperPaths) {
      this.fallbackWallpaperPaths = opts.fallbackWallpaperPaths
    } else if (opts?.fallbackWallpaperPath) {
      this.fallbackWallpaperPaths = [opts.fallbackWallpaperPath]
    } else {
      this.fallbackWallpaperPaths = [
        join(homedir(), '.config/rofi/.current_wallpaper'),
        join(homedir(), '.config/hypr/wallpaper_effects/.wallpaper_current')
      ]
    }
    this.fileExists = opts?.fileExists ?? defaultFileExists
    this.hyprlandConfigPath =
      opts?.hyprlandConfigPath ?? join(homedir(), '.config/hypr/hyprland.lua')
    this.spawnDetached = opts?.spawnDetached ?? defaultSpawnDetached
  }

  async getMonitors(): Promise<DisplayConfig[]> {
    const raw = await this.runner('hyprctl', ['monitors', 'all', '-j'])
    return parseHyprctlMonitorsJson(raw)
  }

  private async evalMonitorRule(display: DisplayConfig, positionOverride?: string): Promise<void> {
    const lua = formatMonitorRuleLua(display, { useConnectorName: true, positionOverride })
    const output = await this.runner('hyprctl', ['eval', lua])
    if (typeof output === 'string' && /^\s*(err\b|error|lua error|failed|couldn't)/i.test(output)) {
      throw new Error(output.trim())
    }
  }

  private async moveActiveWorkspaceToOutput(targetName: string): Promise<void> {
    const escaped = escapeLuaString(targetName)
    const lua = `local w = hl.get_active_workspace()
if w then
  hl.dispatch(hl.dsp.workspace.move({ workspace = w.id, monitor = "${escaped}" }))
  hl.dispatch(hl.dsp.focus({ workspace = w.id }))
end`
    try {
      await this.runner('hyprctl', ['eval', lua])
    } catch {
      // Best-effort workspace migration
    }
  }

  private async resolveWallpaperPath(): Promise<string | null> {
    try {
      const stdout = await this.runner('swww', ['query'])
      if (typeof stdout === 'string') {
        for (const line of stdout.split(/\r?\n/)) {
          const imgMatch = /image:\s*(.+?)\s*$/i.exec(line)
          if (imgMatch && imgMatch[1]) {
            const found = imgMatch[1].trim()
            this.lastWallpaperPath = found
            return found
          }
        }
      }
    } catch {
      // Fall through to remembered / fallback wallpaper path
    }

    try {
      if (this.lastWallpaperPath && (await this.fileExists(this.lastWallpaperPath))) {
        return this.lastWallpaperPath
      }
      for (const candidate of this.fallbackWallpaperPaths) {
        if (await this.fileExists(candidate)) {
          this.lastWallpaperPath = candidate
          return candidate
        }
      }
    } catch {
      // Ignore fs errors
    }
    return null
  }

  private async querySwwwOutputs(): Promise<Set<string>> {
    const stdout = await this.runner('swww', ['query'])
    const seen = new Set<string>()
    if (typeof stdout === 'string') {
      for (const line of stdout.split(/\r?\n/)) {
        const outMatch = /^:\s*([^:]+):/.exec(line.trim())
        if (outMatch && outMatch[1]) {
          seen.add(outMatch[1].trim())
        }
      }
    }
    return seen
  }

  private async syncWallpaperToOutputs(
    outputs: DisplayConfig[],
    wallPath: string | null
  ): Promise<void> {
    const targets = outputs.filter((d) => !d.disabled && !d.mirrorOf)
    if (!wallPath || targets.length === 0) return

    let allSeen = false
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const seen = await this.querySwwwOutputs()
        if (targets.every((d) => seen.has(d.name))) {
          allSeen = true
          break
        }
      } catch {
        break
      }
      if (attempt < 2) {
        await this.sleep(150)
      }
    }

    if (!allSeen) {
      try {
        await this.runner('swww', ['kill']).catch(() => '')
        await this.sleep(150)
        this.spawnDetached('swww-daemon', ['--format', 'argb'])
        for (let attempt = 0; attempt < 15; attempt += 1) {
          try {
            const seen = await this.querySwwwOutputs()
            if (seen.size > 0 && targets.every((d) => seen.has(d.name))) {
              break
            }
          } catch {
            // Daemon socket not ready yet
          }
          await this.sleep(120)
        }
      } catch {
        // Best-effort daemon restart
      }
    }

    for (const d of targets) {
      try {
        await this.runner('swww', ['img', '-o', d.name, wallPath, '--transition-type', 'none'])
      } catch {
        try {
          await this.runner('swww', ['img', wallPath, '--transition-type', 'none'])
        } catch {
          // Best-effort per-output wallpaper paint
        }
      }
    }
  }

  private async restartShellWidgets(): Promise<void> {
    try {
      const psOut = await this.runner('ps', ['-eo', 'pid=,args='])
      if (typeof psOut !== 'string') return
      const instances = parseRunningAgsInstances(psOut)
      if (instances.length === 0) return

      for (const inst of instances) {
        const quitArgs = inst.busName ? ['-b', inst.busName, '-q'] : ['-q']
        await this.runner('ags', quitArgs).catch(() => '')
      }
      await this.sleep(200)

      const recheckOut = await this.runner('ps', ['-eo', 'pid=,args=']).catch(() => '')
      const lingeringPids = new Set(parseRunningAgsInstances(recheckOut).map((i) => i.pid))
      let killedAny = false
      for (const inst of instances) {
        if (lingeringPids.has(inst.pid)) {
          await this.runner('kill', [String(inst.pid)]).catch(() => '')
          killedAny = true
        }
      }
      if (killedAny) {
        await this.sleep(150)
      }

      for (const inst of instances) {
        const launchArgs: string[] = []
        if (inst.busName) {
          launchArgs.push('-b', inst.busName)
        }
        if (inst.configPath) {
          launchArgs.push('-c', inst.configPath)
        }
        this.spawnDetached('ags', launchArgs)
      }
    } catch {
      // Best-effort AGS widget restart
    }
  }

  private async getNoHardwareCursors(): Promise<number | null> {
    try {
      const raw = await this.runner('hyprctl', ['getoption', 'cursor:no_hardware_cursors', '-j'])
      const parsed = JSON.parse(raw) as { int?: unknown }
      if (
        typeof parsed?.int === 'number' &&
        Number.isInteger(parsed.int) &&
        (parsed.int === 0 || parsed.int === 1 || parsed.int === 2)
      ) {
        return parsed.int
      }
    } catch {
      // Ignore option read errors
    }
    return null
  }

  private async readConfiguredNoHardwareCursors(): Promise<number | null> {
    try {
      const content = await readFile(this.hyprlandConfigPath, 'utf-8')
      let found: number | null = null
      for (const rawLine of content.split(/\r?\n/)) {
        const code = rawLine.replace(/--.*$/, '')
        const match = /no_hardware_cursors\s*=\s*([012])\b/.exec(code)
        if (match && match[1]) {
          found = Number(match[1])
        }
      }
      return found
    } catch {
      return null
    }
  }

  private async setNoHardwareCursors(value: number): Promise<void> {
    await this.runner('hyprctl', ['eval', `hl.config({ cursor = { no_hardware_cursors = ${value} } })`])
  }

  private async prepareHardwareCursorsBeforeTransition(
    previousSnapshot?: DisplayConfig[]
  ): Promise<number | null> {
    try {
      const prevHadMirror = Boolean(previousSnapshot?.some((d) => !d.disabled && Boolean(d.mirrorOf)))
      const current = await this.getNoHardwareCursors()

      if (this.baseNoHardwareCursors === null && current !== null) {
        if (!prevHadMirror && current !== 1) {
          this.baseNoHardwareCursors = current
        } else if (prevHadMirror && current === 1) {
          const configured = await this.readConfiguredNoHardwareCursors()
          if (configured !== null) {
            this.baseNoHardwareCursors = configured
          }
        } else if (!prevHadMirror) {
          this.baseNoHardwareCursors = current
        }
      }

      // Always disable hardware cursors BEFORE monitor rules so KMS cursor planes are cleared
      // while external outputs are still active and non-mirrored.
      await this.setNoHardwareCursors(1)
      if (current !== 1) {
        await this.sleep(100)
      }
      return current
    } catch {
      // Best-effort hardware cursor preparation
      return null
    }
  }

  private async finalizeHardwareCursorsAfterTransition(
    enableFirst: DisplayConfig[],
    preCurrent: number | null
  ): Promise<void> {
    try {
      const hasMirror = enableFirst.some((d) => !d.disabled && Boolean(d.mirrorOf))
      if (hasMirror) {
        // Keep hardware cursors off while mirroring to prevent frozen ghost cursors.
        return
      }
      await this.sleep(100)
      const restore = this.baseNoHardwareCursors ?? preCurrent
      if (restore !== null && restore !== 1) {
        await this.setNoHardwareCursors(restore)
      }
    } catch {
      // Best-effort hardware cursor restore
    }
  }

  async applyDisplays(displays: DisplayConfig[], previousSnapshot?: DisplayConfig[]): Promise<void> {
    const { enableFirst, disableLast } = orderApplyOperations(displays)
    // Capture current wallpaper BEFORE disabling any output so swww query still sees it
    const wallPath = enableFirst.length > 0 ? await this.resolveWallpaperPath() : null
    // Disable hardware cursors BEFORE any monitor modeset/mirror transition
    const preCursorMode =
      enableFirst.length > 0 ? await this.prepareHardwareCursorsBeforeTransition(previousSnapshot) : null

    try {
      // Hyprland may fail to re-broadcast wl_output when a monitor leaves mirror mode in place.
      // Power-cycle un-mirroring outputs while another monitor stays active so layer clients see them.
      const prevActiveCount = previousSnapshot
        ? previousSnapshot.filter((d) => !d.disabled).length
        : 0
      const unmirroring =
        previousSnapshot && prevActiveCount > 1
          ? enableFirst.filter((d) => {
              if (d.disabled || d.mirrorOf) return false
              const prev = previousSnapshot.find((p) => p.name === d.name)
              return Boolean(prev && !prev.disabled && prev.mirrorOf)
            })
          : []
      if (unmirroring.length > 0 && unmirroring.length < prevActiveCount) {
        for (const d of unmirroring) {
          await this.evalMonitorRule({ ...d, disabled: true, mirrorOf: null })
        }
        await this.sleep(200)
      }

      const nonMirrored = enableFirst.filter((d) => !d.mirrorOf)
      const mirrored = enableFirst.filter((d) => Boolean(d.mirrorOf))

      if (disableLast.length > 0 && enableFirst.length > 0) {
        // 1. Enable outputs at non-overlapping "auto" position before disabling outgoing outputs
        for (const d of enableFirst) {
          await this.evalMonitorRule(d, 'auto')
        }
        // 2. Keep active workspace visible on the enabled display
        await this.moveActiveWorkspaceToOutput(enableFirst[0].name)
        // 3. Disable outgoing outputs
        for (const d of disableLast) {
          await this.evalMonitorRule(d)
        }
        // 4. Commit final exact positions for non-mirrored outputs now that disabled ones are off
        for (const d of nonMirrored) {
          await this.evalMonitorRule(d)
        }
      } else if (mirrored.length > 0 && nonMirrored.length > 0) {
        // Avoid overlapping an outgoing 0x0 monitor (e.g. Externe seul -> Miroir):
        // place non-mirrored source at "auto", wait for modeset if it was disabled,
        // attach mirrors, then commit final coordinates and verify mirror attachment.
        for (const d of nonMirrored) {
          await this.evalMonitorRule(d, 'auto')
        }
        const sourceWasDisabled =
          !previousSnapshot ||
          nonMirrored.some((d) => previousSnapshot.find((p) => p.name === d.name)?.disabled)
        if (sourceWasDisabled) {
          await this.sleep(200)
        }
        for (const d of mirrored) {
          await this.evalMonitorRule(d)
        }
        for (const d of nonMirrored) {
          await this.evalMonitorRule(d)
        }
        try {
          const live = await this.getMonitors()
          const unattached = mirrored.filter((d) => {
            const liveMatch = live.find((m) => m.name === d.name)
            return Boolean(liveMatch && liveMatch.mirrorOf !== d.mirrorOf)
          })
          if (unattached.length > 0) {
            await this.sleep(150)
            for (const d of unattached) {
              await this.evalMonitorRule(d)
            }
          }
        } catch {
          // Best-effort mirror attachment verification
        }
      } else if (nonMirrored.length > 1) {
        // Stage non-mirrored active displays away from overlapping previous rects before final placement
        const orderedNonMirrored = [...nonMirrored].sort((a, b) => a.x - b.x)
        let stageX = 20000
        for (const d of orderedNonMirrored) {
          await this.evalMonitorRule(d, `${stageX}x0`)
          stageX += Math.max(1000, Math.round(d.width / (d.scale || 1))) + 1000
        }
        for (const d of enableFirst) {
          await this.evalMonitorRule(d)
        }
      } else {
        for (const d of enableFirst) {
          await this.evalMonitorRule(d)
        }
      }

      if (enableFirst.length > 0) {
        await this.syncWallpaperToOutputs(enableFirst, wallPath)
        await this.restartShellWidgets()
        await this.finalizeHardwareCursorsAfterTransition(enableFirst, preCursorMode)
      }
    } catch (error) {
      if (previousSnapshot && previousSnapshot.length > 0) {
        const prevOrder = orderApplyOperations(previousSnapshot)
        for (const d of [...prevOrder.enableFirst, ...prevOrder.disableLast]) {
          try {
            await this.evalMonitorRule(d)
          } catch {
            // Continue restoring remaining outputs
          }
        }
      }
      throw error
    }
  }

  subscribeHotplug(onChange: () => void): () => void {
    const runtimeDir = process.env.XDG_RUNTIME_DIR
    const sig = process.env.HYPRLAND_INSTANCE_SIGNATURE
    if (!runtimeDir || !sig) {
      return () => {}
    }

    const socketPath = join(runtimeDir, 'hypr', sig, '.socket2.sock')
    let closed = false
    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    let buffer = ''

    const socket = createConnection(socketPath)
    socket.setEncoding('utf-8')

    socket.on('data', (chunk: string) => {
      if (closed) return
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      let shouldNotify = false
      for (const line of lines) {
        const sep = line.indexOf('>>')
        if (sep === -1) continue
        const eventName = line.slice(0, sep).trim()
        if (HOTPLUG_EVENTS.has(eventName)) {
          shouldNotify = true
        }
      }

      if (shouldNotify) {
        if (debounceTimer) clearTimeout(debounceTimer)
        debounceTimer = setTimeout(() => {
          debounceTimer = null
          if (!closed) onChange()
        }, 250)
      }
    })

    socket.on('error', () => {
      // Ignore socket close/unavailable errors when running outside Hyprland
    })

    return () => {
      closed = true
      if (debounceTimer) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }
      socket.destroy()
    }
  }
}
