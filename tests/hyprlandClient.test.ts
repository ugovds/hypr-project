// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { HyprlandClient, parseHyprctlMonitorsJson, parseRunningAgsInstances } from '../electron/hyprland/client'
import type { DisplayConfig } from '../src/types/display'

const sampleJson = JSON.stringify([
  {
    id: 0,
    name: 'eDP-1',
    description: 'Najing CEC Panda FPD Technology CO. ltd 0x0057',
    make: 'Najing',
    model: '0x0057',
    serial: '',
    width: 1920,
    height: 1080,
    refreshRate: 59.999,
    x: 0,
    y: 0,
    scale: 1,
    transform: 0,
    focused: true,
    disabled: false,
    mirrorOf: 'none',
    availableModes: ['1920x1080@60.00Hz', '1920x1080@47.99Hz']
  },
  {
    id: 1,
    name: 'HDMI-A-1',
    description: 'Iiyama North America PL3480WQ 1222535100116',
    make: 'Iiyama North America',
    model: 'PL3480WQ',
    serial: '1222535100116',
    width: 3440,
    height: 1440,
    refreshRate: 59.999,
    x: 1920,
    y: 0,
    scale: 1,
    transform: 0,
    focused: false,
    disabled: false,
    mirrorOf: 'none',
    availableModes: ['3440x1440@60.00Hz', '2560x1440@120.00Hz']
  }
])

describe('HyprlandClient', () => {
  it('parseHyprctlMonitorsJson maps mirrorOf="none" to null and preserves serial/availableModes/transform', () => {
    const parsed = parseHyprctlMonitorsJson(sampleJson)
    expect(parsed).toHaveLength(2)
    expect(parsed[0].mirrorOf).toBeNull()
    expect(parsed[0].refreshRate).toBe(60)
    expect(parsed[1].serial).toBe('1222535100116')
    expect(parsed[1].availableModes).toEqual(['3440x1440@60.00Hz', '2560x1440@120.00Hz'])
    expect(parsed[1].transform).toBe(0)
  })

  it('applyDisplays runs hyprctl eval for enabled outputs before disabled outputs', async () => {
    const calls: string[][] = []
    const runner = vi.fn(async (_cmd: string, args: string[]) => {
      calls.push(args)
      return 'ok'
    })
    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const displays = parseHyprctlMonitorsJson(sampleJson)
    displays[0].disabled = true
    displays[1].x = 0

    await client.applyDisplays(displays)
    const evalArgs = calls.filter((c) => c[0] === 'eval').map((c) => c[1])
    const enableIdx = evalArgs.findIndex((s) => s.includes('output = "HDMI-A-1"') && s.includes('position = "auto"'))
    const disableIdx = evalArgs.findIndex((s) => s.includes('output = "eDP-1"') && s.includes('disabled = true'))
    const finalIdx = evalArgs.findIndex((s) => s.includes('output = "HDMI-A-1"') && s.includes('position = "0x0"'))
    expect(enableIdx).toBeGreaterThanOrEqual(0)
    expect(disableIdx).toBeGreaterThan(enableIdx)
    expect(finalIdx).toBeGreaterThan(disableIdx)
  })

  it('applyDisplays rolls back previous state when second hyprctl eval throws', async () => {
    const prevDisplays: DisplayConfig[] = parseHyprctlMonitorsJson(sampleJson)
    let evalCount = 0
    const executed: string[] = []
    const runner = vi.fn(async (_cmd: string, args: string[]) => {
      if (args[0] === 'monitors') return sampleJson
      if (args[0] === 'eval' && args[1].includes('hl.monitor')) {
        evalCount += 1
        executed.push(args[1])
        if (evalCount === 2) {
          throw new Error('hyprctl eval failed')
        }
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const target: DisplayConfig[] = prevDisplays.map((d, i) => ({ ...d, disabled: i === 0 }))

    await expect(client.applyDisplays(target, prevDisplays)).rejects.toThrow('hyprctl eval failed')
    expect(executed.length).toBeGreaterThanOrEqual(4)
    expect(executed.slice(-2).some((s) => s.includes('output = "eDP-1"'))).toBe(true)
  })

  it('applyDisplays rejects non-ok hyprctl error outputs such as Couldn\'t or ERR', async () => {
    const runner = vi.fn(async () => "Couldn't evaluate lua chunk")
    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const displays = parseHyprctlMonitorsJson(sampleJson)
    await expect(client.applyDisplays([displays[0]])).rejects.toThrow(/Couldn't/i)
  })

  it('parseHyprctlMonitorsJson resolves numeric mirrorOf IDs to monitor names', () => {
    const mirroredJson = JSON.stringify([
      { id: 0, name: 'eDP-1', width: 1920, height: 1080, refreshRate: 60, mirrorOf: 'none' },
      { id: 1, name: 'HDMI-A-1', width: 3440, height: 1440, refreshRate: 60, mirrorOf: '0' }
    ])
    const parsed = parseHyprctlMonitorsJson(mirroredJson)
    expect(parsed[0].mirrorOf).toBeNull()
    expect(parsed[1].mirrorOf).toBe('eDP-1')
  })

  it('applyDisplays moves and focuses active workspace onto enabled output before disabling another output', async () => {
    const calls: string[][] = []
    const runner = vi.fn(async (_cmd: string, args: string[]) => {
      calls.push(args)
      return 'ok'
    })
    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const displays = parseHyprctlMonitorsJson(sampleJson)
    displays[0].disabled = true
    displays[1].x = 0

    await client.applyDisplays(displays)
    const evalArgs = calls.filter((c) => c[0] === 'eval').map((c) => c[1])
    const enableIdx = evalArgs.findIndex((s) => s.includes('output = "HDMI-A-1"'))
    const moveIdx = evalArgs.findIndex((s) => s.includes('hl.dsp.workspace.move') && s.includes('HDMI-A-1'))
    const disableIdx = evalArgs.findIndex((s) => s.includes('output = "eDP-1"') && s.includes('disabled = true'))

    expect(enableIdx).toBeGreaterThanOrEqual(0)
    expect(moveIdx).toBeGreaterThan(enableIdx)
    expect(disableIdx).toBeGreaterThan(moveIdx)
    expect(evalArgs[enableIdx]).toContain('position = "auto"')
    const finalPosIdx = evalArgs.findIndex(
      (s, i) => i > disableIdx && s.includes('output = "HDMI-A-1"') && s.includes('position = "0x0"')
    )
    expect(finalPosIdx).toBeGreaterThan(disableIdx)
  })

  it('applyDisplays stages active non-mirrored monitors before final coordinates when swapping positions', async () => {
    const calls: string[][] = []
    const runner = vi.fn(async (_cmd: string, args: string[]) => {
      calls.push(args)
      return 'ok'
    })
    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const prev = parseHyprctlMonitorsJson(sampleJson)
    const swapped: DisplayConfig[] = [
      { ...prev[0], x: 3440, y: 180 },
      { ...prev[1], x: 0, y: 0 }
    ]

    await client.applyDisplays(swapped, prev)
    const monitorEvals = calls.filter((c) => c[0] === 'eval' && c[1].includes('hl.monitor')).map((c) => c[1])
    // Must stage first (no intermediate overlap at 0x0) before placing HDMI-A-1 at 0x0
    expect(monitorEvals.length).toBeGreaterThanOrEqual(4)
    expect(monitorEvals[0]).toContain('position = "')
    expect(monitorEvals[0]).not.toContain('position = "0x0"')
    const finalTwo = monitorEvals.slice(-2)
    expect(finalTwo.some((s) => s.includes('output = "HDMI-A-1"') && s.includes('position = "0x0"'))).toBe(true)
    expect(finalTwo.some((s) => s.includes('output = "eDP-1"') && s.includes('position = "3440x180"'))).toBe(true)
  })

  it('captures swww wallpaper before disabling eDP-1 and repaints HDMI-A-1 after polling', async () => {
    const calls: Array<[string, string[]]> = []
    let edpDisabled = false
    let postDisablePoll = 0
    const sleep = vi.fn(async () => {})

    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('output = "eDP-1"') && args[1].includes('disabled = true')) {
        edpDisabled = true
      }
      if (cmd === 'swww' && args[0] === 'query') {
        if (!edpDisabled) {
          return ': eDP-1: 1920x1080, scale: 1, currently displaying: image: /wall/wave.jpg\n'
        }
        postDisablePoll += 1
        if (postDisablePoll === 1) return ''
        return ': HDMI-A-1: 3440x1440, scale: 1, currently displaying: color: 000000\n'
      }
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, { sleep, fileExists: async () => false, spawnDetached: vi.fn() })
    const displays = parseHyprctlMonitorsJson(sampleJson)
    displays[0].disabled = true
    displays[1].x = 0

    await client.applyDisplays(displays)

    const preQueryIdx = calls.findIndex(([cmd, args]) => cmd === 'swww' && args[0] === 'query')
    const disableIdx = calls.findIndex(
      ([cmd, args]) => cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('output = "eDP-1"') && args[1].includes('disabled = true')
    )
    const imgIdx = calls.findIndex(([cmd, args]) => cmd === 'swww' && args[0] === 'img')

    expect(preQueryIdx).toBeGreaterThanOrEqual(0)
    expect(preQueryIdx).toBeLessThan(disableIdx)
    expect(imgIdx).toBeGreaterThan(disableIdx)
    expect(calls[imgIdx]).toEqual(['swww', ['img', '-o', 'HDMI-A-1', '/wall/wave.jpg', '--transition-type', 'none']])
    expect(sleep).toHaveBeenCalled()
  })

  it('uses fallback wallpaper path when swww query has no image and skips mirrored outputs', async () => {
    const calls: Array<[string, string[]]> = []
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'swww' && args[0] === 'query') {
        return ': eDP-1: 1920x1080, scale: 1, currently displaying: color: 000000\n'
      }
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fallbackWallpaperPath: '/home/user/.config/hypr/wallpaper_effects/.wallpaper_current',
      fileExists: async (p) => p === '/home/user/.config/hypr/wallpaper_effects/.wallpaper_current',
      spawnDetached: vi.fn()
    })

    const displays = parseHyprctlMonitorsJson(sampleJson)
    displays[1].mirrorOf = 'eDP-1'

    await client.applyDisplays(displays)

    const imgCalls = calls.filter(([cmd, args]) => cmd === 'swww' && args[0] === 'img')
    expect(imgCalls).toEqual([
      ['swww', ['img', '-o', 'eDP-1', '/home/user/.config/hypr/wallpaper_effects/.wallpaper_current', '--transition-type', 'none']]
    ])
  })

  it('restarts swww-daemon when an active non-mirrored output never appears in swww query', async () => {
    const calls: Array<[string, string[]]> = []
    let edpDisabled = false
    let daemonRestarted = false
    const spawnDetached = vi.fn(() => {
      daemonRestarted = true
    })

    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('output = "eDP-1"') && args[1].includes('disabled = true')) {
        edpDisabled = true
      }
      if (cmd === 'swww' && args[0] === 'query') {
        if (!edpDisabled) {
          return ': eDP-1: 1920x1080, scale: 1, currently displaying: image: /wall/wave.jpg\n'
        }
        if (!daemonRestarted) {
          return ''
        }
        return ': HDMI-A-1: 3440x1440, scale: 1, currently displaying: color: 000000\n'
      }
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached
    })
    const displays = parseHyprctlMonitorsJson(sampleJson)
    displays[0].disabled = true
    displays[1].x = 0

    await client.applyDisplays(displays)

    const killIdx = calls.findIndex(([cmd, args]) => cmd === 'swww' && args[0] === 'kill')
    const imgIdx = calls.findIndex(([cmd, args]) => cmd === 'swww' && args[0] === 'img')
    expect(killIdx).toBeGreaterThanOrEqual(0)
    expect(spawnDetached).toHaveBeenCalledWith('swww-daemon', ['--format', 'argb'])
    expect(imgIdx).toBeGreaterThan(killIdx)
    expect(calls[imgIdx]).toEqual(['swww', ['img', '-o', 'HDMI-A-1', '/wall/wave.jpg', '--transition-type', 'none']])
  })

  it('remembers lastWallpaperPath and prefers rofi .current_wallpaper before .wallpaper_current', async () => {
    const calls: Array<[string, string[]]> = []
    let hasImageInQuery = true
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'swww' && args[0] === 'query') {
        return hasImageInQuery
          ? ': eDP-1: 1920x1080, scale: 1, currently displaying: image: /wall/kanagawa.jpg\n'
          : ': eDP-1: 1920x1080, scale: 1, currently displaying: color: 000000\n'
      }
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fallbackWallpaperPaths: ['/rofi/.current_wallpaper', '/hypr/.wallpaper_current'],
      fileExists: async (p) => p === '/wall/kanagawa.jpg' || p === '/rofi/.current_wallpaper' || p === '/hypr/.wallpaper_current',
      spawnDetached: vi.fn()
    })

    const base = parseHyprctlMonitorsJson(sampleJson)
    const mirrored = base.map((d, i) => (i === 1 ? { ...d, mirrorOf: 'eDP-1' } : d))

    // First transition captures /wall/kanagawa.jpg
    await client.applyDisplays(mirrored, base)

    // Second transition has no image in swww query -> reuses remembered /wall/kanagawa.jpg
    hasImageInQuery = false
    calls.length = 0
    await client.applyDisplays(mirrored, base)
    const rememberedImg = calls.find(([cmd, args]) => cmd === 'swww' && args[0] === 'img')
    expect(rememberedImg).toEqual(['swww', ['img', '-o', 'eDP-1', '/wall/kanagawa.jpg', '--transition-type', 'none']])

    // Fresh client with no remembered path prefers /rofi/.current_wallpaper over /hypr/.wallpaper_current
    const freshClient = new HyprlandClient(runner, {
      sleep: async () => {},
      fallbackWallpaperPaths: ['/rofi/.current_wallpaper', '/hypr/.wallpaper_current'],
      fileExists: async (p) => p === '/rofi/.current_wallpaper' || p === '/hypr/.wallpaper_current',
      spawnDetached: vi.fn()
    })
    calls.length = 0
    await freshClient.applyDisplays(mirrored, base)
    const fallbackImg = calls.find(([cmd, args]) => cmd === 'swww' && args[0] === 'img')
    expect(fallbackImg).toEqual(['swww', ['img', '-o', 'eDP-1', '/rofi/.current_wallpaper', '--transition-type', 'none']])
  })

  it('disables hardware cursors BEFORE monitor rules when transitioning to mirror mode and keeps them disabled', async () => {
    const events: string[] = []
    const sleep = vi.fn(async (ms: number) => {
      events.push(`sleep:${ms}`)
    })
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      if (cmd === 'hyprctl' && args[0] === 'eval') {
        if (args[1].includes('no_hardware_cursors')) {
          events.push(`cursor:${args[1]}`)
        } else if (args[1].includes('hl.monitor')) {
          events.push('monitor')
        }
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep,
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const externalOnly = parseHyprctlMonitorsJson(sampleJson).map((d, i) =>
      i === 0 ? { ...d, disabled: true } : { ...d, x: 0 }
    )
    const mirrored = parseHyprctlMonitorsJson(sampleJson).map((d, i) =>
      i === 1 ? { ...d, mirrorOf: 'eDP-1' } : d
    )

    await client.applyDisplays(mirrored, externalOnly)

    const cursorDisableIdx = events.indexOf('cursor:hl.config({ cursor = { no_hardware_cursors = 1 } })')
    const firstMonitorIdx = events.indexOf('monitor')
    const sleepIdx = events.findIndex((e) => e.startsWith('sleep:'))

    expect(cursorDisableIdx).toBeGreaterThanOrEqual(0)
    expect(cursorDisableIdx).toBeLessThan(firstMonitorIdx)
    expect(sleepIdx).toBeGreaterThan(cursorDisableIdx)
    expect(sleepIdx).toBeLessThan(firstMonitorIdx)
    expect(events.filter((e) => e.startsWith('cursor:'))).toEqual([
      'cursor:hl.config({ cursor = { no_hardware_cursors = 1 } })'
    ])
  })

  it('flushes hardware cursors before transition and restores baseline after leaving mirror mode', async () => {
    let currentOption = 0
    const calls: Array<[string, string[]]> = []
    const sleep = vi.fn(async () => {})
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: currentOption, set: true })
      }
      if (cmd === 'hyprctl' && args[0] === 'eval') {
        const match = /no_hardware_cursors\s*=\s*(\d)/.exec(args[1])
        if (match) currentOption = Number(match[1])
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep,
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const base = parseHyprctlMonitorsJson(sampleJson)
    const mirrored = base.map((d, i) => (i === 1 ? { ...d, mirrorOf: 'eDP-1' } : d))
    const externalOnly = base.map((d, i) => (i === 0 ? { ...d, disabled: true } : { ...d, x: 0 }))

    await client.applyDisplays(mirrored, base)
    expect(currentOption).toBe(1)

    calls.length = 0
    await client.applyDisplays(externalOnly, mirrored)

    const cursorEvals = calls
      .filter(([cmd, args]) => cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('no_hardware_cursors'))
      .map(([, args]) => args[1])

    expect(cursorEvals).toEqual([
      'hl.config({ cursor = { no_hardware_cursors = 1 } })',
      'hl.config({ cursor = { no_hardware_cursors = 0 } })'
    ])
    expect(currentOption).toBe(0)
  })

  it('never forces hardware cursors back to 0 when user baseline is 1', async () => {
    const calls: Array<[string, string[]]> = []
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 1, set: true })
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const base = parseHyprctlMonitorsJson(sampleJson)
    const externalOnly = base.map((d, i) => (i === 0 ? { ...d, disabled: true } : { ...d, x: 0 }))

    await client.applyDisplays(externalOnly, base)

    const cursorEvals = calls
      .filter(([cmd, args]) => cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('no_hardware_cursors'))
      .map(([, args]) => args[1])

    expect(cursorEvals).toEqual(['hl.config({ cursor = { no_hardware_cursors = 1 } })'])
  })

  it('power-cycles an un-mirroring output before re-enabling it and disabling another output', async () => {
    const events: string[] = []
    const sleep = vi.fn(async (ms: number) => {
      events.push(`sleep:${ms}`)
    })
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 1, set: true })
      }
      if (cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('hl.monitor')) {
        const out = /output = "([^"]+)"/.exec(args[1])?.[1] ?? 'unknown'
        const disabled = args[1].includes('disabled = true')
        events.push(`monitor:${out}:${disabled ? 'off' : 'on'}`)
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep,
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const base = parseHyprctlMonitorsJson(sampleJson)
    const mirrored = base.map((d, i) => (i === 1 ? { ...d, mirrorOf: 'eDP-1' } : d))
    const externalOnly = base.map((d, i) =>
      i === 0 ? { ...d, disabled: true, mirrorOf: null } : { ...d, x: 0, mirrorOf: null }
    )

    await client.applyDisplays(externalOnly, mirrored)

    const hdmiOffIdx = events.indexOf('monitor:HDMI-A-1:off')
    const sleepAfterOffIdx = events.findIndex((e, i) => i > hdmiOffIdx && e === 'sleep:200')
    const hdmiOnIdx = events.findIndex((e, i) => i > sleepAfterOffIdx && e === 'monitor:HDMI-A-1:on')
    const edpOffIdx = events.findIndex((e, i) => i > hdmiOnIdx && e === 'monitor:eDP-1:off')

    expect(hdmiOffIdx).toBeGreaterThanOrEqual(0)
    expect(sleepAfterOffIdx).toBeGreaterThan(hdmiOffIdx)
    expect(hdmiOnIdx).toBeGreaterThan(sleepAfterOffIdx)
    expect(edpOffIdx).toBeGreaterThan(hdmiOnIdx)
  })

  it('stages non-mirrored output at position="auto" before mirroring HDMI-A-1 when returning from Externe seul to Miroir', async () => {
    const monitorEvals: string[] = []
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      if (cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('hl.monitor')) {
        monitorEvals.push(args[1])
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep: async () => {},
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const base = parseHyprctlMonitorsJson(sampleJson)
    const externalOnly = base.map((d, i) =>
      i === 0 ? { ...d, disabled: true, mirrorOf: null } : { ...d, x: 0, y: 0, mirrorOf: null }
    )
    const mirrored = base.map((d, i) =>
      i === 0 ? { ...d, disabled: false, x: 0, y: 0, mirrorOf: null } : { ...d, disabled: false, mirrorOf: 'eDP-1' }
    )

    await client.applyDisplays(mirrored, externalOnly)

    const edpAutoIdx = monitorEvals.findIndex(
      (s) => s.includes('output = "eDP-1"') && s.includes('position = "auto"')
    )
    const hdmiMirrorIdx = monitorEvals.findIndex(
      (s) => s.includes('output = "HDMI-A-1"') && s.includes('mirror = "eDP-1"')
    )
    const edpFinalIdx = monitorEvals.findIndex(
      (s, i) => i > hdmiMirrorIdx && s.includes('output = "eDP-1"') && s.includes('position = "0x0"')
    )
    expect(edpAutoIdx).toBeGreaterThanOrEqual(0)
    expect(hdmiMirrorIdx).toBeGreaterThan(edpAutoIdx)
    expect(edpFinalIdx).toBeGreaterThan(hdmiMirrorIdx)
  })

  it('parseRunningAgsInstances parses daemon instances and ignores one-shot CLI calls', () => {
    const psOut = [
      '  3634 /bin/sh -c ags -b summit -c ~/.config/summit-widget/config.js',
      '  3637 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b summit -c /home/ugovds/.config/summit-widget/config.js',
      '  4481 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b violetbar -c /home/ugovds/Documents/Dashboard/electron/bar/config.js',
      '  5001 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags',
      '  5002 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b violetbar -r foo()',
      '  5003 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b summit -q',
      '  5004 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -t overview',
      '  5005 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b summit -c /home/ugovds/.config/summit-widget/config.js',
      '  6000 /usr/bin/kitty'
    ].join('\n')

    expect(parseRunningAgsInstances(psOut)).toEqual([
      {
        pid: 3637,
        busName: 'summit',
        configPath: '/home/ugovds/.config/summit-widget/config.js'
      },
      {
        pid: 4481,
        busName: 'violetbar',
        configPath: '/home/ugovds/Documents/Dashboard/electron/bar/config.js'
      },
      {
        pid: 5001,
        busName: null,
        configPath: null
      }
    ])
  })

  it('restarts running AGS instances after applyDisplays with SIGTERM fallback for lingering PIDs', async () => {
    const calls: Array<[string, string[]]> = []
    const spawnDetached = vi.fn()
    const sleep = vi.fn(async () => {})
    let psCount = 0

    const psInitial = [
      '  3637 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b summit -c /home/u/.config/summit-widget/config.js',
      '  4481 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b violetbar -c /home/u/bar/config.js'
    ].join('\n')
    const psAfterQuit =
      '  4481 /usr/bin/gjs -m /usr/local/share/com.github.Aylur.ags/com.github.Aylur.ags -b violetbar -c /home/u/bar/config.js'

    const runner = vi.fn(async (cmd: string, args: string[]) => {
      calls.push([cmd, args])
      if (cmd === 'ps') {
        psCount += 1
        return psCount === 1 ? psInitial : psAfterQuit
      }
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 1, set: true })
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep,
      fileExists: async () => false,
      spawnDetached
    })
    const displays = parseHyprctlMonitorsJson(sampleJson)
    displays[0].disabled = true
    displays[1].x = 0

    await client.applyDisplays(displays)

    expect(calls).toContainEqual(['ags', ['-b', 'summit', '-q']])
    expect(calls).toContainEqual(['ags', ['-b', 'violetbar', '-q']])
    expect(calls).toContainEqual(['kill', ['4481']])
    expect(calls).not.toContainEqual(['kill', ['3637']])
    expect(spawnDetached).toHaveBeenCalledWith('ags', [
      '-b',
      'summit',
      '-c',
      '/home/u/.config/summit-widget/config.js'
    ])
    expect(spawnDetached).toHaveBeenCalledWith('ags', ['-b', 'violetbar', '-c', '/home/u/bar/config.js'])
  })

  it('waits 200ms after enabling a disabled mirror source and retries mirroring if still unattached', async () => {
    const events: string[] = []
    let mirrorEvalCount = 0
    let monitorQueries = 0

    const sleep = vi.fn(async (ms: number) => {
      events.push(`sleep:${ms}`)
    })
    const runner = vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === 'hyprctl' && args[0] === 'getoption') {
        return JSON.stringify({ option: 'cursor:no_hardware_cursors', int: 0, set: true })
      }
      if (cmd === 'hyprctl' && args[0] === 'monitors') {
        monitorQueries += 1
        events.push(`monitors:${monitorQueries}`)
        // Simulate Hyprland dropping mirrorOf on first check
        return JSON.stringify([
          { id: 0, name: 'eDP-1', width: 1920, height: 1080, refreshRate: 60, disabled: false, mirrorOf: 'none' },
          { id: 1, name: 'HDMI-A-1', width: 1920, height: 1080, refreshRate: 60, disabled: false, mirrorOf: 'none' }
        ])
      }
      if (cmd === 'hyprctl' && args[0] === 'eval' && args[1].includes('hl.monitor')) {
        if (args[1].includes('output = "eDP-1"') && args[1].includes('position = "auto"')) {
          events.push('edp:auto')
        } else if (args[1].includes('output = "HDMI-A-1"') && args[1].includes('mirror = "eDP-1"')) {
          mirrorEvalCount += 1
          events.push(`hdmi:mirror:${mirrorEvalCount}`)
        } else if (args[1].includes('output = "eDP-1"') && args[1].includes('position = "0x0"')) {
          events.push('edp:0x0')
        }
      }
      return 'ok'
    })

    const client = new HyprlandClient(runner, {
      sleep,
      fileExists: async () => false,
      spawnDetached: vi.fn()
    })
    const base = parseHyprctlMonitorsJson(sampleJson)
    const externalOnly = base.map((d, i) =>
      i === 0 ? { ...d, disabled: true, mirrorOf: null } : { ...d, x: 0, y: 0, mirrorOf: null }
    )
    const mirrored = base.map((d, i) =>
      i === 0 ? { ...d, disabled: false, x: 0, y: 0, mirrorOf: null } : { ...d, disabled: false, mirrorOf: 'eDP-1' }
    )

    await client.applyDisplays(mirrored, externalOnly)

    const edpAutoIdx = events.indexOf('edp:auto')
    const settleIdx = events.indexOf('sleep:200', edpAutoIdx + 1)
    const firstMirrorIdx = events.indexOf('hdmi:mirror:1')
    const retrySleepIdx = events.indexOf('sleep:150', firstMirrorIdx + 1)
    const secondMirrorIdx = events.indexOf('hdmi:mirror:2')

    expect(edpAutoIdx).toBeGreaterThanOrEqual(0)
    expect(settleIdx).toBeGreaterThan(edpAutoIdx)
    expect(firstMirrorIdx).toBeGreaterThan(settleIdx)
    expect(retrySleepIdx).toBeGreaterThan(firstMirrorIdx)
    expect(secondMirrorIdx).toBeGreaterThan(retrySleepIdx)
  })
})
