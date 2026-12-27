import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ProfileDisplayRule, SavedProfile } from '../../src/types/display'
import {
  buildProfileFromDisplays,
  createDefaultProfiles,
  resolveProfileForMonitors
} from '../../src/lib/profileMatcher'

export { createDefaultProfiles, buildProfileFromDisplays, resolveProfileForMonitors }

const VALID_MODES = new Set(['pc', 'extend', 'mirror', 'external'])

function isValidRule(raw: unknown): raw is ProfileDisplayRule {
  if (!raw || typeof raw !== 'object') return false
  const r = raw as Record<string, unknown>
  return (
    typeof r.fallbackName === 'string' &&
    r.fallbackName.length > 0 &&
    typeof r.width === 'number' &&
    Number.isFinite(r.width) &&
    r.width > 0 &&
    typeof r.height === 'number' &&
    Number.isFinite(r.height) &&
    r.height > 0 &&
    typeof r.refreshRate === 'number' &&
    Number.isFinite(r.refreshRate) &&
    r.refreshRate > 0 &&
    typeof r.x === 'number' &&
    Number.isFinite(r.x) &&
    typeof r.y === 'number' &&
    Number.isFinite(r.y) &&
    typeof r.scale === 'number' &&
    Number.isFinite(r.scale) &&
    r.scale > 0 &&
    (r.transform === 0 || r.transform === 1 || r.transform === 2 || r.transform === 3) &&
    typeof r.disabled === 'boolean' &&
    (r.mirrorOf === null || typeof r.mirrorOf === 'string')
  )
}

function isValidProfile(raw: unknown): raw is SavedProfile {
  if (!raw || typeof raw !== 'object') return false
  const p = raw as Record<string, unknown>
  return (
    typeof p.id === 'string' &&
    p.id.length > 0 &&
    typeof p.name === 'string' &&
    p.name.trim().length > 0 &&
    typeof p.mode === 'string' &&
    VALID_MODES.has(p.mode) &&
    Array.isArray(p.displays) &&
    p.displays.every(isValidRule)
  )
}

async function writeProfilesAtomic(filePath: string, profiles: SavedProfile[]): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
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
    const valid = parsed.filter(isValidProfile)
    return valid.length > 0 ? valid : createDefaultProfiles()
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
    idx >= 0 ? existing.map((p, i) => (i === idx ? profile : p)) : [...existing, profile]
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
