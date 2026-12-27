import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { SavedProfile } from '../../src/types/display'
import {
  buildProfileFromDisplays,
  createDefaultProfiles,
  resolveProfileForMonitors
} from '../../src/lib/profileMatcher'

export { createDefaultProfiles, buildProfileFromDisplays, resolveProfileForMonitors }

async function writeProfilesAtomic(filePath: string, profiles: SavedProfile[]): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  await writeFile(tmpPath, JSON.stringify(profiles, null, 2) + '\n', 'utf-8')
  await rename(tmpPath, filePath)
}

export async function loadProfiles(filePath: string): Promise<SavedProfile[]> {
  try {
    const raw = await readFile(filePath, 'utf-8')
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return createDefaultProfiles()
    }
    return parsed as SavedProfile[]
  } catch {
    return createDefaultProfiles()
  }
}

export async function saveProfile(
  filePath: string,
  profile: SavedProfile
): Promise<SavedProfile[]> {
  const existing = await loadProfiles(filePath)
  const idx = existing.findIndex((p) => p.id === profile.id)
  const updated =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? profile : p))
      : [...existing, profile]
  await writeProfilesAtomic(filePath, updated)
  return updated
}

export async function deleteProfile(filePath: string, id: string): Promise<SavedProfile[]> {
  const existing = await loadProfiles(filePath)
  const filtered = existing.filter((p) => p.id !== id)
  if (filtered.length !== existing.length) {
    await writeProfilesAtomic(filePath, filtered)
  }
  return filtered
}
