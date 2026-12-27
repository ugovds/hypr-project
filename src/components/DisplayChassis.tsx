import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { isInternalOutput } from '../../electron/hyprland/modeEngine'
import type { HoverPreviewState } from '../hooks/useProjectionState'
import type { DisplayConfig, WallpaperInfo } from '../types/display'
import { HyprWorkspacePreview } from './HyprWorkspacePreview'

interface DisplayChassisProps {
  display: DisplayConfig
  selected: boolean
  draggable: boolean
  showOverlay: boolean
  wallpaper: WallpaperInfo
  hoverPreview: HoverPreviewState | null
  wallpaperSpanStyle?: { backgroundSize: string; backgroundPosition: string }
  enableParallax: boolean
  onSelect: () => void
  onDragDeltaEnd?: (dxLogicalPx: number, dyLogicalPx: number) => void
  visualScaleForDrag?: number
  rotationAllowed: boolean
}

export function DisplayChassis({
  display,
  selected,
  draggable,
  showOverlay,
  wallpaper,
  hoverPreview,
  wallpaperSpanStyle,
  enableParallax,
  onSelect,
  onDragDeltaEnd,
  visualScaleForDrag = 1,
  rotationAllowed
}: DisplayChassisProps) {
  const isLaptop = isInternalOutput(display.name)
  const isWide = display.width / Math.max(1, display.height) >= 2.0
  const screenW = isLaptop ? 234 : isWide ? 390 : 284
  const screenH = isLaptop ? 132 : isWide ? 164 : 160

  const [hovered, setHovered] = useState(false)
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 })
  const dragStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 })

  const activePreview = hoverPreview?.displayName === display.name ? hoverPreview : null
  const previewW = activePreview?.width ?? display.width
  const previewH = activePreview?.height ?? display.height
  const previewScale = activePreview?.scale ?? display.scale
  const rotDeg = rotationAllowed ? display.transform * 90 : 0
  const isPortrait = rotationAllowed && (display.transform === 1 || display.transform === 3)

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggable || display.disabled) return
    dragStartRef.current = { x: e.clientX, y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x
      const dy = e.clientY - dragStartRef.current.y
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragStartRef.current.moved = true
        setDragOffset({ x: dx, y: dy })
      }
      return
    }

    if (!enableParallax) return
    const rect = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5
    const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5
    setTilt({ rx: -py * 8, ry: px * 10 })
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current) {
      const { x, y, moved } = dragStartRef.current
      dragStartRef.current = null
      setDragOffset({ x: 0, y: 0 })
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore release errors
      }
      if (moved && onDragDeltaEnd) {
        const pxToLogical = Math.max(0.01, (screenW / Math.max(1, display.width)) * visualScaleForDrag)
        onDragDeltaEnd((e.clientX - x) / pxToLogical, (e.clientY - y) / pxToLogical)
        return
      }
    }
    onSelect()
  }

  const handlePointerCancel = () => {
    dragStartRef.current = null
    setDragOffset({ x: 0, y: 0 })
  }

  const titleLabel = display.model && display.make ? `${display.make.split(' ')[0]} ${display.model}` : display.name
  const friendlyName = isLaptop ? 'Écran intégré' : titleLabel
  const invScale = Math.max(0.25, visualScaleForDrag)

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Sélectionner ${friendlyName} (${display.name})`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false)
        setTilt({ rx: 0, ry: 0 })
      }}
      className={`select-none flex flex-col items-center focus:outline-none ${draggable && !display.disabled ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
      style={{
        transform: `translate3d(${dragOffset.x / invScale}px, ${dragOffset.y / invScale}px, 0) perspective(1100px) rotateX(${enableParallax ? tilt.rx.toFixed(2) : 0}deg) rotateY(${enableParallax ? tilt.ry.toFixed(2) : 0}deg)`,
        transition: dragStartRef.current ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)'
      }}
    >
      <div
        className={`bezel-shell relative rounded-[8px] p-[6px] ${selected ? 'is-selected' : ''} ${hovered ? 'is-hovered' : ''}`}
        style={{ transform: `rotate(${rotDeg}deg)` }}
      >
        <div
          className="relative overflow-hidden rounded-[3px] bg-[#090a0d]"
          style={{ width: `${screenW}px`, height: `${screenH}px` }}
        >
          <div className="powered-off-glass absolute inset-0" />

          <div
            className={`absolute inset-0 transition-opacity duration-350 ${wallpaper.dataUrl ? '' : 'neutral-wave-fallback'}`}
            style={{
              opacity: display.disabled ? 0 : 1,
              backgroundImage: wallpaper.dataUrl ? `url("${wallpaper.dataUrl}")` : undefined,
              backgroundRepeat: 'no-repeat',
              backgroundSize: wallpaperSpanStyle?.backgroundSize ?? 'cover',
              backgroundPosition: wallpaperSpanStyle?.backgroundPosition ?? 'center'
            }}
          />

          <HyprWorkspacePreview
            visible={showOverlay && !display.disabled}
            isWideNative={isWide}
            previewWidth={previewW}
            previewHeight={previewH}
            previewScale={previewScale}
            transform={rotationAllowed ? display.transform : 0}
          />
        </div>
      </div>

      {isLaptop ? (
        <div
          className="flex h-[6px] w-[274px] items-start justify-center rounded-b-[5px] transition-opacity duration-300"
          style={{
            background: 'linear-gradient(180deg, #4B4F59 0%, #262930 100%)',
            boxShadow: '0 10px 24px rgba(0,0,0,0.6)',
            opacity: isPortrait ? 0.18 : 1
          }}
        >
          <div className="h-[2px] w-9 rounded-b-sm bg-black/45" />
        </div>
      ) : (
        <div
          className="flex flex-col items-center transition-opacity duration-300"
          style={{ opacity: isPortrait ? 0.18 : 1 }}
        >
          <div
            className="h-5 w-9"
            style={{ background: 'linear-gradient(90deg, #1E2026 0%, #3E424C 50%, #191B20 100%)' }}
          />
          <div
            className="h-[4px] w-[108px] rounded-[2px]"
            style={{
              background: 'linear-gradient(180deg, #434752 0%, #202229 100%)',
              boxShadow: '0 8px 20px rgba(0,0,0,0.6)'
            }}
          />
        </div>
      )}

      <div
        className="pointer-events-none mt-1 h-3.5 rounded-full"
        style={{
          width: isLaptop ? '228px' : '276px',
          background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.56) 0%, transparent 72%)'
        }}
      />

      <div className="mt-1.5 text-center">
        <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-[#ECEEF2]">
          <span>{friendlyName}</span>
          {display.disabled && <span className="text-[#7D828E]">· Éteint</span>}
        </div>
        <div className="mono-num mt-0.5 text-xs text-[#8B909C]">
          {display.name} · {display.width}×{display.height}
          {!display.disabled ? ` · ${display.refreshRate} Hz` : ''}
        </div>
      </div>
    </div>
  )
}
