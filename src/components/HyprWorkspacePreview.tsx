import type { MonitorTransform } from '../types/display'

interface HyprWorkspacePreviewProps {
  visible: boolean
  isWideNative: boolean
  previewWidth: number
  previewHeight: number
  previewScale: number
  transform: MonitorTransform
}

export function HyprWorkspacePreview({
  visible,
  isWideNative,
  previewWidth,
  previewHeight,
  previewScale,
  transform
}: HyprWorkspacePreviewProps) {
  const aspect = previewHeight > 0 ? previewWidth / previewHeight : 16 / 9
  const isUltrawideMode = aspect >= 2.0
  const cols = isUltrawideMode ? 3 : previewWidth <= 1280 ? 1 : 2
  const isLetterboxed = isWideNative && !isUltrawideMode

  const rotDeg = transform * 90
  const isPortrait = transform === 1 || transform === 3

  const innerTransform =
    rotDeg === 0
      ? 'rotate(0deg)'
      : rotDeg === 180
        ? 'rotate(-180deg)'
        : `rotate(${-rotDeg}deg) scale(${isPortrait ? 0.56 : 1})`

  const barHeight = Math.round(13 * previewScale)
  const fontSize = Math.round(7.5 * previewScale)
  const gap = Math.round(4.5 * previewScale)

  return (
    <div
      className="pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-300"
      style={{ opacity: visible ? 1 : 0 }}
      aria-hidden="true"
    >
      <div
        className="relative flex h-full flex-col overflow-hidden transition-all duration-300"
        style={{
          width: isLetterboxed ? '76%' : '100%',
          boxShadow: isLetterboxed ? '0 0 0 999px rgba(0, 0, 0, 0.72)' : 'none',
          transform: innerTransform
        }}
      >
        <div
          className="flex w-full shrink-0 items-center justify-between border-b border-white/15 bg-black/55 px-2 backdrop-blur-sm transition-all duration-300"
          style={{ height: `${barHeight}px` }}
        >
          <div className="flex items-center gap-1">
            <span
              className="mono-num rounded-sm bg-white/85 px-1 font-semibold text-black"
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.25 }}
            >
              1
            </span>
            <span
              className="mono-num rounded-sm bg-white/15 px-1 text-white/75"
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.25 }}
            >
              2
            </span>
            <span
              className="mono-num rounded-sm bg-white/15 px-1 text-white/75"
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.25 }}
            >
              3
            </span>
          </div>
          <span
            className="mono-num text-white/80"
            style={{ fontSize: `${fontSize}px`, lineHeight: 1.25 }}
          >
            Hyprland
          </span>
        </div>

        <div
          className="grid min-h-0 flex-1 transition-all duration-300"
          style={{
            gridTemplateColumns: cols === 3 ? '1fr 1.25fr 0.9fr' : cols === 2 ? '1fr 1fr' : '1fr',
            gap: `${gap}px`,
            padding: `${gap}px`
          }}
        >
          <div className="flex flex-col gap-1 overflow-hidden rounded-[3px] border border-white/22 bg-[#101115]/65 p-1.5 backdrop-blur-xs">
            <div
              className="w-2/5 rounded-full bg-white/45"
              style={{ height: `${Math.round(4 * previewScale)}px` }}
            />
            <div className="h-1 w-4/5 rounded-full bg-white/18" />
            <div className="h-1 w-3/5 rounded-full bg-white/14" />
          </div>

          {cols >= 2 && (
            <div className="flex flex-col gap-1 overflow-hidden rounded-[3px] border border-white/22 bg-[#101115]/65 p-1.5 backdrop-blur-xs">
              <div
                className="w-1/3 rounded-full bg-white/45"
                style={{ height: `${Math.round(4 * previewScale)}px` }}
              />
              <div className="h-1 w-full rounded-full bg-white/20" />
              <div className="h-1 w-3/4 rounded-full bg-white/12" />
            </div>
          )}

          {cols === 3 && (
            <div className="flex flex-col gap-1 overflow-hidden rounded-[3px] border border-white/22 bg-[#101115]/65 p-1.5 backdrop-blur-xs">
              <div
                className="w-1/2 rounded-full bg-white/45"
                style={{ height: `${Math.round(4 * previewScale)}px` }}
              />
              <div className="h-1 w-4/5 rounded-full bg-white/16" />
              <div className="h-1 w-2/3 rounded-full bg-white/12" />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
