// @vitest-environment node
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  escapeLuaString,
  formatMonitorRuleLua,
  hasHyprlandMonitorsHook,
  HYPR_MONITORS_HOOK_LINE,
  installHyprlandMonitorsHook,
  selectMonitorOutputKey,
  serializeMonitorsLua,
  writeMonitorsLuaAtomic
} from '../electron/hyprland/luaWriter'
import type { DisplayConfig } from '../src/types/display'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hypr-proj-lua-'))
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

const hdmi: DisplayConfig = {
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

describe('luaWriter', () => {
  it('escapeLuaString escapes quotes, backslashes, and newlines', () => {
    expect(escapeLuaString('Dell "Pro"\\27\nLine\rEnd')).toBe('Dell \\"Pro\\"\\\\27\\nLine\\rEnd')
  })

  it('selectMonitorOutputKey uses desc:<description> for externals and connector name for eDP-*', () => {
    expect(selectMonitorOutputKey(edp)).toBe('eDP-1')
    expect(selectMonitorOutputKey(hdmi)).toBe('desc:Iiyama North America PL3480WQ 1222535100116')
    expect(selectMonitorOutputKey({ name: 'HDMI-A-2', description: '' })).toBe('HDMI-A-2')
  })

  it('formatMonitorRuleLua clears mirror explicitly when disabled is true and omits vrr/bitdepth/hdr', () => {
    const rule = formatMonitorRuleLua({
      ...hdmi,
      disabled: true,
      mirrorOf: 'eDP-1'
    })
    expect(rule).toContain('disabled = true')
    expect(rule).toContain('mirror = ""')
    expect(rule).not.toContain('mirror = "eDP-1"')
    expect(rule).not.toContain('vrr')
    expect(rule).not.toContain('bitdepth')
    expect(rule).not.toContain('hdr')
  })

  it('formatMonitorRuleLua emits explicit disabled = false and mirror = "" on active non-mirrored displays', () => {
    const rule = formatMonitorRuleLua(hdmi, { useConnectorName: true })
    expect(rule).toContain('disabled = false')
    expect(rule).toContain('mirror = ""')
  })

  it('formatMonitorRuleLua emits valid hl.monitor({...}) with position="auto" when mirrored and explicit position otherwise', () => {
    const mirroredRule = formatMonitorRuleLua(
      { ...hdmi, refreshRate: 119.88, transform: 1, scale: 1.25, mirrorOf: 'eDP-1' },
      { useConnectorName: true }
    )
    expect(mirroredRule).toContain('hl.monitor({')
    expect(mirroredRule).toContain('output = "HDMI-A-1"')
    expect(mirroredRule).toContain('mode = "3440x1440@119.88"')
    expect(mirroredRule).toContain('position = "auto"')
    expect(mirroredRule).toContain('scale = 1.25')
    expect(mirroredRule).toContain('transform = 1')
    expect(mirroredRule).toContain('mirror = "eDP-1"')

    const extendedRule = formatMonitorRuleLua(hdmi, { useConnectorName: true })
    expect(extendedRule).toContain('position = "1920x0"')

    const stagedRule = formatMonitorRuleLua(hdmi, {
      useConnectorName: true,
      positionOverride: '10000x0'
    })
    expect(stagedRule).toContain('position = "10000x0"')
  })

  it('serializeMonitorsLua always appends fallback rule output = "" with mode = "preferred"', () => {
    const lua = serializeMonitorsLua([edp, hdmi])
    expect(lua).toContain('output = "eDP-1"')
    expect(lua).toContain('output = "desc:Iiyama North America PL3480WQ 1222535100116"')
    expect(lua).toContain('output = ""')
    expect(lua).toContain('mode = "preferred"')
    expect(lua.indexOf('output = ""')).toBeGreaterThan(lua.indexOf('PL3480WQ'))
  })

  it('writeMonitorsLuaAtomic writes via temp file and leaves no .tmp file behind', async () => {
    const dir = await makeTempDir()
    const target = join(dir, 'monitors.lua')
    await writeMonitorsLuaAtomic(target, [edp, hdmi])
    const content = await readFile(target, 'utf-8')
    expect(content).toContain('hl.monitor({')
    const files = await readdir(dir)
    expect(files).toEqual(['monitors.lua'])
  })

  it('hasHyprlandMonitorsHook ignores commented lines and detects uncommented hook', async () => {
    const dir = await makeTempDir()
    const cfg = join(dir, 'hyprland.lua')
    await writeFile(cfg, `-- ${HYPR_MONITORS_HOOK_LINE}\n`, 'utf-8')
    expect(await hasHyprlandMonitorsHook(cfg)).toBe(false)

    await writeFile(cfg, `local x = 1\n${HYPR_MONITORS_HOOK_LINE}\n`, 'utf-8')
    expect(await hasHyprlandMonitorsHook(cfg)).toBe(true)
  })

  it('installHyprlandMonitorsHook creates timestamped backup, appends hook once, and is idempotent', async () => {
    const dir = await makeTempDir()
    const cfg = join(dir, 'hyprland.lua')
    await writeFile(cfg, 'hl.monitor({ output = "eDP-1", mode = "preferred" })\n', 'utf-8')

    const first = await installHyprlandMonitorsHook(cfg)
    expect(first.ok).toBe(true)
    expect(first.alreadyPresent).toBe(false)
    expect(first.backupPath).toBeTruthy()
    const updated = await readFile(cfg, 'utf-8')
    expect(updated).toContain('hl.monitor({ output = "eDP-1", mode = "preferred" })')
    expect(updated).toContain(HYPR_MONITORS_HOOK_LINE)

    const second = await installHyprlandMonitorsHook(cfg)
    expect(second.ok).toBe(true)
    expect(second.alreadyPresent).toBe(true)
    const afterSecond = await readFile(cfg, 'utf-8')
    expect(afterSecond.split(HYPR_MONITORS_HOOK_LINE).length - 1).toBe(1)
  })

  it('formatMonitorRuleLua rejects non-finite numeric fields safely', () => {
    expect(() =>
      formatMonitorRuleLua({ ...hdmi, scale: Number.NaN })
    ).toThrow(/invalide/i)
    expect(() =>
      formatMonitorRuleLua({ ...hdmi, width: -10 })
    ).toThrow(/invalide/i)
  })

  it('serializeMonitorsLua disables hardware cursors when an active display is mirrored', () => {
    const lua = serializeMonitorsLua([edp, { ...hdmi, mirrorOf: 'eDP-1' }])
    expect(lua).toContain('hl.config({ cursor = { no_hardware_cursors = 1 } })')
  })

  it('serializeMonitorsLua omits cursor config when no active display is mirrored', () => {
    const extendedLua = serializeMonitorsLua([edp, hdmi])
    expect(extendedLua).not.toContain('no_hardware_cursors')

    const disabledMirrorLua = serializeMonitorsLua([edp, { ...hdmi, disabled: true, mirrorOf: 'eDP-1' }])
    expect(disabledMirrorLua).not.toContain('no_hardware_cursors')
  })
})
