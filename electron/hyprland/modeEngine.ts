import type { DisplayConfig, ProjectionMode, ResolutionGroup } from '../../src/types/display'

const MODE_PATTERN = /^(\d+)x(\d+)@(\d+(?:\.\d+)?)Hz$/i

function roundRefreshRate(hz: number): number {
  const nearestInt = Math.round(hz)
  if (Math.abs(hz - nearestInt) < 0.05) {
    return nearestInt
  }
  return Math.round(hz * 100) / 100
}

export function parseAvailableModes(rawModes: string[]): ResolutionGroup[] {
  const groups = new Map<string, ResolutionGroup>()

  for (const raw of rawModes) {
    const match = MODE_PATTERN.exec(raw.trim())
    if (!match) continue

    const width = Number.parseInt(match[1], 10)
    const height = Number.parseInt(match[2], 10)
    const hz = Number.parseFloat(match[3])
    if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(hz)) continue
    if (width <= 0 || height <= 0 || hz <= 0) continue

    const rounded = roundRefreshRate(hz)
    const key = `${width}x${height}`
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, {
        width,
        height,
        label: `${width}×${height}`,
        refreshRates: [rounded]
      })
      continue
    }

    const isDuplicate = existing.refreshRates.some((rate) => Math.abs(rate - rounded) < 0.05)
    if (!isDuplicate) {
      existing.refreshRates.push(rounded)
    }
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      refreshRates: [...group.refreshRates].sort((a, b) => b - a)
    }))
    .sort((a, b) => b.width * b.height - a.width * a.height || b.width - a.width)
}

export function isInternalOutput(name: string): boolean {
  return /^(eDP|LVDS|DSI)-/i.test(name.trim())
}

function cloneDisplays(displays: DisplayConfig[]): DisplayConfig[] {
  return displays.map((d) => ({ ...d, availableModes: [...d.availableModes] }))
}

function logicalSize(display: DisplayConfig): { w: number; h: number } {
  const scale = display.scale > 0 ? display.scale : 1
  const swapped = display.transform === 1 || display.transform === 3
  const rawW = swapped ? display.height : display.width
  const rawH = swapped ? display.width : display.height
  return { w: Math.round(rawW / scale), h: Math.round(rawH / scale) }
}

export function inferProjectionMode(displays: DisplayConfig[]): ProjectionMode {
  const active = displays.filter((d) => !d.disabled)
  if (active.length === 0) return 'pc'

  const hasMirror = active.some((d) => Boolean(d.mirrorOf))
  if (hasMirror) return 'mirror'

  if (active.length === 1) {
    return isInternalOutput(active[0].name) ? 'pc' : 'external'
  }

  return 'extend'
}

export function validateAndNormalizeLayout(input: DisplayConfig[]): {
  displays: DisplayConfig[]
  adjusted: boolean
  notice?: string
} {
  const displays = cloneDisplays(input)
  if (displays.length === 0) {
    return { displays, adjusted: false }
  }

  let adjusted = false
  const notices: string[] = []

  // Ensure at least one monitor remains active (never allow a total black screen)
  if (!displays.some((d) => !d.disabled)) {
    const fallback = displays.find((d) => isInternalOutput(d.name)) ?? displays[0]
    fallback.disabled = false
    fallback.mirrorOf = null
    adjusted = true
    notices.push('Il doit rester au moins un écran actif.')
  }

  const activeNames = new Set(displays.filter((d) => !d.disabled).map((d) => d.name))

  // Prevent mirror + disabled conflicts and clear dangling mirrorOf references
  for (const d of displays) {
    if (d.disabled && d.mirrorOf) {
      d.mirrorOf = null
      adjusted = true
    } else if (d.mirrorOf && (d.mirrorOf === d.name || !activeNames.has(d.mirrorOf))) {
      d.mirrorOf = null
      adjusted = true
    }
  }

  // Separate overlapping active non-mirrored displays so Hyprland never warns about overlap
  const nonMirroredActive = displays
    .filter((d) => !d.disabled && !d.mirrorOf)
    .sort((a, b) => a.x - b.x || a.y - b.y)

  for (let i = 0; i < nonMirroredActive.length; i += 1) {
    const a = nonMirroredActive[i]
    const sizeA = logicalSize(a)
    for (let j = i + 1; j < nonMirroredActive.length; j += 1) {
      const b = nonMirroredActive[j]
      const sizeB = logicalSize(b)
      const overlapsX = a.x < b.x + sizeB.w && b.x < a.x + sizeA.w
      const overlapsY = a.y < b.y + sizeB.h && b.y < a.y + sizeA.h
      if (overlapsX && overlapsY) {
        b.x = a.x + sizeA.w
        adjusted = true
      }
    }
  }

  return {
    displays,
    adjusted,
    notice: notices.length > 0 ? notices.join(' ') : undefined
  }
}

export function applyProjectionMode(
  input: DisplayConfig[],
  mode: ProjectionMode,
  opts?: { selectedExternalName?: string; mirrorSourceName?: string }
): { displays: DisplayConfig[]; notice?: string } {
  const displays = cloneDisplays(input)
  if (displays.length === 0) {
    return { displays }
  }

  const internals = displays.filter((d) => isInternalOutput(d.name))
  const externals = displays.filter((d) => !isInternalOutput(d.name))

  if (mode === 'pc') {
    if (internals.length === 0) {
      return {
        displays: validateAndNormalizeLayout(displays).displays,
        notice: 'Aucun écran intégré détecté.'
      }
    }
    const primary = internals[0]
    for (const d of displays) {
      if (d.name === primary.name) {
        d.disabled = false
        d.mirrorOf = null
        d.x = 0
        d.y = 0
      } else {
        d.disabled = true
        d.mirrorOf = null
      }
    }
    return { displays }
  }

  if (mode === 'external') {
    if (externals.length === 0) {
      const normalized = validateAndNormalizeLayout(
        displays.map((d, i) => ({ ...d, disabled: i !== 0, mirrorOf: null, x: 0, y: 0 }))
      )
      return {
        displays: normalized.displays,
        notice: 'Aucun écran externe détecté — écran intégré conservé actif.'
      }
    }
    const chosen =
      externals.find((d) => d.name === opts?.selectedExternalName) ??
      externals.find((d) => !d.disabled) ??
      externals[0]

    for (const d of displays) {
      if (d.name === chosen.name) {
        d.disabled = false
        d.mirrorOf = null
        d.x = 0
        d.y = 0
      } else {
        d.disabled = true
        d.mirrorOf = null
      }
    }
    return { displays }
  }

  if (mode === 'mirror') {
    const source =
      displays.find((d) => d.name === opts?.mirrorSourceName) ??
      internals[0] ??
      displays.find((d) => !d.disabled) ??
      displays[0]

    for (const d of displays) {
      d.disabled = false
      d.x = 0
      d.y = 0
      if (d.name === source.name) {
        d.mirrorOf = null
      } else {
        d.mirrorOf = source.name
      }
    }
    return { displays }
  }

  // mode === 'extend'
  const ordered = [...internals, ...externals]
  const maxHeight = Math.max(...ordered.map((d) => logicalSize(d).h))
  let cursorX = 0
  for (const d of ordered) {
    d.disabled = false
    d.mirrorOf = null
    const sz = logicalSize(d)
    d.x = cursorX
    d.y = Math.max(0, Math.round((maxHeight - sz.h) / 2))
    cursorX += sz.w
  }
  return { displays }
}

export function computeSnappedPosition(
  moving: DisplayConfig,
  targetX: number,
  targetY: number,
  others: DisplayConfig[],
  snapThreshold = 24
): { x: number; y: number } {
  const movingSize = logicalSize(moving)
  let bestX = Math.round(targetX)
  let bestY = Math.round(targetY)
  let bestDx = snapThreshold + 1
  let bestDy = snapThreshold + 1

  for (const other of others) {
    if (other.name === moving.name || other.disabled) continue
    const oSize = logicalSize(other)

    const xCandidates = [
      other.x + oSize.w, // snap moving left edge to other right edge
      other.x - movingSize.w, // snap moving right edge to other left edge
      other.x, // align left edges
      other.x + oSize.w - movingSize.w // align right edges
    ]
    for (const cand of xCandidates) {
      const dist = Math.abs(targetX - cand)
      if (dist <= snapThreshold && dist < bestDx) {
        bestDx = dist
        bestX = Math.round(cand)
      }
    }

    const yCandidates = [
      other.y, // align tops
      other.y + oSize.h - movingSize.h, // align bottoms
      other.y + Math.round((oSize.h - movingSize.h) / 2), // align centers
      other.y + oSize.h, // stack below
      other.y - movingSize.h // stack above
    ]
    for (const cand of yCandidates) {
      const dist = Math.abs(targetY - cand)
      if (dist <= snapThreshold && dist < bestDy) {
        bestDy = dist
        bestY = Math.round(cand)
      }
    }
  }

  return { x: bestX, y: bestY }
}

export function orderApplyOperations(displays: DisplayConfig[]): {
  enableFirst: DisplayConfig[]
  disableLast: DisplayConfig[]
} {
  const enableFirst: DisplayConfig[] = []
  const disableLast: DisplayConfig[] = []

  for (const d of displays) {
    if (d.disabled) {
      disableLast.push(d)
    } else {
      enableFirst.push(d)
    }
  }

  // Apply mirror sources before followers inside enableFirst
  enableFirst.sort((a, b) => Number(Boolean(a.mirrorOf)) - Number(Boolean(b.mirrorOf)))
  return { enableFirst, disableLast }
}

export function reconcileHotplug(
  draft: DisplayConfig[],
  live: DisplayConfig[]
): { displays: DisplayConfig[]; changed: boolean; notice?: string } {
  const draftByName = new Map(draft.map((d) => [d.name, d]))
  const liveNames = new Set(live.map((d) => d.name))
  const removed = draft.filter((d) => !liveNames.has(d.name))
  const added = live.filter((d) => !draftByName.has(d.name))
  const changed = removed.length > 0 || added.length > 0

  const merged: DisplayConfig[] = live.map((l) => {
    const prev = draftByName.get(l.name)
    if (!prev) {
      return { ...l, availableModes: [...l.availableModes] }
    }
    const sameHardware =
      (!prev.description || !l.description || prev.description === l.description) &&
      (!prev.serial || !l.serial || prev.serial === l.serial)
    if (!sameHardware) {
      return { ...l, availableModes: [...l.availableModes] }
    }
    return {
      ...l,
      width: prev.width,
      height: prev.height,
      refreshRate: prev.refreshRate,
      x: prev.x,
      y: prev.y,
      scale: prev.scale,
      transform: prev.transform,
      disabled: prev.disabled,
      mirrorOf: prev.mirrorOf,
      availableModes: [...l.availableModes]
    }
  })

  const normalized = validateAndNormalizeLayout(merged)
  const notices: string[] = []
  if (added.length > 0) {
    notices.push(`Nouvel écran détecté : ${added.map((d) => d.name).join(', ')}.`)
  }
  if (removed.length > 0) {
    notices.push(`Écran débranché : ${removed.map((d) => d.name).join(', ')}.`)
  }
  if (normalized.notice) {
    notices.push(normalized.notice)
  }

  return {
    displays: normalized.displays,
    changed: changed || normalized.adjusted,
    notice: notices.length > 0 ? notices.join(' ') : undefined
  }
}
