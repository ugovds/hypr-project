// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { detectWallpaper, parseSwwwQuery } from '../electron/wallpaper/detector'

describe('wallpaper detector', () => {
  it('parseSwwwQuery extracts image path from swww query output and returns null on empty/error', () => {
    const sample =
      ': eDP-1: 1920x1080, scale: 1, currently displaying: image: /home/ugovds/Images/wallpapers/the_great_wave_of_kanagawa_black_and_white.jpg\n'
    expect(parseSwwwQuery(sample)).toBe(
      '/home/ugovds/Images/wallpapers/the_great_wave_of_kanagawa_black_and_white.jpg'
    )
    expect(parseSwwwQuery('')).toBeNull()
    expect(parseSwwwQuery('error: no daemon running')).toBeNull()
  })

  it('detectWallpaper prefers swww query and encodes dataUrl with detected MIME', async () => {
    const info = await detectWallpaper({
      runCommand: async () => ': eDP-1: currently displaying: image: /tmp/wave.jpg',
      readFileBytes: async () => Buffer.from([1, 2, 3])
    })
    expect(info.source).toBe('swww')
    expect(info.path).toBe('/tmp/wave.jpg')
    expect(info.dataUrl).toBe(`data:image/jpeg;base64,${Buffer.from([1, 2, 3]).toString('base64')}`)
  })

  it('detectWallpaper falls back to .wallpaper_current when swww query fails', async () => {
    const info = await detectWallpaper({
      runCommand: async () => {
        throw new Error('swww missing')
      },
      fallbackPath: '/tmp/.wallpaper_current',
      readFileBytes: async (p) => {
        if (p !== '/tmp/.wallpaper_current') throw new Error('enoent')
        return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      }
    })
    expect(info.source).toBe('fallback')
    expect(info.path).toBe('/tmp/.wallpaper_current')
    expect(info.dataUrl?.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('detectWallpaper returns source=none when neither swww nor fallback exists', async () => {
    const info = await detectWallpaper({
      runCommand: async () => '',
      fallbackPath: '/tmp/missing',
      readFileBytes: async () => {
        throw new Error('ENOENT')
      }
    })
    expect(info).toEqual({ source: 'none', path: null, dataUrl: null })
  })
})
