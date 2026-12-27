import { describe, expect, it } from 'vitest'
import {
  applyProjectionMode,
  computeSnappedPosition,
  inferProjectionMode,
  isInternalOutput,
  orderApplyOperations,
  parseAvailableModes,
  reconcileHotplug,
  validateAndNormalizeLayout
} from '../electron/hyprland/modeEngine'
import type { DisplayConfig } from '../src/types/display'

function makeEdp(overrides: Partial<DisplayConfig> = {}): DisplayConfig {
  return {
    name: 'eDP-1',
    description: 'Najing CEC Panda FPD Technology CO. ltd 0x0057',
    make: 'Najing',
    model: '0x0057',
    serial: '',
    width: 1920,
    height: 1080,
    refreshRate: 60,
    x: 0,
    y: 180,
    scale: 1,
    transform: 0,
    disabled: false,
    mirrorOf: null,
    availableModes: ['1920x1080@60.00Hz', '1920x1080@47.99Hz'],
    focused: true,
    ...overrides
  }
}

function makeHdmi(overrides: Partial<DisplayConfig> = {}): DisplayConfig {
  return {
    name: 'HDMI-A-1',
    description: 'Iiyama North America PL3480WQ 1222535100116',
    make: 'Iiyama North America',
    model: 'PL3480WQ',
    serial: '1222535100116',
    width: 3440,
    height: 1440,
    refreshRate: 60,
    x: 1920,
    y: 0,
    scale: 1,
    transform: 0,
    disabled: false,
    mirrorOf: null,
    availableModes: [
      '3440x1440@60.00Hz',
      '2560x1440@120.00Hz',
      '1920x1080@120.00Hz',
      '1920x1080@119.88Hz',
      '1920x1080@60.00Hz',
      '1920x1080@60.00Hz',
      '1920x1080@59.97Hz',
      'bad-mode',
      '1280x720@60.00Hz'
    ],
    focused: false,
    ...overrides
  }
}

describe('modeEngine', () => {
  it('deduplicates modes within 0.05Hz, drops malformed strings, sorts pixels and Hz desc', () => {
    const groups = parseAvailableModes(makeHdmi().availableModes)
    expect(groups.map((g) => g.label)).toEqual([
      '3440×1440',
      '2560×1440',
      '1920×1080',
      '1280×720'
    ])
    const fhd = groups.find((g) => g.label === '1920×1080')!
    expect(fhd.refreshRates).toEqual([120, 119.88, 60])
  })

  it('detects internal laptop panels', () => {
    expect(isInternalOutput('eDP-1')).toBe(true)
    expect(isInternalOutput('LVDS-1')).toBe(true)
    expect(isInternalOutput('HDMI-A-1')).toBe(false)
    expect(isInternalOutput('DP-2')).toBe(false)
  })

  it('infers projection mode from active/mirror topology', () => {
    expect(inferProjectionMode([makeEdp(), makeHdmi()])).toBe('extend')
    expect(inferProjectionMode([makeEdp(), makeHdmi({ mirrorOf: 'eDP-1' })])).toBe('mirror')
    expect(inferProjectionMode([makeEdp({ disabled: true }), makeHdmi({ x: 0, y: 0 })])).toBe('external')
    expect(inferProjectionMode([makeEdp({ x: 0, y: 0 }), makeHdmi({ disabled: true })])).toBe('pc')
  })

  it('applyProjectionMode("external") turns off eDP-1 and centers HDMI-A-1 at 0,0', () => {
    const { displays } = applyProjectionMode([makeEdp(), makeHdmi()], 'external')
    expect(displays.find((d) => d.name === 'eDP-1')?.disabled).toBe(true)
    const hdmi = displays.find((d) => d.name === 'HDMI-A-1')!
    expect(hdmi.disabled).toBe(false)
    expect(hdmi.x).toBe(0)
    expect(hdmi.y).toBe(0)
    expect(hdmi.mirrorOf).toBeNull()
  })

  it('applyProjectionMode("external") with 2 externals keeps only selectedExternalName active', () => {
    const dp = makeHdmi({ name: 'DP-1', description: 'Dell U2723QE', serial: '999' })
    const { displays } = applyProjectionMode([makeEdp(), makeHdmi(), dp], 'external', {
      selectedExternalName: 'DP-1'
    })
    expect(displays.find((d) => d.name === 'eDP-1')?.disabled).toBe(true)
    expect(displays.find((d) => d.name === 'HDMI-A-1')?.disabled).toBe(true)
    expect(displays.find((d) => d.name === 'DP-1')?.disabled).toBe(false)
  })

  it('applyProjectionMode("external") when only eDP-1 exists keeps eDP-1 active with French notice', () => {
    const { displays, notice } = applyProjectionMode([makeEdp()], 'external')
    expect(displays[0].disabled).toBe(false)
    expect(notice).toMatch(/externe/i)
  })

  it('applyProjectionMode("mirror") defaults mirrorSource to eDP-1 and never disables follower', () => {
    const { displays } = applyProjectionMode(
      [makeEdp(), makeHdmi({ disabled: true })],
      'mirror'
    )
    const edp = displays.find((d) => d.name === 'eDP-1')!
    const hdmi = displays.find((d) => d.name === 'HDMI-A-1')!
    expect(edp.disabled).toBe(false)
    expect(edp.mirrorOf).toBeNull()
    expect(hdmi.disabled).toBe(false)
    expect(hdmi.mirrorOf).toBe('eDP-1')
  })

  it('applyProjectionMode("mirror") without eDP-* uses first active display as source', () => {
    const d1 = makeHdmi({ name: 'DP-1', description: 'Mon A', disabled: false, focused: true })
    const d2 = makeHdmi({ name: 'HDMI-A-1', description: 'Mon B', disabled: false, focused: false })
    const { displays } = applyProjectionMode([d1, d2], 'mirror')
    expect(displays.find((d) => d.name === 'DP-1')?.mirrorOf).toBeNull()
    expect(displays.find((d) => d.name === 'HDMI-A-1')?.mirrorOf).toBe('DP-1')
  })

  it('validateAndNormalizeLayout refuses disabling sole active monitor and clears dangling mirrorOf', () => {
    const sole = validateAndNormalizeLayout([
      makeEdp({ disabled: true }),
      makeHdmi({ disabled: true, mirrorOf: 'eDP-1' })
    ])
    expect(sole.adjusted).toBe(true)
    expect(sole.displays.some((d) => !d.disabled)).toBe(true)
    expect(sole.notice).toMatch(/au moins un écran/i)

    const dangling = validateAndNormalizeLayout([
      makeEdp({ disabled: true }),
      makeHdmi({ disabled: false, mirrorOf: 'eDP-1' })
    ])
    expect(dangling.adjusted).toBe(true)
    expect(dangling.displays.find((d) => d.name === 'HDMI-A-1')?.mirrorOf).toBeNull()
  })

  it('computeSnappedPosition snaps within 24px logical threshold to neighbor edges', () => {
    const edp = makeEdp({ x: 0, y: 0, width: 1920, height: 1080, scale: 1 })
    const hdmi = makeHdmi({ x: 1938, y: 12, width: 3440, height: 1440, scale: 1 })
    const snapped = computeSnappedPosition(hdmi, 1938, 12, [edp], 24)
    expect(snapped).toEqual({ x: 1920, y: 0 })
  })

  it('orderApplyOperations places enabled/mirror displays before disabled outputs', () => {
    const { enableFirst, disableLast } = orderApplyOperations([
      makeEdp({ disabled: true }),
      makeHdmi({ disabled: false })
    ])
    expect(enableFirst.map((d) => d.name)).toEqual(['HDMI-A-1'])
    expect(disableLast.map((d) => d.name)).toEqual(['eDP-1'])
  })

  it('reconcileHotplug preserves draft edits on still-connected outputs and clears mirrorOf if source disconnected', () => {
    const draft = [
      makeEdp({ width: 1920, height: 1080, scale: 1.25 }),
      makeHdmi({ mirrorOf: 'eDP-1', refreshRate: 120 })
    ]
    const live = [makeHdmi({ refreshRate: 60, mirrorOf: null })]
    const result = reconcileHotplug(draft, live)
    expect(result.changed).toBe(true)
    expect(result.displays).toHaveLength(1)
    expect(result.displays[0].refreshRate).toBe(120)
    expect(result.displays[0].mirrorOf).toBeNull()
    expect(result.displays[0].disabled).toBe(false)
  })

  it('validateAndNormalizeLayout separates overlapping active non-mirrored displays', () => {
    const res = validateAndNormalizeLayout([
      makeEdp({ x: 0, y: 0, width: 1920, height: 1080, scale: 1 }),
      makeHdmi({ x: 1500, y: 0, width: 3440, height: 1440, scale: 1 })
    ])
    expect(res.adjusted).toBe(true)
    const edp = res.displays.find((d) => d.name === 'eDP-1')!
    const hdmi = res.displays.find((d) => d.name === 'HDMI-A-1')!
    expect(hdmi.x).toBeGreaterThanOrEqual(edp.x + edp.width)
  })
})
