// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildProfileFromDisplays,
  createDefaultProfiles,
  deleteProfile,
  loadProfiles,
  resolveProfileForMonitors,
  saveProfile
} from '../electron/profiles/store'
import type { DisplayConfig } from '../src/types/display'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hypr-proj-prof-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

const edp: DisplayConfig = {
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
  availableModes: ['1920x1080@60.00Hz'],
  focused: true
}

const iiyama: DisplayConfig = {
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
  availableModes: ['3440x1440@60.00Hz'],
  focused: false
}

const projector: DisplayConfig = {
  name: 'HDMI-A-1',
  description: 'Epson PJ-400 888999',
  make: 'Epson',
  model: 'PJ-400',
  serial: '888999',
  width: 1920,
  height: 1080,
  refreshRate: 60,
  x: 1920,
  y: 0,
  scale: 1,
  transform: 0,
  disabled: false,
  mirrorOf: null,
  availableModes: ['1920x1080@60.00Hz'],
  focused: false
}

describe('profiles store and matcher', () => {
  it('loadProfiles seeds default profiles when file does not exist or is invalid JSON', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'profiles.json')

    const missing = await loadProfiles(path)
    expect(missing).toEqual(createDefaultProfiles())

    await writeFile(path, '{broken json', 'utf-8')
    const corrupted = await loadProfiles(path)
    expect(corrupted).toHaveLength(3)
  })

  it('saveProfile creates or updates profile atomically and persists across loadProfiles', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'profiles.json')
    const custom = buildProfileFromDisplays('Mon Setup', 'extend', [edp, iiyama], 'custom-1')

    const afterAdd = await saveProfile(path, custom)
    expect(afterAdd.some((p) => p.id === 'custom-1')).toBe(true)

    const reloaded = await loadProfiles(path)
    expect(reloaded.find((p) => p.id === 'custom-1')?.name).toBe('Mon Setup')

    const updated = { ...custom, name: 'Mon Setup Pro' }
    await saveProfile(path, updated)
    const raw = await readFile(path, 'utf-8')
    expect(raw).toContain('Mon Setup Pro')
  })

  it('deleteProfile removes target profile and ignores unknown id', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'profiles.json')
    const custom = buildProfileFromDisplays('Temp', 'pc', [edp], 'temp-id')
    await saveProfile(path, custom)

    const afterUnknown = await deleteProfile(path, 'does-not-exist')
    expect(afterUnknown.some((p) => p.id === 'temp-id')).toBe(true)

    const afterDelete = await deleteProfile(path, 'temp-id')
    expect(afterDelete.some((p) => p.id === 'temp-id')).toBe(false)
  })

  it('resolveProfileForMonitors matches Iiyama by description+serial and ignores unrelated projector on HDMI-A-1', () => {
    const uwqhdProfile = createDefaultProfiles().find((p) => p.name === 'Bureau UWQHD')!
    const withProjector = resolveProfileForMonitors(uwqhdProfile, [edp, projector])

    expect(withProjector.missingCount).toBe(1)
    expect(withProjector.notice).toMatch(/non détecté|absent/i)
    const liveProj = withProjector.displays.find((d) => d.name === 'HDMI-A-1')!
    expect(liveProj.width).toBe(1920)
    expect(liveProj.height).toBe(1080)
    expect(withProjector.displays.some((d) => !d.disabled)).toBe(true)
  })

  it('resolveProfileForMonitors keeps at least 1 display active when saved active external monitor is unplugged', () => {
    const uwqhdProfile = createDefaultProfiles().find((p) => p.name === 'Bureau UWQHD')!
    const onlyEdp = resolveProfileForMonitors(uwqhdProfile, [edp])

    expect(onlyEdp.missingCount).toBe(1)
    expect(onlyEdp.displays[0].name).toBe('eDP-1')
    expect(onlyEdp.displays[0].disabled).toBe(false)
  })

  it('resolveProfileForMonitors rejects description match when both serials are non-empty and differ', () => {
    const otherIiyama: DisplayConfig = {
      ...iiyama,
      description: 'Iiyama North America PL3480WQ',
      serial: '999999',
      width: 2560,
      height: 1440
    }
    const profile = {
      id: 'serial-check',
      name: 'Serial Test',
      mode: 'extend' as const,
      displays: [
        {
          matchDescription: 'Iiyama North America PL3480WQ',
          matchSerial: '1222535100116',
          fallbackName: 'HDMI-A-1',
          width: 3440,
          height: 1440,
          refreshRate: 60,
          x: 0,
          y: 0,
          scale: 1,
          transform: 0 as const,
          disabled: false,
          mirrorOf: null
        }
      ]
    }
    const res = resolveProfileForMonitors(profile, [edp, otherIiyama])
    expect(res.matchedCount).toBe(0)
    expect(res.displays.find((d) => d.name === 'HDMI-A-1')?.width).toBe(2560)
  })

  it('resolveProfileForMonitors clears mirrorOf when saved mirror source is missing', () => {
    const profile = {
      id: 'mirror-missing',
      name: 'Mirror Missing',
      mode: 'mirror' as const,
      displays: [
        {
          matchDescription: 'Missing Source',
          matchSerial: 'AAA',
          fallbackName: 'HDMI-A-1',
          width: 1920,
          height: 1080,
          refreshRate: 60,
          x: 0,
          y: 0,
          scale: 1,
          transform: 0 as const,
          disabled: false,
          mirrorOf: null
        },
        {
          matchDescription: edp.description,
          fallbackName: 'eDP-1',
          width: 1920,
          height: 1080,
          refreshRate: 60,
          x: 0,
          y: 0,
          scale: 1,
          transform: 0 as const,
          disabled: false,
          mirrorOf: 'HDMI-A-1'
        }
      ]
    }
    const res = resolveProfileForMonitors(profile, [edp, projector])
    expect(res.displays.find((d) => d.name === 'eDP-1')?.mirrorOf).toBeNull()
  })

  it('loadProfiles filters out malformed profile records missing numeric display fields', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'profiles.json')
    await writeFile(
      path,
      JSON.stringify([
        {
          id: 'bad',
          name: 'Broken',
          mode: 'pc',
          displays: [{ fallbackName: 'eDP-1', width: 'oops', height: 1080, refreshRate: 60, scale: null }]
        }
      ]),
      'utf-8'
    )
    const loaded = await loadProfiles(path)
    expect(loaded.some((p) => p.id === 'bad')).toBe(false)
    expect(loaded).toHaveLength(3)
  })
})
