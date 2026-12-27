import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  applyProjectionMode,
  computeSnappedPosition,
  inferProjectionMode,
  isInternalOutput,
  parseAvailableModes,
  reconcileHotplug,
  validateAndNormalizeLayout
} from '../../electron/hyprland/modeEngine'
import { MOCK_DISPLAYS, MOCK_PROFILES, MOCK_WALLPAPER } from '../lib/mockData'
import { buildProfileFromDisplays, resolveProfileForMonitors } from '../lib/profileMatcher'
import type {
  DisplayConfig,
  HyprProjectApi,
  MonitorTransform,
  ProjectionMode,
  SavedProfile,
  WallpaperInfo
} from '../types/display'

export interface HoverPreviewState {
  displayName: string
  width?: number
  height?: number
  scale?: number
}

function cloneDisplays(displays: DisplayConfig[]): DisplayConfig[] {
  return displays.map((d) => ({ ...d, availableModes: [...d.availableModes] }))
}

function displaysEqual(a: DisplayConfig[], b: DisplayConfig[]): boolean {
  if (a.length !== b.length) return false
  return a.every((d, i) => {
    const o = b[i]
    return (
      d.name === o.name &&
      d.width === o.width &&
      d.height === o.height &&
      Math.abs(d.refreshRate - o.refreshRate) < 0.05 &&
      d.x === o.x &&
      d.y === o.y &&
      Math.abs(d.scale - o.scale) < 0.001 &&
      d.transform === o.transform &&
      d.disabled === o.disabled &&
      d.mirrorOf === o.mirrorOf
    )
  })
}

export function createMockApi(): HyprProjectApi {
  let displays = cloneDisplays(MOCK_DISPLAYS)
  let profiles = MOCK_PROFILES.map((p) => ({ ...p, displays: p.displays.map((r) => ({ ...r })) }))
  let previousSnapshot: DisplayConfig[] | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  const tickListeners = new Set<(s: number) => void>()
  const revertListeners = new Set<(d: DisplayConfig[]) => void>()

  const stopTimer = () => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  return {
    isMock: true,
    getDisplays: async () => cloneDisplays(displays),
    getWallpaper: async () => MOCK_WALLPAPER,
    getProfiles: async () => profiles.map((p) => ({ ...p, displays: p.displays.map((r) => ({ ...r })) })),
    saveProfile: async (profile) => {
      const idx = profiles.findIndex((p) => p.id === profile.id)
      profiles = idx >= 0 ? profiles.map((p, i) => (i === idx ? profile : p)) : [...profiles, profile]
      return profiles
    },
    deleteProfile: async (id) => {
      profiles = profiles.filter((p) => p.id !== id)
      return profiles
    },
    applyLayout: async (next) => {
      previousSnapshot = cloneDisplays(displays)
      displays = cloneDisplays(next)
      stopTimer()
      let left = 15
      tickListeners.forEach((cb) => cb(left))
      timer = setInterval(() => {
        left -= 1
        tickListeners.forEach((cb) => cb(Math.max(0, left)))
        if (left <= 0) {
          stopTimer()
          if (previousSnapshot) {
            displays = cloneDisplays(previousSnapshot)
            previousSnapshot = null
            revertListeners.forEach((cb) => cb(cloneDisplays(displays)))
          }
        }
      }, 1000)
      return { ok: true, rollbackSeconds: 15, pendingConfirm: true }
    },
    confirmLayout: async () => {
      stopTimer()
      previousSnapshot = null
      return { ok: true, hookNeeded: false }
    },
    revertLayout: async () => {
      stopTimer()
      if (previousSnapshot) {
        displays = cloneDisplays(previousSnapshot)
        previousSnapshot = null
      }
      return cloneDisplays(displays)
    },
    getHookStatus: async () => ({
      hooked: true,
      hyprlandLuaPath: '~/.config/hypr/hyprland.lua',
      monitorsLuaPath: '~/.config/hypr/monitors.lua'
    }),
    installHyprlandHook: async () => ({ ok: true }),
    onMonitorsChanged: () => () => {},
    onRollbackTick: (cb) => {
      tickListeners.add(cb)
      return () => tickListeners.delete(cb)
    },
    onRollbackCompleted: (cb) => {
      revertListeners.add(cb)
      return () => revertListeners.delete(cb)
    }
  }
}

export function useProjectionState(injectedApi?: HyprProjectApi) {
  const fallbackMock = useMemo(() => createMockApi(), [])
  const api = injectedApi ?? (typeof window !== 'undefined' && window.hyprProject ? window.hyprProject : fallbackMock)

  const [displays, setDisplays] = useState<DisplayConfig[]>([])
  const [draft, setDraft] = useState<DisplayConfig[]>([])
  const [selectedName, setSelectedName] = useState<string>('')
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<SavedProfile[]>([])
  const [wallpaper, setWallpaper] = useState<WallpaperInfo>(MOCK_WALLPAPER)
  const [notice, setNotice] = useState<string | null>(null)
  const [showWorkspaceOverlay, setShowWorkspaceOverlay] = useState<boolean>(true)
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null)
  const [rollbackSeconds, setRollbackSeconds] = useState<number>(0)
  const [hookNeeded, setHookNeeded] = useState<boolean>(false)
  const [loading, setLoading] = useState<boolean>(true)

  const draftRef = useRef<DisplayConfig[]>([])
  draftRef.current = draft
  const rollbackActiveRef = useRef<boolean>(false)
  rollbackActiveRef.current = rollbackSeconds > 0
  const selectedNameRef = useRef<string>('')
  selectedNameRef.current = selectedName

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [initialDisplays, initialProfiles, initialWallpaper] = await Promise.all([
          api.getDisplays(),
          api.getProfiles(),
          api.getWallpaper()
        ])
        if (cancelled) return
        const cloned = cloneDisplays(initialDisplays)
        setDisplays(cloned)
        setDraft(cloneDisplays(cloned))
        setProfiles(initialProfiles)
        setWallpaper(initialWallpaper)

        const preferred =
          cloned.find((d) => !isInternalOutput(d.name) && !d.disabled) ??
          cloned.find((d) => !d.disabled) ??
          cloned[0]
        if (preferred) setSelectedName(preferred.name)
      } catch (error) {
        if (!cancelled) {
          setNotice(error instanceof Error ? error.message : 'Impossible de charger les écrans.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    const unsubMonitors = api.onMonitorsChanged((live) => {
      const reconciled = reconcileHotplug(draftRef.current, live)
      // Do not overwrite the pre-apply baseline while a rollback countdown is active
      if (!rollbackActiveRef.current) {
        setDisplays(cloneDisplays(live))
      }
      setDraft(reconciled.displays)
      if (reconciled.notice) setNotice(reconciled.notice)
      setSelectedName((prev) =>
        reconciled.displays.some((d) => d.name === prev) ? prev : (reconciled.displays[0]?.name ?? '')
      )
    })

    const unsubTick = api.onRollbackTick((secondsLeft) => {
      setRollbackSeconds(secondsLeft)
    })

    const unsubReverted = api.onRollbackCompleted((restored) => {
      const cloned = cloneDisplays(restored)
      setDisplays(cloned)
      setDraft(cloneDisplays(cloned))
      setRollbackSeconds(0)
      setNotice('Configuration précédente rétablie automatiquement.')
    })

    return () => {
      cancelled = true
      unsubMonitors()
      unsubTick()
      unsubReverted()
    }
  }, [api])

  const mode: ProjectionMode = useMemo(() => inferProjectionMode(draft), [draft])
  const dirty = useMemo(() => !displaysEqual(displays, draft), [displays, draft])

  const selectDisplay = useCallback((name: string) => {
    setSelectedName(name)
    setHoverPreview(null)
  }, [])

  const setMode = useCallback((nextMode: ProjectionMode) => {
    setActiveProfileId(null)
    setHoverPreview(null)
    const curSelected = selectedNameRef.current
    const res = applyProjectionMode(draftRef.current, nextMode, {
      selectedExternalName: !isInternalOutput(curSelected) ? curSelected : undefined
    })
    draftRef.current = res.displays
    setDraft(res.displays)
    setNotice(res.notice ?? null)
  }, [])

  const setMirrorSource = useCallback((sourceName: string) => {
    setActiveProfileId(null)
    const res = applyProjectionMode(draftRef.current, 'mirror', { mirrorSourceName: sourceName })
    draftRef.current = res.displays
    setDraft(res.displays)
    if (res.notice) setNotice(res.notice)
  }, [])

  const updateDisplay = useCallback((name: string, updater: (d: DisplayConfig) => DisplayConfig) => {
    setActiveProfileId(null)
    const next = draftRef.current.map((d) => (d.name === name ? updater(d) : d))
    const normalized = validateAndNormalizeLayout(next)
    draftRef.current = normalized.displays
    setDraft(normalized.displays)
    setNotice(normalized.notice ?? null)
  }, [])

  const setResolution = useCallback(
    (name: string, width: number, height: number) => {
      setHoverPreview(null)
      updateDisplay(name, (d) => {
        const groups = parseAvailableModes(d.availableModes)
        const group = groups.find((g) => g.width === width && g.height === height)
        const nextHz = group
          ? group.refreshRates.includes(d.refreshRate)
            ? d.refreshRate
            : group.refreshRates[0]
          : d.refreshRate
        return { ...d, width, height, refreshRate: nextHz }
      })
    },
    [updateDisplay]
  )

  const setRefreshRate = useCallback(
    (name: string, refreshRate: number) => {
      updateDisplay(name, (d) => ({ ...d, refreshRate }))
    },
    [updateDisplay]
  )

  const setScale = useCallback(
    (name: string, scale: number) => {
      setHoverPreview(null)
      updateDisplay(name, (d) => ({ ...d, scale }))
    },
    [updateDisplay]
  )

  const setTransform = useCallback(
    (name: string, transform: MonitorTransform) => {
      updateDisplay(name, (d) => ({ ...d, transform }))
    },
    [updateDisplay]
  )

  const togglePower = useCallback(
    (name: string) => {
      updateDisplay(name, (d) => ({
        ...d,
        disabled: !d.disabled,
        mirrorOf: !d.disabled ? null : d.mirrorOf
      }))
    },
    [updateDisplay]
  )

  const swapExtendOrder = useCallback(() => {
    setActiveProfileId(null)
    const prev = draftRef.current
    const active = prev.filter((d) => !d.disabled).sort((a, b) => a.x - b.x)
    if (active.length < 2) return
    const reversed = [...active].reverse()
    const maxH = Math.max(
      ...reversed.map((d) => {
        const swapped = d.transform === 1 || d.transform === 3
        return Math.round((swapped ? d.width : d.height) / (d.scale || 1))
      })
    )
    const positions = new Map<string, { x: number; y: number }>()
    let cursorX = 0
    for (const d of reversed) {
      const swapped = d.transform === 1 || d.transform === 3
      const w = Math.round((swapped ? d.height : d.width) / (d.scale || 1))
      const h = Math.round((swapped ? d.width : d.height) / (d.scale || 1))
      positions.set(d.name, { x: cursorX, y: Math.max(0, Math.round((maxH - h) / 2)) })
      cursorX += w
    }
    const next = prev.map((d) => {
      const pos = positions.get(d.name)
      return pos ? { ...d, x: pos.x, y: pos.y } : d
    })
    draftRef.current = next
    setDraft(next)
  }, [])

  const moveDisplayPosition = useCallback((name: string, targetX: number, targetY: number) => {
    setActiveProfileId(null)
    const prev = draftRef.current
    const moving = prev.find((d) => d.name === name)
    if (!moving || moving.disabled) return
    const others = prev.filter((d) => d.name !== name)
    const snapped = computeSnappedPosition(moving, targetX, targetY, others, 24)
    const next = prev.map((d) => (d.name === name ? { ...d, x: snapped.x, y: snapped.y } : d))
    draftRef.current = next
    setDraft(next)
  }, [])

  const loadProfile = useCallback(
    (profileId: string) => {
      const profile = profiles.find((p) => p.id === profileId)
      if (!profile) return
      setHoverPreview(null)
      setActiveProfileId(profileId)
      const resolved = resolveProfileForMonitors(profile, draftRef.current)
      draftRef.current = resolved.displays
      setDraft(resolved.displays)
      setNotice(resolved.notice ?? null)
    },
    [profiles]
  )

  const saveCurrentAsProfile = useCallback(
    async (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const newProfile = buildProfileFromDisplays(trimmed, mode, draft)
      const updated = await api.saveProfile(newProfile)
      setProfiles(updated)
      setActiveProfileId(newProfile.id)
      setNotice(`Profil « ${trimmed} » enregistré.`)
    },
    [api, draft, mode]
  )

  const renameProfile = useCallback(
    async (id: string, nextName: string) => {
      const trimmed = nextName.trim()
      if (!trimmed) return
      const existing = profiles.find((p) => p.id === id)
      if (!existing) return
      const updated = await api.saveProfile({ ...existing, name: trimmed })
      setProfiles(updated)
      setNotice(`Profil renommé en « ${trimmed} ».`)
    },
    [api, profiles]
  )

  const removeProfile = useCallback(
    async (id: string) => {
      const updated = await api.deleteProfile(id)
      setProfiles(updated)
      setActiveProfileId((prev) => (prev === id ? null : prev))
    },
    [api]
  )

  const resetDraft = useCallback(() => {
    const next = cloneDisplays(displays)
    draftRef.current = next
    setDraft(next)
    setActiveProfileId(null)
    setHoverPreview(null)
    setNotice(null)
  }, [displays])

  const applyDraft = useCallback(async () => {
    const normalized = validateAndNormalizeLayout(draft)
    setDraft(normalized.displays)
    if (normalized.notice) setNotice(normalized.notice)
    const res = await api.applyLayout(normalized.displays)
    if (!res.ok) {
      setNotice(res.error ?? 'Échec lors de l’application de la configuration.')
      return
    }
    setRollbackSeconds(res.rollbackSeconds ?? 15)
  }, [api, draft])

  const confirmApply = useCallback(async () => {
    try {
      const res = await api.confirmLayout()
      if (res.ok) {
        setDisplays(cloneDisplays(res.displays ?? draftRef.current))
        setRollbackSeconds(0)
        setNotice('Configuration enregistrée dans monitors.lua.')
        if (res.hookNeeded) {
          setHookNeeded(true)
        }
      } else {
        setNotice(res.error ?? 'Impossible d’enregistrer monitors.lua.')
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Erreur lors de la confirmation.')
    }
  }, [api])

  const revertApply = useCallback(async () => {
    const restored = await api.revertLayout()
    const cloned = cloneDisplays(restored)
    setDisplays(cloned)
    setDraft(cloneDisplays(cloned))
    setRollbackSeconds(0)
    setNotice('Configuration précédente rétablie.')
  }, [api])

  const installHook = useCallback(async () => {
    const res = await api.installHyprlandHook()
    setHookNeeded(false)
    if (res.ok) {
      setNotice('Chargement de monitors.lua ajouté à hyprland.lua (sauvegarde créée).')
    } else {
      setNotice(res.error ?? 'Impossible de modifier hyprland.lua.')
    }
  }, [api])

  const dismissNotice = useCallback(() => setNotice(null), [])
  const dismissHookDialog = useCallback(() => setHookNeeded(false), [])

  return {
    api,
    loading,
    displays,
    draft,
    selectedName,
    mode,
    activeProfileId,
    profiles,
    wallpaper,
    notice,
    dirty,
    showWorkspaceOverlay,
    hoverPreview,
    rollbackSeconds,
    hookNeeded,
    selectDisplay,
    setMode,
    setMirrorSource,
    setResolution,
    setRefreshRate,
    setScale,
    setTransform,
    togglePower,
    swapExtendOrder,
    moveDisplayPosition,
    loadProfile,
    saveCurrentAsProfile,
    renameProfile,
    removeProfile,
    resetDraft,
    setShowWorkspaceOverlay,
    setHoverPreview,
    applyDraft,
    confirmApply,
    revertApply,
    installHook,
    dismissNotice,
    dismissHookDialog
  }
}
