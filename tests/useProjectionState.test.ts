import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useProjectionState } from '../src/hooks/useProjectionState'
import { MOCK_DISPLAYS, MOCK_PROFILES, MOCK_WALLPAPER } from '../src/lib/mockData'
import type { DisplayConfig, HyprProjectApi, SavedProfile } from '../src/types/display'

function createFakeApi() {
  let displays: DisplayConfig[] = MOCK_DISPLAYS.map((d) => ({ ...d, availableModes: [...d.availableModes] }))
  let profiles: SavedProfile[] = MOCK_PROFILES.map((p) => ({ ...p, displays: p.displays.map((r) => ({ ...r })) }))

  const listeners = {
    monitors: new Set<(d: DisplayConfig[]) => void>(),
    tick: new Set<(s: number) => void>(),
    reverted: new Set<(d: DisplayConfig[]) => void>()
  }

  const api: HyprProjectApi = {
    isMock: false,
    getDisplays: vi.fn(async () => displays),
    getWallpaper: vi.fn(async () => MOCK_WALLPAPER),
    getProfiles: vi.fn(async () => profiles),
    saveProfile: vi.fn(async (p: SavedProfile) => {
      const idx = profiles.findIndex((x) => x.id === p.id)
      profiles = idx >= 0 ? profiles.map((x, i) => (i === idx ? p : x)) : [...profiles, p]
      return profiles
    }),
    deleteProfile: vi.fn(async (id: string) => {
      profiles = profiles.filter((x) => x.id !== id)
      return profiles
    }),
    applyLayout: vi.fn(async () => ({ ok: true, rollbackSeconds: 15, pendingConfirm: true })),
    confirmLayout: vi.fn(async () => ({ ok: true, hookNeeded: true })),
    revertLayout: vi.fn(async () => displays),
    getHookStatus: vi.fn(async () => ({
      hooked: false,
      hyprlandLuaPath: '/tmp/hyprland.lua',
      monitorsLuaPath: '/tmp/monitors.lua'
    })),
    installHyprlandHook: vi.fn(async () => ({ ok: true, backupPath: '/tmp/hyprland.lua.backup' })),
    onMonitorsChanged: (cb) => {
      listeners.monitors.add(cb)
      return () => listeners.monitors.delete(cb)
    },
    onRollbackTick: (cb) => {
      listeners.tick.add(cb)
      return () => listeners.tick.delete(cb)
    },
    onRollbackCompleted: (cb) => {
      listeners.reverted.add(cb)
      return () => listeners.reverted.delete(cb)
    }
  }

  return { api, listeners, setLive: (next: DisplayConfig[]) => (displays = next) }
}

describe('useProjectionState', () => {
  it('changing mode updates draft and dirty without calling api.applyLayout (draft-first)', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => {
      result.current.setMode('external')
    })

    expect(result.current.mode).toBe('external')
    expect(result.current.dirty).toBe(true)
    expect(result.current.draft.find((d) => d.name === 'eDP-1')?.disabled).toBe(true)
    expect(api.applyLayout).not.toHaveBeenCalled()
  })

  it('applyDraft calls api.applyLayout(draft) and sets rollbackSeconds', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => result.current.setMode('external'))
    await act(async () => {
      await result.current.applyDraft()
    })

    expect(api.applyLayout).toHaveBeenCalledTimes(1)
    expect(result.current.rollbackSeconds).toBe(15)
  })

  it('togglePower on sole active display keeps it enabled and sets a French notice', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => result.current.setMode('pc'))
    act(() => result.current.togglePower('eDP-1'))

    expect(result.current.draft.find((d) => d.name === 'eDP-1')?.disabled).toBe(false)
    expect(result.current.notice).toMatch(/au moins un écran/i)
  })

  it('saveCurrentAsProfile persists the current draft (not live state)', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => {
      result.current.setMode('external')
      result.current.selectDisplay('HDMI-A-1')
      result.current.setScale('HDMI-A-1', 1.25)
    })

    await act(async () => {
      await result.current.saveCurrentAsProfile('Mon Profil UWQHD')
    })

    expect(api.saveProfile).toHaveBeenCalledTimes(1)
    const savedArg = vi.mocked(api.saveProfile).mock.calls[0][0]
    expect(savedArg.name).toBe('Mon Profil UWQHD')
    expect(savedArg.mode).toBe('external')
    expect(savedArg.displays.find((d) => d.fallbackName === 'HDMI-A-1')?.scale).toBe(1.25)
  })

  it('confirmApply calls api.confirmLayout and flips hookNeeded when reported', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => result.current.setMode('mirror'))
    await act(async () => {
      await result.current.applyDraft()
    })
    await act(async () => {
      await result.current.confirmApply()
    })

    expect(api.confirmLayout).toHaveBeenCalledTimes(1)
    expect(result.current.hookNeeded).toBe(true)
    expect(result.current.rollbackSeconds).toBe(0)
    expect(result.current.dirty).toBe(false)
  })

  it('revertApply restores api.revertLayout result into draft', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => result.current.setMode('external'))
    await act(async () => {
      await result.current.applyDraft()
    })
    await act(async () => {
      await result.current.revertApply()
    })

    expect(api.revertLayout).toHaveBeenCalledTimes(1)
    expect(result.current.draft.find((d) => d.name === 'eDP-1')?.disabled).toBe(false)
    expect(result.current.rollbackSeconds).toBe(0)
  })

  it('swapExtendOrder swaps X coordinates cleanly in extend mode', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => result.current.swapExtendOrder())
    const edp = result.current.draft.find((d) => d.name === 'eDP-1')!
    const hdmi = result.current.draft.find((d) => d.name === 'HDMI-A-1')!
    expect(hdmi.x).toBe(0)
    expect(edp.x).toBeGreaterThan(0)
  })

  it('swapExtendOrder followed by setScale in same act preserves swapped X order', async () => {
    const { api } = createFakeApi()
    const { result } = renderHook(() => useProjectionState(api))
    await waitFor(() => expect(result.current.draft).toHaveLength(2))

    act(() => {
      result.current.swapExtendOrder()
      result.current.setScale('HDMI-A-1', 1.25)
    })
    const hdmi = result.current.draft.find((d) => d.name === 'HDMI-A-1')!
    const edp = result.current.draft.find((d) => d.name === 'eDP-1')!
    expect(hdmi.x).toBe(0)
    expect(hdmi.scale).toBe(1.25)
    expect(edp.x).toBeGreaterThan(0)
  })
})
