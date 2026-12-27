import { describe, expect, it } from 'vitest'
import { MOCK_DISPLAYS, MOCK_PROFILES, MOCK_WALLPAPER } from '../src/lib/mockData'

describe('shared display types and mock fixtures', () => {
  it('provides realistic eDP-1 and Iiyama PL3480WQ displays with duplicate modes', () => {
    expect(MOCK_DISPLAYS).toHaveLength(2)
    const [edp, hdmi] = MOCK_DISPLAYS
    expect(edp.name).toBe('eDP-1')
    expect(edp.width).toBe(1920)
    expect(edp.height).toBe(1080)
    expect(hdmi.name).toBe('HDMI-A-1')
    expect(hdmi.width).toBe(3440)
    expect(hdmi.height).toBe(1440)
    expect(hdmi.serial).toBe('1222535100116')
    const dup1080 = hdmi.availableModes.filter((m) => m === '1920x1080@60.00Hz')
    expect(dup1080.length).toBeGreaterThanOrEqual(2)
  })

  it('provides default built-in profiles matching the spec', () => {
    expect(MOCK_PROFILES.map((p) => [p.name, p.mode])).toEqual([
      ['Bureau UWQHD', 'external'],
      ['Présentation Fac', 'mirror'],
      ['Double écran', 'extend']
    ])
    expect(MOCK_WALLPAPER.source).toBeDefined()
  })
})
