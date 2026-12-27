// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RollbackManager } from '../electron/hyprland/rollbackManager'
import type { DisplayConfig } from '../src/types/display'

const edp: DisplayConfig = {
  name: 'eDP-1',
  description: 'Panel',
  make: 'Najing',
  model: '0x0057',
  serial: '',
  width: 1920,
  height: 1080,
  refreshRate: 60,
  x: 0,
  y: 0,
  scale: 1,
  transform: 0,
  disabled: false,
  mirrorOf: null,
  availableModes: ['1920x1080@60.00Hz'],
  focused: true
}

const hdmi: DisplayConfig = {
  name: 'HDMI-A-1',
  description: 'Iiyama PL3480WQ',
  make: 'Iiyama',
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

afterEach(() => {
  vi.useRealTimers()
})

describe('RollbackManager', () => {
  it('counts down 15 -> 0 using fake timers and invokes onRevert automatically', async () => {
    vi.useFakeTimers()
    const ticks: number[] = []
    const onRevert = vi.fn(async () => {})
    const mgr = new RollbackManager(15)

    mgr.begin([edp, hdmi], {
      onTick: (s) => ticks.push(s),
      onRevert
    })
    expect(mgr.isPending()).toBe(true)
    expect(ticks[0]).toBe(15)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(mgr.isPending()).toBe(false)
    expect(onRevert).toHaveBeenCalledTimes(1)
    expect(ticks.at(-1)).toBe(0)
  })

  it('confirm cancels timer so onRevert is never called', async () => {
    vi.useFakeTimers()
    const onRevert = vi.fn(async () => {})
    const mgr = new RollbackManager(15)
    mgr.begin([edp, hdmi], { onTick: () => {}, onRevert })

    const prev = mgr.confirm()
    expect(prev).toHaveLength(2)
    expect(mgr.isPending()).toBe(false)

    await vi.advanceTimersByTimeAsync(20_000)
    expect(onRevert).not.toHaveBeenCalled()
  })

  it('revert filters out disconnected monitors and ensures at least 1 remains active', async () => {
    const onRevert = vi.fn(async () => {})
    const mgr = new RollbackManager(15)
    mgr.begin([{ ...edp, disabled: true }, hdmi], { onTick: () => {}, onRevert })

    const restored = await mgr.revert(['eDP-1'])
    expect(restored).toHaveLength(1)
    expect(restored![0].name).toBe('eDP-1')
    expect(restored![0].disabled).toBe(false)
    expect(onRevert).toHaveBeenCalledTimes(1)
  })

  it('revertIfPending reverts immediately when pending and is a no-op otherwise', async () => {
    const onRevert = vi.fn(async () => {})
    const mgr = new RollbackManager(15)

    expect(await mgr.revertIfPending()).toBeNull()
    expect(onRevert).not.toHaveBeenCalled()

    mgr.begin([edp, hdmi], { onTick: () => {}, onRevert })
    const restored = await mgr.revertIfPending()
    expect(restored).toHaveLength(2)
    expect(onRevert).toHaveBeenCalledTimes(1)
    expect(mgr.isPending()).toBe(false)
  })

  it('keeps isPending true and awaits in-flight onRevert in revertIfPending', async () => {
    let resolveRevert!: () => void
    const revertGate = new Promise<void>((res) => {
      resolveRevert = res
    })
    const onRevert = vi.fn(async () => {
      await revertGate
    })
    const mgr = new RollbackManager(15)
    mgr.begin([edp, hdmi], { onTick: () => {}, onRevert })

    const first = mgr.revert()
    expect(mgr.isPending()).toBe(true)

    let secondDone = false
    const second = mgr.revertIfPending().then((r) => {
      secondDone = true
      return r
    })
    await Promise.resolve()
    expect(secondDone).toBe(false)

    resolveRevert()
    await Promise.all([first, second])
    expect(secondDone).toBe(true)
    expect(mgr.isPending()).toBe(false)
  })
})
