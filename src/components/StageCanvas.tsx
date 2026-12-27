import { motion, useMotionValueEvent, useTransform, type MotionValue } from 'motion/react'
import { useState } from 'react'
import { isInternalOutput } from '../../electron/hyprland/modeEngine'
import type { HoverPreviewState } from '../hooks/useProjectionState'
import type { DisplayConfig, ProjectionMode, WallpaperInfo } from '../types/display'
import { DisplayChassis } from './DisplayChassis'

interface StageCanvasProps {
  scrollProgress: MotionValue<number>
  draft: DisplayConfig[]
  selectedName: string
  mode: ProjectionMode
  wallpaper: WallpaperInfo
  showWorkspaceOverlay: boolean
  hoverPreview: HoverPreviewState | null
  onSelect: (name: string) => void
  onMoveDisplay: (name: string, targetX: number, targetY: number) => void
}

function getChassisWidth(display: DisplayConfig): number {
  if (isInternalOutput(display.name)) return 248
  return display.width / Math.max(1, display.height) >= 2.0 ? 404 : 298
}

function getHeroTarget(
  display: DisplayConfig,
  index: number,
  ordered: DisplayConfig[],
  mode: ProjectionMode
): { x: number; y: number; scale: number; opacity: number } {
  const isInternal = isInternalOutput(display.name)
  const count = ordered.length

  if (count === 1) {
    return { x: 0, y: 0, scale: isInternal ? 1.18 : 1.08, opacity: display.disabled ? 0.42 : 1 }
  }

  if (mode === 'external') {
    if (!display.disabled) {
      return { x: 18, y: -8, scale: 1.12, opacity: 1 }
    }
    return { x: -295, y: 18, scale: 0.72, opacity: 0.44 }
  }

  if (mode === 'pc') {
    if (!display.disabled) {
      return { x: -12, y: -4, scale: 1.24, opacity: 1 }
    }
    return { x: 290, y: 18, scale: 0.68, opacity: 0.42 }
  }

  if (count === 2) {
    const gap = mode === 'mirror' ? 76 : 44
    const s = mode === 'mirror' ? 0.94 : 1
    const w0 = getChassisWidth(ordered[0]) * s
    const w1 = getChassisWidth(ordered[1]) * s
    const totalW = w0 + gap + w1
    const leftEdge = -totalW / 2
    const center0 = leftEdge + w0 / 2
    const center1 = leftEdge + w0 + gap + w1 / 2
    const isLeft = index === 0
    return {
      x: isLeft ? Math.round(center0) : Math.round(center1),
      y: isInternal ? 10 : -6,
      scale: s,
      opacity: display.disabled ? 0.44 : 1
    }
  }

  // Graceful layout for >2 monitors
  const spread = 290
  const offset = (index - (count - 1) / 2) * spread
  return { x: offset, y: 0, scale: 0.72, opacity: display.disabled ? 0.42 : 1 }
}

function getPinnedTarget(
  index: number,
  ordered: DisplayConfig[],
  display: DisplayConfig
): { x: number; y: number; scale: number; opacity: number } {
  const count = ordered.length
  if (count === 1) {
    return { x: 0, y: -190, scale: 0.7, opacity: display.disabled ? 0.45 : 1 }
  }
  if (count === 2) {
    const gap = 36
    const s0 = ordered[0].disabled ? 0.56 : 0.64
    const s1 = ordered[1].disabled ? 0.56 : 0.64
    const w0 = getChassisWidth(ordered[0]) * s0
    const w1 = getChassisWidth(ordered[1]) * s1
    const totalW = w0 + gap + w1
    const leftEdge = -totalW / 2
    const center = index === 0 ? leftEdge + w0 / 2 : leftEdge + w0 + gap + w1 / 2
    return {
      x: Math.round(center),
      y: isInternalOutput(display.name) ? -188 : -194,
      scale: display.disabled ? 0.56 : 0.64,
      opacity: display.disabled ? 0.45 : 1
    }
  }
  const spread = 210
  return {
    x: (index - (count - 1) / 2) * spread,
    y: -190,
    scale: display.disabled ? 0.44 : 0.5,
    opacity: display.disabled ? 0.45 : 1
  }
}

function DisplaySlot({
  display,
  hero,
  pinned,
  scrollProgress,
  selected,
  draggable,
  showOverlay,
  wallpaper,
  hoverPreview,
  wallpaperSpanStyle,
  enableParallax,
  rotationAllowed,
  onSelect,
  onDragDeltaEnd
}: {
  display: DisplayConfig
  hero: { x: number; y: number; scale: number; opacity: number }
  pinned: { x: number; y: number; scale: number; opacity: number }
  scrollProgress: MotionValue<number>
  selected: boolean
  draggable: boolean
  showOverlay: boolean
  wallpaper: WallpaperInfo
  hoverPreview: HoverPreviewState | null
  wallpaperSpanStyle?: { backgroundSize: string; backgroundPosition: string }
  enableParallax: boolean
  rotationAllowed: boolean
  onSelect: () => void
  onDragDeltaEnd: (dx: number, dy: number) => void
}) {
  const x = useTransform(scrollProgress, [0, 1], [hero.x, pinned.x])
  const y = useTransform(scrollProgress, [0, 1], [hero.y, pinned.y])
  const scale = useTransform(scrollProgress, [0, 1], [hero.scale, pinned.scale])
  const opacity = useTransform(scrollProgress, [0, 1], [hero.opacity, pinned.opacity])

  return (
    <motion.div
      style={{
        x,
        y,
        scale,
        opacity,
        position: 'absolute',
        left: '50%',
        top: '50%',
        marginLeft: isInternalOutput(display.name) ? -124 : -202,
        marginTop: isInternalOutput(display.name) ? -86 : -106,
        zIndex: selected ? 14 : 11
      }}
      className="pointer-events-auto will-change-transform"
    >
      <DisplayChassis
        display={display}
        selected={selected}
        draggable={draggable}
        showOverlay={showOverlay}
        wallpaper={wallpaper}
        hoverPreview={hoverPreview}
        wallpaperSpanStyle={wallpaperSpanStyle}
        enableParallax={enableParallax}
        rotationAllowed={rotationAllowed}
        visualScaleForDrag={pinned.scale}
        onSelect={onSelect}
        onDragDeltaEnd={onDragDeltaEnd}
      />
    </motion.div>
  )
}

export function StageCanvas({
  scrollProgress,
  draft,
  selectedName,
  mode,
  wallpaper,
  showWorkspaceOverlay,
  hoverPreview,
  onSelect,
  onMoveDisplay
}: StageCanvasProps) {
  const [scrolledMode, setScrolledMode] = useState(false)

  useMotionValueEvent(scrollProgress, 'change', (latest) => {
    const next = latest > 0.25
    if (next !== scrolledMode) setScrolledMode(next)
  })

  const bridgeOpacity = useTransform(scrollProgress, [0, 1], [mode === 'mirror' ? 1 : 0, mode === 'mirror' ? 0.65 : 0])
  const bridgeY = useTransform(scrollProgress, [0, 1], [0, -190])
  const floorOpacity = useTransform(scrollProgress, [0, 0.75], [1, 0.12])

  const ordered = [...draft].sort((a, b) => a.x - b.x || Number(!isInternalOutput(a.name)) - Number(!isInternalOutput(b.name)))

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <motion.div style={{ opacity: floorOpacity }} className="studio-floor absolute inset-x-0 bottom-0 h-[34%]" />

      {mode === 'mirror' && (
        <motion.div
          style={{
            opacity: bridgeOpacity,
            y: bridgeY,
            x: -56
          }}
          className="absolute left-1/2 top-1/2 z-0 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5"
        >
          <div className="relative h-[1.5px] w-14 overflow-hidden rounded-full bg-white/15">
            <div className="sync-runner absolute inset-y-0 left-0 w-9 bg-gradient-to-r from-transparent via-white/80 to-transparent" />
          </div>
          <span className="mono-num text-xs uppercase tracking-widest text-[#B5B9C4]">Miroir</span>
        </motion.div>
      )}

      {ordered.map((display, idx) => {
        const hero = getHeroTarget(display, idx, ordered, mode)
        const pinned = getPinnedTarget(idx, ordered, display)
        const isExtendSpan = mode === 'extend' && ordered.length === 2
        const wallpaperSpanStyle = isExtendSpan
          ? isInternalOutput(display.name)
            ? {
                backgroundSize: '276% 124%',
                backgroundPosition: idx === 0 ? '0% 50%' : '100% 50%'
              }
            : {
                backgroundSize: '162% 114%',
                backgroundPosition: idx === 0 ? '0% 50%' : '100% 50%'
              }
          : undefined

        return (
          <DisplaySlot
            key={display.name}
            display={display}
            hero={hero}
            pinned={pinned}
            scrollProgress={scrollProgress}
            selected={selectedName === display.name}
            draggable={mode === 'extend' && scrolledMode}
            showOverlay={scrolledMode && showWorkspaceOverlay}
            wallpaper={wallpaper}
            hoverPreview={hoverPreview}
            wallpaperSpanStyle={wallpaperSpanStyle}
            enableParallax={!scrolledMode}
            rotationAllowed={scrolledMode}
            onSelect={() => onSelect(display.name)}
            onDragDeltaEnd={(dx, dy) => onMoveDisplay(display.name, display.x + dx, display.y + dy)}
          />
        )
      })}
    </div>
  )
}
