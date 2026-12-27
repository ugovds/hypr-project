import { useEffect } from 'react'

interface HyprlandHookDialogProps {
  open: boolean
  onConfirm: () => Promise<void>
  onDismiss: () => void
}

export function HyprlandHookDialog({ open, onConfirm, onDismiss }: HyprlandHookDialogProps) {
  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onDismiss()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onDismiss])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Charger monitors.lua au démarrage"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#16171d] p-6 shadow-2xl"
      >
        <h3 className="text-base font-semibold text-[#F2F3F6]">
          Charger monitors.lua au démarrage ?
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-[#A2A6B2]">
          Ta configuration a été enregistrée dans{' '}
          <span className="mono-num text-[#ECEEF2]">~/.config/hypr/monitors.lua</span>, mais{' '}
          <span className="mono-num text-[#ECEEF2]">~/.config/hypr/hyprland.lua</span> ne le charge
          pas encore.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-[#8B909C]">
          HyprProject peut créer une sauvegarde horodatée puis ajouter une unique ligne{' '}
          <span className="mono-num text-[#C8CBD4]">
            pcall(dofile, os.getenv(&quot;HOME&quot;) .. &quot;/.config/hypr/monitors.lua&quot;)
          </span>{' '}
          en fin de fichier sans effacer tes réglages existants.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer rounded-xl px-3.5 py-2 text-xs text-[#9EA2AE] transition-colors hover:text-white"
          >
            Refuser (session uniquement)
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            className="cursor-pointer rounded-xl bg-[#ECEEF2] px-4 py-2 text-xs font-semibold text-[#111216] transition-colors hover:bg-white"
          >
            Activer au démarrage
          </button>
        </div>
      </div>
    </div>
  )
}
