import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import type { WallpaperInfo } from '../../src/types/display'

const execFileAsync = promisify(execFile)
const MAX_WALLPAPER_BYTES = 25 * 1024 * 1024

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

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }
  return 'image/jpeg'
}

export async function detectWallpaper(opts?: {
  runCommand?: (cmd: string, args: string[]) => Promise<string>
  fallbackPath?: string
  readFileBytes?: (p: string) => Promise<Buffer>
  resizeImage?: (bytes: Buffer, mime: string) => { bytes: Buffer; mime: string }
}): Promise<WallpaperInfo> {
  const runCommand =
    opts?.runCommand ??
    (async (cmd: string, args: string[]) => {
      const { stdout } = await execFileAsync(cmd, args, { timeout: 2500 })
      return stdout
    })
  const fallbackPath =
    opts?.fallbackPath ?? join(homedir(), '.config/hypr/wallpaper_effects/.wallpaper_current')

  const defaultRead = async (p: string) => {
    const info = await stat(p)
    if (info.size > MAX_WALLPAPER_BYTES) {
      throw new Error('Wallpaper exceeds size limit')
    }
    return readFile(p)
  }
  const readFileBytes = opts?.readFileBytes ?? defaultRead

  const encode = (source: 'swww' | 'fallback', path: string, rawBytes: Buffer): WallpaperInfo => {
    const rawMime = detectMime(path, rawBytes)
    const processed = opts?.resizeImage
      ? opts.resizeImage(rawBytes, rawMime)
      : { bytes: rawBytes, mime: rawMime }
    return {
      source,
      path,
      dataUrl: `data:${processed.mime};base64,${processed.bytes.toString('base64')}`
    }
  }

  try {
    const stdout = await runCommand('swww', ['query'])
    const foundPath = parseSwwwQuery(stdout)
    if (foundPath) {
      const bytes = await readFileBytes(foundPath)
      return encode('swww', foundPath, bytes)
    }
  } catch {
    // Fall through to fallback path
  }

  try {
    const bytes = await readFileBytes(fallbackPath)
    return encode('fallback', fallbackPath, bytes)
  } catch {
    return { source: 'none', path: null, dataUrl: null }
  }
}
