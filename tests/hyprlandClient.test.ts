// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { HyprlandClient, parseHyprctlMonitorsJson } from '../electron/hyprland/client'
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
    const client = new HyprlandClient(runner)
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

    const client = new HyprlandClient(runner)
    const target: DisplayConfig[] = prevDisplays.map((d, i) => ({ ...d, disabled: i === 0 }))

    await expect(client.applyDisplays(target, prevDisplays)).rejects.toThrow('hyprctl eval failed')
    expect(executed.length).toBeGreaterThanOrEqual(4)
    expect(executed.slice(-2).some((s) => s.includes('output = "eDP-1"'))).toBe(true)
  })

  it('applyDisplays rejects non-ok hyprctl error outputs such as Couldn\'t or ERR', async () => {
    const runner = vi.fn(async () => "Couldn't evaluate lua chunk")
    const client = new HyprlandClient(runner)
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
    const client = new HyprlandClient(runner)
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
    const client = new HyprlandClient(runner)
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
})
