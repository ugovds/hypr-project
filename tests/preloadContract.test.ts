import { beforeEach, describe, expect, it, vi } from 'vitest'

const exposed: Record<string, unknown> = {}
const invokeMock = vi.fn(async () => ({}))
const onMock = vi.fn()
const removeListenerMock = vi.fn()

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, api: unknown) => {
      exposed[key] = api
    }
  },
  ipcRenderer: {
    invoke: invokeMock,
    on: onMock,
    removeListener: removeListenerMock
  }
}))

describe('preload contract', () => {
  beforeEach(() => {
    invokeMock.mockClear()
    onMock.mockClear()
    removeListenerMock.mockClear()
    for (const k of Object.keys(exposed)) delete exposed[k]
    vi.resetModules()
  })

  it('exposes full HyprProjectApi on window.hyprProject with exact IPC channels', async () => {
    await import('../electron/preload')
    const api = exposed.hyprProject as Record<string, (...args: unknown[]) => unknown>
    expect(api).toBeDefined()
    expect(api.isMock).toBe(false)

    await api.getDisplays()
    expect(invokeMock).toHaveBeenCalledWith('displays:get')

    await api.getWallpaper()
    expect(invokeMock).toHaveBeenCalledWith('wallpaper:get')

    await api.getProfiles()
    expect(invokeMock).toHaveBeenCalledWith('profiles:get')

    await api.saveProfile({ id: 'p1', name: 'Test', mode: 'pc', displays: [] })
    expect(invokeMock).toHaveBeenCalledWith('profiles:save', {
      id: 'p1',
      name: 'Test',
      mode: 'pc',
      displays: []
    })

    await api.deleteProfile('p1')
    expect(invokeMock).toHaveBeenCalledWith('profiles:delete', 'p1')

    await api.applyLayout([])
    expect(invokeMock).toHaveBeenCalledWith('displays:apply', [])

    await api.confirmLayout()
    expect(invokeMock).toHaveBeenCalledWith('displays:confirm')

    await api.revertLayout()
    expect(invokeMock).toHaveBeenCalledWith('displays:revert')

    await api.getHookStatus()
    expect(invokeMock).toHaveBeenCalledWith('hook:status')

    await api.installHyprlandHook()
    expect(invokeMock).toHaveBeenCalledWith('hook:install')

    const unsub1 = api.onMonitorsChanged(() => {}) as () => void
    const unsub2 = api.onRollbackTick(() => {}) as () => void
    const unsub3 = api.onRollbackCompleted(() => {}) as () => void
    expect(onMock.mock.calls.map((c) => c[0])).toEqual([
      'monitors:changed',
      'rollback:tick',
      'rollback:completed'
    ])
    unsub1()
    unsub2()
    unsub3()
    expect(removeListenerMock).toHaveBeenCalledTimes(3)
  })
})
