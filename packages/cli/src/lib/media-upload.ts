import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { uploadPluginMedia, boundedServerMessage, MarketplaceApiError } from './marketplace-api.js'
import type { StoredToken } from './auth.js'

export const MEDIA_MAX_BYTES = 31 * 1024 * 1024
export const MEDIA_EXTENSIONS = ['mp4', 'm4a', 'mp3', 'jpg', 'png', 'webp'] as const
export type MediaExtension = (typeof MEDIA_EXTENSIONS)[number]

export interface MediaEntry {
  url: string
  sha256: string
  bytes: number
  ext: MediaExtension
}

export type MediaFileOutcome =
  | { kind: 'uploaded'; file: string; entry: MediaEntry }
  | { kind: 'exists'; file: string; entry: MediaEntry }
  | { kind: 'failed'; file: string; reason: string }

export function mediaExtensionOf(file: string): MediaExtension | null {
  const ext = extname(file).replace(/^\./, '').toLowerCase()
  return (MEDIA_EXTENSIONS as readonly string[]).includes(ext) ? (ext as MediaExtension) : null
}

function failed(file: string, reason: string): MediaFileOutcome {
  return { kind: 'failed', file, reason }
}

function describeFailure(err: unknown): string {
  if (err instanceof MarketplaceApiError) {
    if (err.code === 'FORBIDDEN') {
      const fallback = 'your Marketplace developer account is not approved yet; ask a Marketplace admin'
      return boundedServerMessage(err.message.startsWith('HTTP ') ? '' : err.message, fallback)
    }
    return err.message
  }
  return err instanceof Error ? err.message : String(err)
}

async function confirmPublicObject(url: string, expectedBytes: number): Promise<void> {
  const res = await globalThis.fetch(url, { method: 'HEAD' })
  if (!res.ok) throw new Error(`the uploaded file is not readable at ${url} (HTTP ${res.status})`)
  const length = Number(res.headers.get('content-length'))
  if (Number.isFinite(length) && length !== expectedBytes) {
    throw new Error(`the uploaded file is ${length} bytes but the file sent is ${expectedBytes}`)
  }
}

async function uploadOne(token: StoredToken, file: string): Promise<MediaFileOutcome> {
  const ext = mediaExtensionOf(file)
  if (!ext) return failed(file, `unsupported file type; use ${MEDIA_EXTENSIONS.join(', ')}`)
  try {
    const info = await stat(file)
    if (!info.isFile()) return failed(file, 'not a regular file')
    if (info.size === 0) return failed(file, 'the file is empty')
    if (info.size > MEDIA_MAX_BYTES) {
      return failed(file, 'larger than the 31 MB marketplace limit; reduce the file and try again')
    }
    const bytes = await readFile(file)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const result = await uploadPluginMedia(token, { bytes, sha256, ext })
    await confirmPublicObject(result.url, bytes.length)
    return {
      kind: result.state === 'exists' ? 'exists' : 'uploaded',
      file,
      entry: { url: result.url, sha256: result.sha256, bytes: result.bytes, ext }
    }
  } catch (err) {
    return failed(file, describeFailure(err))
  }
}

export async function uploadMediaFiles(
  token: StoredToken,
  files: readonly string[]
): Promise<MediaFileOutcome[]> {
  const outcomes: MediaFileOutcome[] = []
  for (const file of files) outcomes.push(await uploadOne(token, file))
  return outcomes
}

export function entriesOf(outcomes: readonly MediaFileOutcome[]): MediaEntry[] {
  return outcomes.flatMap((outcome) => (outcome.kind === 'failed' ? [] : [outcome.entry]))
}

export function anyFailed(outcomes: readonly MediaFileOutcome[]): boolean {
  return outcomes.some((outcome) => outcome.kind === 'failed')
}
