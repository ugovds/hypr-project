import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import type { WallpaperInfo } from '../../src/types/display'

const execFileAsync = promisify(execFile)

export function parseSwwwQuery(output: string): string | null {
  if (!output) return null
  const lines = output.split(/\r?\n/)
  for (const line of lines) {
    const match = /image:\s*(.+?)\s*$/i.exec(line)
    if (match && match[1]) {
      return match[1].trim()
    }
  }
  return null
}

function detectMime(path: string, bytes: Buffer): string {
  const ext = extname(path).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'

  // Magic-byte sniffing for extensionless files such as .wallpaper_current
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp'
  }
  return 'image/jpeg'
}

export async function detectWallpaper(opts?: {
  runCommand?: (cmd: string, args: string[]) => Promise<string>
  fallbackPath?: string
  readFileBytes?: (p: string) => Promise<Buffer>
}): Promise<WallpaperInfo> {
  const runCommand =
    opts?.runCommand ??
    (async (cmd: string, args: string[]) => {
      const { stdout } = await execFileAsync(cmd, args, { timeout: 2500 })
      return stdout
    })
  const fallbackPath =
    opts?.fallbackPath ?? join(homedir(), '.config/hypr/wallpaper_effects/.wallpaper_current')
  const readFileBytes = opts?.readFileBytes ?? ((p: string) => readFile(p))

  // 1. Try swww query first
  try {
    const stdout = await runCommand('swww', ['query'])
    const foundPath = parseSwwwQuery(stdout)
    if (foundPath) {
      const bytes = await readFileBytes(foundPath)
      const mime = detectMime(foundPath, bytes)
      return {
        source: 'swww',
        path: foundPath,
        dataUrl: `data:${mime};base64,${bytes.toString('base64')}`
      }
    }
  } catch {
    // Fall through to fallback path
  }

  // 2. Fallback to cached Hyprland wallpaper
  try {
    const bytes = await readFileBytes(fallbackPath)
    const mime = detectMime(fallbackPath, bytes)
    return {
      source: 'fallback',
      path: fallbackPath,
      dataUrl: `data:${mime};base64,${bytes.toString('base64')}`
    }
  } catch {
    return { source: 'none', path: null, dataUrl: null }
  }
}
