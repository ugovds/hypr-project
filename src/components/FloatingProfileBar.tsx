import { motion } from 'motion/react'
import { useState } from 'react'
import type { SavedProfile } from '../types/display'
import { ProfileSavePopover } from './ProfileSavePopover'

interface FloatingProfileBarProps {
  profiles: SavedProfile[]
  activeProfileId: string | null
  scrolledDown: boolean
  onSelectProfile: (id: string) => void
  onSaveProfile: (name: string) => Promise<void>
  onRenameProfile: (id: string, nextName: string) => Promise<void>
  onDeleteProfile: (id: string) => Promise<void>
  onToggleScroll: () => void
}

export function FloatingProfileBar({
  profiles,
  activeProfileId,
  scrolledDown,
  onSelectProfile,
  onSaveProfile,
  onRenameProfile,
  onDeleteProfile,
  onToggleScroll
}: FloatingProfileBarProps) {
  const [saveOpen, setSaveOpen] = useState(false)
  const [renaming, setRenaming] = useState<SavedProfile | null>(null)

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-7 sm:pt-5">
        <div className="chrome-pill pointer-events-auto relative inline-flex flex-wrap items-center gap-0.5 rounded-full p-1">
          {profiles.map((profile) => {
            const isActive = profile.id === activeProfileId
            return (
              <div key={profile.id} className="group relative flex items-center">
                <button
                  type="button"
                  onClick={() => onSelectProfile(profile.id)}
                  className={`relative z-10 cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors sm:px-4 ${
                    isActive ? 'text-[#111216]' : 'text-[#A2A6B2] hover:text-white'
                  } ${!profile.builtIn ? 'pr-11' : ''}`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="profile-pill"
                      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-full bg-[#ECEEF2]"
                    />
                  )}
                  {profile.name}
                </button>
                {!profile.builtIn && (
                  <div className="absolute right-2 z-20 flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Renommer le profil ${profile.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setRenaming(profile)
                      }}
                      className={`cursor-pointer text-xs leading-none transition-colors ${
                        isActive ? 'text-black/55 hover:text-black' : 'text-[#7A7F8B] hover:text-white'
                      }`}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      aria-label={`Supprimer le profil ${profile.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        void onDeleteProfile(profile.id)
                      }}
                      className={`cursor-pointer text-xs leading-none transition-colors ${
                        isActive ? 'text-black/55 hover:text-black' : 'text-[#7A7F8B] hover:text-white'
                      }`}
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            )
          })}

          <button
            type="button"
            aria-label="Enregistrer un profil"
            onClick={() => setSaveOpen(true)}
            className="ml-0.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-sm font-medium text-[#A2A6B2] transition-colors hover:bg-white/10 hover:text-white"
          >
            +
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleScroll}
          className="chrome-pill pointer-events-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium text-[#D0D3DC] transition-colors hover:text-white"
        >
          <span>{scrolledDown ? "Vue d'ensemble" : 'Réglages'}</span>
          <span className="mono-num">{scrolledDown ? '↑' : '↓'}</span>
        </button>
      </div>

      <ProfileSavePopover
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        onSave={onSaveProfile}
      />

      <ProfileSavePopover
        open={renaming !== null}
        title="Renommer le profil"
        description="Choisis un nouveau nom pour ce profil enregistré."
        initialName={renaming?.name ?? ''}
        onClose={() => setRenaming(null)}
        onSave={async (nextName) => {
          if (renaming) {
            await onRenameProfile(renaming.id, nextName)
          }
        }}
      />
    </>
  )
}
