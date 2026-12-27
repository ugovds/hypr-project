import { execFile } from 'node:child_process'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { DisplayConfig, MonitorTransform } from '../../src/types/display'
import { escapeLuaString, formatMonitorRuleLua } from './luaWriter'
import { orderApplyOperations } from './modeEngine'

const execFileAsync = promisify(execFile)

export type CommandRunner = (cmd: string, args: string[]) => Promise<string>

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

export class HyprlandClient {
  private readonly runner: CommandRunner

  constructor(runner: CommandRunner = defaultRunner) {
    this.runner = runner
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

  private async syncWallpaperToOutputs(outputs: DisplayConfig[]): Promise<void> {
    try {
      const stdout = await this.runner('swww', ['query'])
      if (typeof stdout !== 'string' || !stdout.includes('image:')) return
      let wallPath: string | null = null
      const painted = new Set<string>()
      for (const line of stdout.split(/\r?\n/)) {
        const outMatch = /^:\s*([^:]+):/.exec(line.trim())
        if (outMatch && outMatch[1]) {
          painted.add(outMatch[1].trim())
        }
        const imgMatch = /image:\s*(.+?)\s*$/i.exec(line)
        if (imgMatch && imgMatch[1] && !wallPath) {
          wallPath = imgMatch[1].trim()
        }
      }
      if (!wallPath) return
      for (const d of outputs) {
        if (!d.disabled && !painted.has(d.name)) {
          await this.runner('swww', ['img', '-o', d.name, wallPath, '--transition-type', 'none'])
        }
      }
    } catch {
      // Best-effort wallpaper paint for newly enabled outputs
    }
  }

  async applyDisplays(displays: DisplayConfig[], previousSnapshot?: DisplayConfig[]): Promise<void> {
    const { enableFirst, disableLast } = orderApplyOperations(displays)
    try {
      const nonMirrored = enableFirst.filter((d) => !d.mirrorOf)
      const shouldStage = disableLast.length > 0 || nonMirrored.length > 1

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
      } else if (shouldStage) {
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
        await this.syncWallpaperToOutputs(enableFirst)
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
