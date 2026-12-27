import { useEffect, useState, type FormEvent } from 'react'

interface ProfileSavePopoverProps {
  open: boolean
  title?: string
  description?: string
  initialName?: string
  onClose: () => void
  onSave: (name: string) => Promise<void>
}

export function ProfileSavePopover({
  open,
  title = 'Enregistrer le brouillon en profil',
  description = 'Sauvegarde les résolutions, fréquences, échelles, rotations et dispositions actuelles.',
  initialName = '',
  onClose,
  onSave
}: ProfileSavePopoverProps) {
  const [name, setName] = useState(initialName)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setName(initialName)
    }
  }, [open, initialName])

  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    setSaving(true)
    try {
      await onSave(trimmed)
      setName('')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#16171d] p-5 shadow-2xl"
      >
        <h3 className="text-sm font-semibold text-[#F2F3F6]">{title}</h3>
        <p className="mt-1 text-xs text-[#8B909C]">{description}</p>

        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nom du profil (ex. Amphi Sciences)"
          autoFocus
          className="mt-4 w-full rounded-xl border border-white/15 bg-[#0e0f14] px-3.5 py-2.5 text-xs text-[#F2F3F6] placeholder-[#6B707C] outline-none focus:border-white/45"
        />

        <div className="mt-4 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-xs text-[#9EA2AE] transition-colors hover:text-white"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={!name.trim() || saving}
            className="cursor-pointer rounded-xl bg-[#ECEEF2] px-4 py-1.5 text-xs font-semibold text-[#111216] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            Enregistrer
          </button>
        </div>
      </form>
    </div>
  )
}
