import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'

interface ConfirmRollbackBarProps {
  secondsLeft: number
  onConfirm: () => void
  onRevert: () => void
}

export function ConfirmRollbackBar({ secondsLeft, onConfirm, onRevert }: ConfirmRollbackBarProps) {
  const visible = secondsLeft > 0

  useEffect(() => {
    if (!visible) return
    const handleKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        typeof target.closest === 'function' &&
        target.closest('input, textarea, button, a, [role="button"], [role="dialog"]')
      ) {
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        onConfirm()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onRevert()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [visible, onConfirm, onRevert])

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-5 left-1/2 z-40 w-[min(520px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/18 bg-[#14151a]/95 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="text-xs text-[#E8E9EE]">
              <span className="font-semibold">Configuration appliquée</span>
              <span className="mx-1.5 text-[#7E838F]">—</span>
              <span className="mono-num text-[#B6BAC6]">
                Retour auto dans {secondsLeft} s
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onRevert}
                className="cursor-pointer text-xs text-[#9EA2AE] transition-colors hover:text-white"
              >
                Rétablir
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="cursor-pointer rounded-lg bg-[#ECEEF2] px-3.5 py-1.5 text-xs font-semibold text-[#111216] transition-colors hover:bg-white"
              >
                Conserver
              </button>
            </div>
          </div>
          <div className="h-[2.5px] w-full overflow-hidden bg-white/10">
            <div
              className="h-full bg-[#ECEEF2] transition-all duration-1000 ease-linear"
              style={{ width: `${Math.max(0, Math.min(100, (secondsLeft / 15) * 100))}%` }}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
