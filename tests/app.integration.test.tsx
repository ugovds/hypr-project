import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App'
import { MOCK_DISPLAYS, MOCK_PROFILES, MOCK_WALLPAPER } from '../src/lib/mockData'
import type { DisplayConfig, HyprProjectApi, SavedProfile } from '../src/types/display'

beforeAll(() => {
  // jsdom lacks ResizeObserver & scrollTo used by motion/react and scroll toggle
  if (!('ResizeObserver' in globalThis)) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
  Element.prototype.scrollTo = vi.fn()
})

function createMockTestApi() {
  const displays: DisplayConfig[] = MOCK_DISPLAYS.map((d) => ({ ...d, availableModes: [...d.availableModes] }))
  let profiles: SavedProfile[] = MOCK_PROFILES.map((p) => ({ ...p, displays: p.displays.map((r) => ({ ...r })) }))
  const tickCbs = new Set<(s: number) => void>()

  const api: HyprProjectApi = {
    isMock: false,
    getDisplays: vi.fn(async () => displays),
    getWallpaper: vi.fn(async () => MOCK_WALLPAPER),
    getProfiles: vi.fn(async () => profiles),
    saveProfile: vi.fn(async (p) => {
      const idx = profiles.findIndex((x) => x.id === p.id)
      profiles = idx >= 0 ? profiles.map((x, i) => (i === idx ? p : x)) : [...profiles, p]
      return profiles
    }),
    deleteProfile: vi.fn(async (id) => {
      profiles = profiles.filter((p) => p.id !== id)
      return profiles
    }),
    applyLayout: vi.fn(async () => ({ ok: true, rollbackSeconds: 15, pendingConfirm: true })),
    confirmLayout: vi.fn(async () => ({ ok: true, hookNeeded: true })),
    revertLayout: vi.fn(async () => displays),
    getHookStatus: vi.fn(async () => ({
      hooked: false,
      hyprlandLuaPath: '~/.config/hypr/hyprland.lua',
      monitorsLuaPath: '~/.config/hypr/monitors.lua'
    })),
    installHyprlandHook: vi.fn(async () => ({ ok: true, backupPath: '~/.config/hypr/hyprland.lua.backup' })),
    onMonitorsChanged: () => () => {},
    onRollbackTick: (cb) => {
      tickCbs.add(cb)
      return () => tickCbs.delete(cb)
    },
    onRollbackCompleted: () => () => {}
  }

  return { api, emitTick: (s: number) => tickCbs.forEach((cb) => cb(s)) }
}

describe('App integration', () => {
  it('renders clean monochrome controls without select, pulsing classes, or cadence bar', async () => {
    const { api } = createMockTestApi()
    const { container } = render(<App api={api} />)
    await waitFor(() => expect(screen.getByText('Bureau UWQHD')).toBeInTheDocument())

    expect(container.querySelectorAll('select')).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(/animate-pulse|animate-ping/i)
    expect(screen.queryByText(/cadence/i)).not.toBeInTheDocument()
  })

  it('uses draft-first mode preview and only applies on explicit Appliquer click', async () => {
    const user = userEvent.setup()
    const { api } = createMockTestApi()
    render(<App api={api} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Externe seul/i })).toBeInTheDocument())

    await user.click(screen.getAllByRole('button', { name: /Externe seul/i })[0])
    expect(api.applyLayout).not.toHaveBeenCalled()

    await user.click(screen.getAllByRole('button', { name: 'Appliquer' })[0])
    await waitFor(() => expect(api.applyLayout).toHaveBeenCalledTimes(1))
    expect(screen.getByText(/Retour auto dans 15 s/i)).toBeInTheDocument()
  })

  it('prevents disabling the sole active monitor and shows French guard notice', async () => {
    const user = userEvent.setup()
    const { api } = createMockTestApi()
    render(<App api={api} />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: /PC seul/i })[0]).toBeInTheDocument())

    await user.click(screen.getAllByRole('button', { name: /PC seul/i })[0])
    await user.click(screen.getByRole('button', { name: /Sélectionner Écran intégré/i }))
    await user.click(screen.getByRole('button', { name: /Alimentation de/i }))

    await waitFor(() => expect(screen.getByText(/au moins un écran actif/i)).toBeInTheDocument())
  })

  it('supports saving a new profile via + popover and deleting a custom profile', async () => {
    const user = userEvent.setup()
    const { api } = createMockTestApi()
    render(<App api={api} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer un profil' })).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Enregistrer un profil' }))
    await user.type(screen.getByPlaceholderText(/Nom du profil/i), 'Amphi Nuit')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(api.saveProfile).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Amphi Nuit')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Supprimer le profil Amphi Nuit' }))
    await waitFor(() => expect(api.deleteProfile).toHaveBeenCalledTimes(1))
  })

  it('handles Enter to confirm (opening HyprlandHookDialog when needed) and Esc to revert', async () => {
    const user = userEvent.setup()
    const { api } = createMockTestApi()
    render(<App api={api} />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Appliquer' })[0]).toBeInTheDocument())

    // 1. Apply then Escape -> revert
    await user.click(screen.getAllByRole('button', { name: 'Appliquer' })[0])
    await waitFor(() => expect(screen.getByText(/Retour auto dans 15 s/i)).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(api.revertLayout).toHaveBeenCalledTimes(1))

    // 2. Apply then Enter -> confirm -> hook dialog appears -> install hook
    await user.click(screen.getAllByRole('button', { name: 'Appliquer' })[0])
    await waitFor(() => expect(screen.getByText(/Retour auto dans 15 s/i)).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'Enter' })
    await waitFor(() => expect(api.confirmLayout).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByText(/Charger monitors\.lua/i)).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /Activer au démarrage/i }))
    await waitFor(() => expect(api.installHyprlandHook).toHaveBeenCalledTimes(1))
  })

  it('does not let ConfirmRollbackBar Enter/Escape hijack ProfileSavePopover input', async () => {
    const user = userEvent.setup()
    const { api } = createMockTestApi()
    render(<App api={api} />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Appliquer' })[0]).toBeInTheDocument())

    await user.click(screen.getAllByRole('button', { name: 'Appliquer' })[0])
    await waitFor(() => expect(screen.getByText(/Retour auto dans 15 s/i)).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Enregistrer un profil' }))
    const input = screen.getByPlaceholderText(/Nom du profil/i)
    await user.type(input, 'TestModal{Enter}')

    await waitFor(() => expect(api.saveProfile).toHaveBeenCalledTimes(1))
    expect(api.confirmLayout).not.toHaveBeenCalled()
    expect(screen.getByText(/Retour auto dans 15 s/i)).toBeInTheDocument()
  })

  it('supports renaming a custom profile', async () => {
    const user = userEvent.setup()
    const { api } = createMockTestApi()
    render(<App api={api} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer un profil' })).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Enregistrer un profil' }))
    await user.type(screen.getByPlaceholderText(/Nom du profil/i), 'Ancien Nom')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.getByText('Ancien Nom')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Renommer le profil Ancien Nom' }))
    const renameInput = screen.getByDisplayValue('Ancien Nom')
    await user.clear(renameInput)
    await user.type(renameInput, 'Nouveau Nom')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(screen.getByText('Nouveau Nom')).toBeInTheDocument())
    expect(api.saveProfile).toHaveBeenCalledTimes(2)
  })
})
