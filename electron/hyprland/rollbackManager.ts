import type { DisplayConfig } from '../../src/types/display'
import { validateAndNormalizeLayout } from './modeEngine'

export interface RollbackCallbacks {
  onTick: (secondsLeft: number) => void
  onRevert: (restored: DisplayConfig[]) => Promise<void>
}

export class RollbackManager {
  private readonly durationSeconds: number
  private timer: ReturnType<typeof setInterval> | null = null
  private secondsLeft = 0
  private previousSnapshot: DisplayConfig[] | null = null
  private callbacks: RollbackCallbacks | null = null
  private reverting = false

  constructor(durationSeconds = 15) {
    this.durationSeconds = durationSeconds
  }

  isPending(): boolean {
    return this.previousSnapshot !== null
  }

  getPreviousSnapshot(): DisplayConfig[] | null {
    return this.previousSnapshot ? this.previousSnapshot.map((d) => ({ ...d })) : null
  }

  begin(previousSnapshot: DisplayConfig[], callbacks: RollbackCallbacks): void {
    this.clearTimer()
    this.previousSnapshot = previousSnapshot.map((d) => ({
      ...d,
      availableModes: [...d.availableModes]
    }))
    this.callbacks = callbacks
    this.secondsLeft = this.durationSeconds
    callbacks.onTick(this.secondsLeft)

    this.timer = setInterval(() => {
      this.secondsLeft -= 1
      if (this.secondsLeft <= 0) {
        this.secondsLeft = 0
        this.callbacks?.onTick(0)
        void this.revert()
      } else {
        this.callbacks?.onTick(this.secondsLeft)
      }
    }, 1000)
  }

  confirm(): DisplayConfig[] | null {
    this.clearTimer()
    const snapshot = this.previousSnapshot
    this.previousSnapshot = null
    this.callbacks = null
    this.secondsLeft = 0
    return snapshot
  }

  async revert(stillConnectedNames?: string[]): Promise<DisplayConfig[] | null> {
    if (!this.previousSnapshot || this.reverting) {
      return null
    }
    this.reverting = true
    this.clearTimer()

    const rawSnapshot = this.previousSnapshot
    const cbs = this.callbacks
    this.previousSnapshot = null
    this.callbacks = null
    this.secondsLeft = 0

    try {
      const filtered = stillConnectedNames
        ? rawSnapshot.filter((d) => stillConnectedNames.includes(d.name))
        : rawSnapshot
      const normalized = validateAndNormalizeLayout(filtered).displays
      if (cbs) {
        await cbs.onRevert(normalized)
      }
      return normalized
    } finally {
      this.reverting = false
    }
  }

  async revertIfPending(stillConnectedNames?: string[]): Promise<DisplayConfig[] | null> {
    if (!this.isPending()) return null
    return this.revert(stillConnectedNames)
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
