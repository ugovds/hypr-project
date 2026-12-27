import type {
  DisplayConfig,
  ProfileDisplayRule,
  ProjectionMode,
  SavedProfile
} from '../types/display'
import { MOCK_PROFILES } from './mockData'
import { applyProjectionMode, validateAndNormalizeLayout } from '../../electron/hyprland/modeEngine'

export function createDefaultProfiles(): SavedProfile[] {
  return MOCK_PROFILES.map((profile) => ({
    ...profile,
    displays: profile.displays.map((rule) => ({ ...rule }))
  }))
}

export function buildProfileFromDisplays(
  name: string,
  mode: ProjectionMode,
  displays: DisplayConfig[],
  id?: string
): SavedProfile {
  const safeId =
    id ??
    `profile-${name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'custom'}-${Date.now().toString(36)}`

  const rules: ProfileDisplayRule[] = displays.map((d) => ({
    matchDescription: d.description || undefined,
    matchSerial: d.serial || undefined,
    fallbackName: d.name,
    width: d.width,
    height: d.height,
    refreshRate: d.refreshRate,
    x: d.x,
    y: d.y,
    scale: d.scale,
    transform: d.transform,
    disabled: d.disabled,
    mirrorOf: d.mirrorOf
  }))

  return {
    id: safeId,
    name: name.trim(),
    mode,
    displays: rules,
    builtIn: false
  }
}

function findMatchingLiveDisplay(
  rule: ProfileDisplayRule,
  liveDisplays: DisplayConfig[],
  alreadyMatched: Set<string>
): DisplayConfig | undefined {
  const available = liveDisplays.filter((d) => !alreadyMatched.has(d.name))

  if (rule.matchDescription && rule.matchSerial) {
    const exact = available.find(
      (d) => d.description === rule.matchDescription && d.serial === rule.matchSerial
    )
    if (exact) return exact
  }

  if (rule.matchDescription) {
    const byDesc = available.find((d) => {
      if (d.description !== rule.matchDescription) return false
      if (rule.matchSerial && d.serial && d.serial !== rule.matchSerial) return false
      return true
    })
    if (byDesc) return byDesc
  }

  // Only fall back to connector name when the rule didn't require a different specific monitor
  if (!rule.matchDescription && !rule.matchSerial) {
    return available.find((d) => d.name === rule.fallbackName)
  }

  return undefined
}

export function resolveProfileForMonitors(
  profile: SavedProfile,
  liveDisplays: DisplayConfig[]
): { displays: DisplayConfig[]; matchedCount: number; missingCount: number; notice?: string } {
  const result = liveDisplays.map((d) => ({ ...d, availableModes: [...d.availableModes] }))
  const byName = new Map(result.map((d) => [d.name, d]))
  const matchedLiveNames = new Set<string>()
  const ruleNameToLiveName = new Map<string, string>()

  let matchedCount = 0
  let missingCount = 0

  for (const rule of profile.displays) {
    const target = findMatchingLiveDisplay(rule, result, matchedLiveNames)
    if (!target) {
      missingCount += 1
      continue
    }
    matchedLiveNames.add(target.name)
    ruleNameToLiveName.set(rule.fallbackName, target.name)
    matchedCount += 1

    const liveRef = byName.get(target.name)!
    liveRef.width = rule.width
    liveRef.height = rule.height
    liveRef.refreshRate = rule.refreshRate
    liveRef.x = rule.x
    liveRef.y = rule.y
    liveRef.scale = rule.scale
    liveRef.transform = rule.transform
    liveRef.disabled = rule.disabled
    liveRef.mirrorOf = rule.mirrorOf
  }

  // Remap mirrorOf only on matched displays and clear if the saved source was not matched
  for (const d of result) {
    if (!matchedLiveNames.has(d.name)) continue
    if (d.mirrorOf) {
      d.mirrorOf = ruleNameToLiveName.get(d.mirrorOf) ?? null
    }
  }

  // If the profile expects mirror mode and we have unmatched live displays, keep safe mirror topology
  if (matchedCount === 0 && result.length > 0) {
    const applied = applyProjectionMode(result, profile.mode)
    return {
      displays: applied.displays,
      matchedCount: 0,
      missingCount,
      notice: `Écrans du profil « ${profile.name} » absents — mode ${profile.mode} appliqué au mieux.`
    }
  }

  const normalized = validateAndNormalizeLayout(result)
  const notices: string[] = []
  if (missingCount > 0) {
    notices.push(
      `Certains écrans du profil « ${profile.name} » sont absents ou non détectés (${missingCount}).`
    )
  }
  if (normalized.notice) {
    notices.push(normalized.notice)
  }

  return {
    displays: normalized.displays,
    matchedCount,
    missingCount,
    notice: notices.length > 0 ? notices.join(' ') : undefined
  }
}
