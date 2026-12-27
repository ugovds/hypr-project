import { motion, useTransform, type MotionValue } from 'motion/react'
import { isInternalOutput, parseAvailableModes } from '../../electron/hyprland/modeEngine'
import type { HoverPreviewState } from '../hooks/useProjectionState'
import type { DisplayConfig, MonitorTransform, ProjectionMode } from '../types/display'

interface SettingsDeckProps {
  scrollProgress: MotionValue<number>
  draft: DisplayConfig[]
  selectedName: string
  mode: ProjectionMode
  showWorkspaceOverlay: boolean
  interactive: boolean
  onSelectDisplay: (name: string) => void
  onSelectMode: (mode: ProjectionMode) => void
  onMirrorSourceChange: (name: string) => void
  onResolutionChange: (name: string, width: number, height: number) => void
  onRefreshRateChange: (name: string, hz: number) => void
  onScaleChange: (name: string, scale: number) => void
  onTransformChange: (name: string, transform: MonitorTransform) => void
  onTogglePower: (name: string) => void
  onToggleWorkspaceOverlay: (show: boolean) => void
  onHoverPreview: (preview: HoverPreviewState | null) => void
  onReset: () => void
  onApply: () => void
}

const SCALE_OPTIONS = [1, 1.25, 1.5, 2]
const ROTATION_OPTIONS: Array<{ value: MonitorTransform; label: string }> = [
  { value: 0, label: '0°' },
  { value: 1, label: '90°' },
  { value: 2, label: '180°' },
  { value: 3, label: '270°' }
]
const QUICK_MODES: Array<{ id: ProjectionMode; label: string }> = [
  { id: 'pc', label: 'PC seul' },
  { id: 'extend', label: 'Étendre' },
  { id: 'mirror', label: 'Miroir' },
  { id: 'external', label: 'Externe seul' }
]

export function SettingsDeck({
  scrollProgress,
  draft,
  selectedName,
  mode,
  showWorkspaceOverlay,
  interactive,
  onSelectDisplay,
  onSelectMode,
  onMirrorSourceChange,
  onResolutionChange,
  onRefreshRateChange,
  onScaleChange,
  onTransformChange,
  onTogglePower,
  onToggleWorkspaceOverlay,
  onHoverPreview,
  onReset,
  onApply
}: SettingsDeckProps) {
  const y = useTransform(scrollProgress, [0.06, 0.94], ['108%', '0%'])
  const opacity = useTransform(scrollProgress, [0.06, 0.55], [0, 1])

  const selected = draft.find((d) => d.name === selectedName) ?? draft[0]
  if (!selected) return null

  const groups = parseAvailableModes(selected.availableModes)
  const activeGroup =
    groups.find((g) => g.width === selected.width && g.height === selected.height) ?? groups[0]
  const refreshRates = activeGroup ? activeGroup.refreshRates : [selected.refreshRate]

  const isInternal = isInternalOutput(selected.name)
  const displayTitle = isInternal
    ? 'Écran intégré'
    : selected.make && selected.model
      ? `${selected.make.split(' ')[0]} ${selected.model}`
      : selected.name
  const aspectLabel =
    selected.width / Math.max(1, selected.height) >= 2.0 ? '21:9' : '16:9'

  const mirrorSource =
    draft.find((d) => !d.disabled && !d.mirrorOf && draft.some((other) => other.mirrorOf === d.name))?.name ??
    draft.find((d) => isInternalOutput(d.name))?.name ??
    draft[0]?.name

  return (
    <motion.div
      style={{ y, opacity, height: '60%' }}
      aria-hidden={!interactive}
      className={`settings-sheet absolute inset-x-0 bottom-0 z-25 flex flex-col justify-between overflow-y-auto rounded-t-[24px] px-5 pt-5 pb-6 sm:px-8 ${
        interactive ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      <div className="mx-auto flex w-full max-w-[1060px] flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex min-w-0 flex-wrap items-center gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-base font-semibold tracking-tight text-[#F2F3F6] sm:text-lg">
                  {displayTitle}
                </h2>
                <span className="mono-num text-xs text-[#8B909C]">
                  {selected.name} · {aspectLabel}
                </span>
              </div>
            </div>

            <div className="inline-flex rounded-full border border-white/10 bg-white/[0.06] p-0.5">
              {draft.map((d) => {
                const isSel = d.name === selected.name
                return (
                  <button
                    key={d.name}
                    type="button"
                    onClick={() => onSelectDisplay(d.name)}
                    className={`mono-num cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      isSel ? 'bg-[#ECEEF2] text-[#111216]' : 'text-[#9DA1AC] hover:text-white'
                    }`}
                  >
                    {d.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-full border border-white/10 bg-white/[0.06] p-0.5">
              <button
                type="button"
                onClick={() => onToggleWorkspaceOverlay(true)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  showWorkspaceOverlay
                    ? 'bg-[#ECEEF2] text-[#111216]'
                    : 'text-[#9DA1AC] hover:text-white'
                }`}
              >
                Aperçu bureau
              </button>
              <button
                type="button"
                onClick={() => onToggleWorkspaceOverlay(false)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  !showWorkspaceOverlay
                    ? 'bg-[#ECEEF2] text-[#111216]'
                    : 'text-[#9DA1AC] hover:text-white'
                }`}
              >
                Fond pur
              </button>
            </div>

            <button
              type="button"
              aria-label={`Alimentation de ${selected.name}`}
              onClick={() => onTogglePower(selected.name)}
              className="flex cursor-pointer items-center gap-2 text-xs text-[#C7CBD4] transition-colors hover:text-white"
            >
              <span>{selected.disabled ? 'Coupé' : 'Actif'}</span>
              <span
                className="flex h-5 w-9 items-center rounded-full p-0.5 transition-colors"
                style={{
                  background: selected.disabled ? 'rgba(255,255,255,0.12)' : '#ECEEF2'
                }}
              >
                <span
                  className="block h-4 w-4 rounded-full transition-transform duration-200"
                  style={{
                    background: selected.disabled ? '#8B909C' : '#111216',
                    transform: selected.disabled ? 'translateX(0px)' : 'translateX(16px)'
                  }}
                />
              </span>
            </button>
          </div>
        </div>

        <div
          className={`grid grid-cols-1 gap-5 transition-opacity duration-200 md:grid-cols-2 lg:grid-cols-4 ${
            selected.disabled ? 'pointer-events-none opacity-40' : ''
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-[#A2A6B2]">Résolution</span>
              <span className="text-xs text-[#6F7480]">Survol = aperçu</span>
            </div>
            <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-1">
              {groups.map((group) => {
                const isSel = group.width === selected.width && group.height === selected.height
                const isUwqhd = group.width / Math.max(1, group.height) >= 2.0
                return (
                  <button
                    key={group.label}
                    type="button"
                    onMouseEnter={() =>
                      onHoverPreview({
                        displayName: selected.name,
                        width: group.width,
                        height: group.height
                      })
                    }
                    onMouseLeave={() => onHoverPreview(null)}
                    onClick={() => onResolutionChange(selected.name, group.width, group.height)}
                    className={`flex w-full cursor-pointer items-baseline justify-between rounded-xl border px-3.5 py-2 text-left transition-all ${
                      isSel
                        ? 'border-[#ECEEF2] bg-[#ECEEF2] font-semibold text-[#111216]'
                        : 'border-white/10 bg-white/[0.04] text-[#D8DBE2] hover:border-white/30 hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="mono-num text-xs">{group.label}</span>
                    <span className={`text-xs ${isSel ? 'text-black/65' : 'text-[#7E838F]'}`}>
                      {isUwqhd ? 'UWQHD' : `${Math.max(...group.refreshRates)} Hz`}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-[#A2A6B2]">Fréquence</span>
            <div className="grid grid-cols-2 gap-1.5">
              {refreshRates.map((hz) => {
                const isSel = Math.abs(hz - selected.refreshRate) < 0.05
                return (
                  <button
                    key={hz}
                    type="button"
                    onClick={() => onRefreshRateChange(selected.name, hz)}
                    className={`mono-num cursor-pointer rounded-xl border py-2.5 text-xs font-medium transition-all ${
                      isSel
                        ? 'border-[#ECEEF2] bg-[#ECEEF2] font-semibold text-[#111216]'
                        : 'border-white/10 bg-white/[0.04] text-[#D8DBE2] hover:border-white/30 hover:bg-white/[0.08]'
                    }`}
                  >
                    {hz} Hz
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-[#A2A6B2]">Échelle</span>
              <span className="mono-num text-xs text-[#6F7480]">UI Hyprland</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SCALE_OPTIONS.map((scaleVal) => {
                const isSel = Math.abs(scaleVal - selected.scale) < 0.01
                return (
                  <button
                    key={scaleVal}
                    type="button"
                    onMouseEnter={() =>
                      onHoverPreview({ displayName: selected.name, scale: scaleVal })
                    }
                    onMouseLeave={() => onHoverPreview(null)}
                    onClick={() => onScaleChange(selected.name, scaleVal)}
                    className={`mono-num cursor-pointer rounded-xl border py-2.5 text-xs font-medium transition-all ${
                      isSel
                        ? 'border-[#ECEEF2] bg-[#ECEEF2] font-semibold text-[#111216]'
                        : 'border-white/10 bg-white/[0.04] text-[#D8DBE2] hover:border-white/30 hover:bg-white/[0.08]'
                    }`}
                  >
                    {scaleVal.toFixed(2)}×
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-[#A2A6B2]">Rotation</span>
            <div className="grid grid-cols-2 gap-1.5">
              {ROTATION_OPTIONS.map((rot) => {
                const isSel = selected.transform === rot.value
                return (
                  <button
                    key={rot.value}
                    type="button"
                    onClick={() => onTransformChange(selected.name, rot.value)}
                    className={`mono-num cursor-pointer rounded-xl border py-2.5 text-xs font-medium transition-all ${
                      isSel
                        ? 'border-[#ECEEF2] bg-[#ECEEF2] font-semibold text-[#111216]'
                        : 'border-white/10 bg-white/[0.04] text-[#D8DBE2] hover:border-white/30 hover:bg-white/[0.08]'
                    }`}
                  >
                    {rot.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {mode === 'mirror' && draft.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <span className="text-xs text-[#8B909C]">Source du miroir :</span>
            {draft.map((d) => {
              const isSource = mirrorSource === d.name
              return (
                <button
                  key={d.name}
                  type="button"
                  onClick={() => onMirrorSourceChange(d.name)}
                  className={`mono-num cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isSource
                      ? 'border-[#ECEEF2] bg-[#ECEEF2] text-[#111216]'
                      : 'border-white/12 text-[#A2A6B2] hover:border-white/30 hover:text-white'
                  }`}
                >
                  {d.name}
                </button>
              )
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-[#7E838F]">Mode :</span>
            {QUICK_MODES.map((m) => {
              const isAct = mode === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMode(m.id)}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isAct
                      ? 'border-[#ECEEF2] bg-[#ECEEF2] text-[#111216]'
                      : 'border-white/12 text-[#9EA2AE] hover:border-white/30 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              )
            })}
          </div>

          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={onReset}
              className="cursor-pointer text-xs text-[#8B909C] transition-colors hover:text-white"
            >
              Réinitialiser
            </button>
            <button
              type="button"
              onClick={onApply}
              className="cursor-pointer rounded-xl bg-[#ECEEF2] px-5 py-2 text-xs font-semibold text-[#111216] transition-colors hover:bg-white"
            >
              Appliquer
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
