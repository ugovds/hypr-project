import { motion, useMotionValueEvent, useScroll, useSpring, useTransform } from 'motion/react'
import { useRef, useState } from 'react'
import { ConfirmRollbackBar } from './components/ConfirmRollbackBar'
import { FloatingProfileBar } from './components/FloatingProfileBar'
import { HyprlandHookDialog } from './components/HyprlandHookDialog'
import { ProjectionModeDock } from './components/ProjectionModeDock'
import { SettingsDeck } from './components/SettingsDeck'
import { StageCanvas } from './components/StageCanvas'
import { useProjectionState } from './hooks/useProjectionState'
import type { HyprProjectApi } from './types/display'

interface AppProps {
  api?: HyprProjectApi
}

export function App({ api }: AppProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [scrolledDown, setScrolledDown] = useState(false)

  const { scrollYProgress } = useScroll({ container: scrollContainerRef })
  const smoothProgress = useSpring(scrollYProgress, { stiffness: 180, damping: 28, mass: 0.4 })
  const hairlineScaleX = useTransform(smoothProgress, [0, 1], [0, 1])

  useMotionValueEvent(smoothProgress, 'change', (latest) => {
    const next = latest > 0.5
    if (next !== scrolledDown) setScrolledDown(next)
  })

  const state = useProjectionState(api)

  const scrollToProgress = (target: number) => {
    const el = scrollContainerRef.current
    if (!el) return
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
    el.scrollTo({ top: maxScroll * target, behavior: 'smooth' })
  }

  return (
    <div
      ref={scrollContainerRef}
      className="studio-viewport app-scroller relative h-full w-full overflow-x-hidden overflow-y-auto select-none"
    >
      <div className="relative h-[185%] w-full">
        <div className="sticky top-0 h-screen w-full overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 z-40 h-[2px] bg-white/[0.04]">
            <motion.div
              style={{ scaleX: hairlineScaleX }}
              className="h-full origin-left bg-white/55"
            />
          </div>

          <FloatingProfileBar
            profiles={state.profiles}
            activeProfileId={state.activeProfileId}
            scrolledDown={scrolledDown}
            onSelectProfile={state.loadProfile}
            onSaveProfile={state.saveCurrentAsProfile}
            onRenameProfile={state.renameProfile}
            onDeleteProfile={state.removeProfile}
            onToggleScroll={() => scrollToProgress(scrolledDown ? 0 : 1)}
          />

          {state.draft.length > 0 && (
            <StageCanvas
              scrollProgress={smoothProgress}
              draft={state.draft}
              selectedName={state.selectedName}
              mode={state.mode}
              wallpaper={state.wallpaper}
              showWorkspaceOverlay={state.showWorkspaceOverlay}
              hoverPreview={state.hoverPreview}
              onSelect={state.selectDisplay}
              onMoveDisplay={state.moveDisplayPosition}
            />
          )}

          {state.notice && (
            <div className="fixed top-16 left-1/2 z-40 flex max-w-[min(560px,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 rounded-xl border border-white/15 bg-[#16171d]/92 px-4 py-2 text-xs text-[#E4E6EC] shadow-xl backdrop-blur-md">
              <span>{state.notice}</span>
              <button
                type="button"
                aria-label="Fermer la notice"
                onClick={state.dismissNotice}
                className="cursor-pointer text-xs text-[#8B909C] hover:text-white"
              >
                ×
              </button>
            </div>
          )}

          <ProjectionModeDock
            scrollProgress={smoothProgress}
            mode={state.mode}
            dirty={state.dirty}
            rollbackActive={state.rollbackSeconds > 0}
            interactive={!scrolledDown}
            onSelectMode={state.setMode}
            onSwapExtend={state.swapExtendOrder}
            onApply={() => void state.applyDraft()}
            onScrollToSettings={() => scrollToProgress(1)}
          />

          {state.draft.length > 0 && (
            <SettingsDeck
              scrollProgress={smoothProgress}
              draft={state.draft}
              selectedName={state.selectedName}
              mode={state.mode}
              showWorkspaceOverlay={state.showWorkspaceOverlay}
              interactive={scrolledDown}
              onSelectDisplay={state.selectDisplay}
              onSelectMode={state.setMode}
              onMirrorSourceChange={state.setMirrorSource}
              onResolutionChange={state.setResolution}
              onRefreshRateChange={state.setRefreshRate}
              onScaleChange={state.setScale}
              onTransformChange={state.setTransform}
              onTogglePower={state.togglePower}
              onToggleWorkspaceOverlay={state.setShowWorkspaceOverlay}
              onHoverPreview={state.setHoverPreview}
              onReset={state.resetDraft}
              onApply={() => void state.applyDraft()}
            />
          )}
        </div>
      </div>

      <ConfirmRollbackBar
        secondsLeft={state.rollbackSeconds}
        onConfirm={() => void state.confirmApply()}
        onRevert={() => void state.revertApply()}
      />

      <HyprlandHookDialog
        open={state.hookNeeded}
        onConfirm={state.installHook}
        onDismiss={state.dismissHookDialog}
      />
    </div>
  )
}
