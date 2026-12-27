import { motion, useTransform, type MotionValue } from 'motion/react'
import type { ProjectionMode } from '../types/display'

interface ProjectionModeDockProps {
  scrollProgress: MotionValue<number>
  mode: ProjectionMode
  dirty: boolean
  rollbackActive: boolean
  interactive: boolean
  onSelectMode: (mode: ProjectionMode) => void
  onSwapExtend: () => void
  onApply: () => void
  onScrollToSettings: () => void
}

const MODES: Array<{ id: ProjectionMode; label: string }> = [
  { id: 'pc', label: 'PC seul' },
  { id: 'extend', label: 'Étendre' },
  { id: 'mirror', label: 'Miroir' },
  { id: 'external', label: 'Externe seul' }
]

function ModeWireframe({ id }: { id: ProjectionMode }) {
  if (id === 'pc') {
    return (
      <svg className="h-3.5 w-4 shrink-0" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="1.5" y="2.5" width="8" height="7" fill="currentColor" fillOpacity="0.9" />
        <path d="M0.5 11.5h10" />
        <rect x="12" y="1.5" width="6.5" height="6.5" opacity="0.35" />
      </svg>
    )
  }
  if (id === 'extend') {
    return (
      <svg className="h-3.5 w-4 shrink-0" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="1" y="3.5" width="6.5" height="5.5" />
        <rect x="9.5" y="2" width="9.5" height="6.5" />
        <path d="M14.25 8.5v2.5M12 11h4.5" />
      </svg>
    )
  }
  if (id === 'mirror') {
    return (
      <svg className="h-3.5 w-4 shrink-0" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="2" y="1.5" width="10" height="7" opacity="0.45" />
        <rect x="7.5" y="5" width="10.5" height="7" fill="currentColor" fillOpacity="0.18" />
      </svg>
    )
  }
  return (
    <svg className="h-3.5 w-4 shrink-0" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="1" y="4" width="6" height="5" opacity="0.35" />
      <rect x="9" y="2" width="10" height="7" fill="currentColor" fillOpacity="0.9" />
      <path d="M14 9v2.5M11.5 11.5h5" />
    </svg>
  )
}

export function ProjectionModeDock({
  scrollProgress,
  mode,
  dirty,
  rollbackActive,
  interactive,
  onSelectMode,
  onSwapExtend,
  onApply,
  onScrollToSettings
}: ProjectionModeDockProps) {
  const opacity = useTransform(scrollProgress, [0, 0.36], [1, 0])
  const y = useTransform(scrollProgress, [0, 0.36], [0, 34])
  const hidden = rollbackActive || !interactive

  return (
    <motion.div
      style={{
        opacity,
        y,
        visibility: rollbackActive ? 'hidden' : 'visible'
      }}
      aria-hidden={hidden}
      className={`absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-5 ${
        hidden ? 'pointer-events-none' : ''
      }`}
    >
      {mode === 'extend' && (
        <button
          type="button"
          onClick={onSwapExtend}
          className="chrome-pill cursor-pointer rounded-full px-3.5 py-1.5 text-xs text-[#C7CBD4] transition-colors hover:text-white"
        >
          Inverser gauche ↔ droite
        </button>
      )}

      <div className="chrome-pill flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl p-1.5">
        <div className="relative inline-flex items-center gap-0.5 rounded-xl p-0.5">
          {MODES.map((m) => {
            const isActive = mode === m.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMode(m.id)}
                className={`relative z-10 flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:px-3.5 ${
                  isActive ? 'text-[#111216]' : 'text-[#A2A6B2] hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="mode-pill"
                    transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-lg bg-[#ECEEF2]"
                  />
                )}
                <ModeWireframe id={m.id} />
                <span>{m.label}</span>
              </button>
            )
          })}
        </div>

        <span className="mx-0.5 hidden h-6 w-[1px] bg-white/12 sm:block" />

        <button
          type="button"
          onClick={onApply}
          className={`cursor-pointer whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            dirty
              ? 'bg-white text-[#111216] hover:bg-[#ECEEF2]'
              : 'bg-[#ECEEF2] text-[#111216] hover:bg-white'
          }`}
        >
          Appliquer
        </button>
      </div>

      <button
        type="button"
        onClick={onScrollToSettings}
        className="flex cursor-pointer items-center gap-1.5 pt-0.5 text-xs text-[#9095A1] transition-colors hover:text-[#ECEEF2]"
      >
        <span>Défiler pour régler</span>
        <span className="mono-num">↓</span>
      </button>
    </motion.div>
  )
}
