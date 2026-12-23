import * as fs from 'node:fs'
import * as path from 'node:path'
import { getBaseUrl, type StoredToken } from './auth.js'
import { sendAuthed, type ApiErrorResponse } from './authed-fetch.js'

export class MarketplaceApiError extends Error {
  code: string
  details: unknown[]

  constructor(code: string, message: string, details: unknown[] = []) {
    super(message)
    this.name = 'MarketplaceApiError'
    this.code = code
    this.details = details
  }
}

function authHeaders(token: StoredToken): Record<string, string> {
  return { Authorization: `Bearer ${token.token}` }
}

/** HTTP 426 — this CLI is older than the marketplace's minimum supported client. */
export const UPGRADE_REQUIRED_STATUS = 426

/**
 * Raised when the marketplace refuses this CLI as too old.
 *
 * Separate from a generic {@link MarketplaceApiError} because no amount of retrying, re-auth or
 * waiting fixes it — the only remedy is `npm i -g @omniscio/plugin-cli@latest`. The published CLI
 * has hardcoded its API URL since 1.0.x, so this is the one signal that can tell an old install
 * why it stopped working once the legacy Cloud Functions are switched off.
 */
export class MarketplaceUpgradeRequiredError extends MarketplaceApiError {
  constructor(message: string) {
    super('UPGRADE_REQUIRED', message)
    this.name = 'MarketplaceUpgradeRequiredError'
  }
}

const UPGRADE_REQUIRED_FALLBACK =
  'This version of the Omniscio plugin CLI is too old to use the marketplace. Update it with: npm i -g @omniscio/plugin-cli@latest'

export const MAX_SERVER_MESSAGE_LENGTH = 300

export function boundedServerMessage(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text !== '' && text.length <= MAX_SERVER_MESSAGE_LENGTH) return text
  return fallback
}

const REQUEST_TIMEOUT_MS = 15_000

async function handleResponse<T>(res: Response): Promise<T> {
  if (res.status === UPGRADE_REQUIRED_STATUS) {
    let body: ApiErrorResponse | null = null
    try { body = await res.json() as ApiErrorResponse } catch { /* not JSON */ }
    const serverMessage = boundedServerMessage(body?.message, '')
    const message = serverMessage !== ''
      ? `${serverMessage}\n\nUpdate with: npm i -g @omniscio/plugin-cli@latest`
      : UPGRADE_REQUIRED_FALLBACK
    throw new MarketplaceUpgradeRequiredError(message)
  }

  if (!res.ok) {
    let body: ApiErrorResponse | null = null
    try { body = await res.json() as ApiErrorResponse } catch { /* not JSON */ }
    throw new MarketplaceApiError(
      body?.code ?? `HTTP_${res.status}`,
      boundedServerMessage(body?.message, `HTTP ${res.status} ${res.statusText}`),
      body?.details ?? []
    )
  }
  return res.json() as Promise<T>
}

export interface SecurityFinding {
  ruleId: string
  severity: 'critical' | 'warning' | 'info'
  file: string
  line: number
  snippet: string
}

export interface UploadResult {
  submissionId: string
  status: string
  message?: string
  securityReport?: {
    severitySummary: { critical: number; warning: number; info: number }
    findings: SecurityFinding[]
    externalUrls: string[]
    cdnDependencies: string[]
  }
  validationResults?: {
    passed: boolean
    checks: Array<{ id: string; passed: boolean; message?: string }>
  }
}

export async function uploadPackage(
  token: StoredToken,
  packagePath: string,
  changelog: string
): Promise<UploadResult> {
  const fileBuffer = fs.readFileSync(packagePath)
  const fileName = path.basename(packagePath)

  const res = await sendAuthed(token, (t) => {
    // Rebuilt per attempt: a retry needs its own body, and a large upload is
    // exactly the case that outlives its token.
    const formData = new FormData()
    formData.append('package', new Blob([fileBuffer]), fileName)
    if (changelog) formData.append('changelog', changelog)

    return globalThis.fetch(`${getBaseUrl()}/uploadPlugin`, {
      method: 'POST',
      headers: authHeaders(t),
      body: formData
    })
  })

  return handleResponse(res)
}

export interface MediaUploadInput {
  bytes: Buffer
  sha256: string
  ext: string
}

export interface MediaUploadResult {
  state: 'uploaded' | 'exists'
  url: string
  sha256: string
  bytes: number
  ext: string
}

export async function uploadPluginMedia(
  token: StoredToken,
  input: MediaUploadInput
): Promise<MediaUploadResult> {
  const query = new URLSearchParams({ sha256: input.sha256, ext: input.ext })
  const res = await sendAuthed(token, (t) =>
    globalThis.fetch(`${getBaseUrl()}/uploadPluginMedia?${query.toString()}`, {
      method: 'POST',
      headers: { ...authHeaders(t), 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(input.bytes)
    })
  )
  return handleResponse<MediaUploadResult>(res)
}

export async function getMyPlugins(
  token: StoredToken
): Promise<{ submissions: Array<{ id: string; pluginId: string; version: string; status: string; submittedAt: string; reviewNotes: string | null }> }> {
  const res = await sendAuthed(token, (t) =>
    globalThis.fetch(`${getBaseUrl()}/getMyPlugins`, {
      headers: authHeaders(t),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  )
  return handleResponse(res)
}

export async function getMyPublisherStatus(token: StoredToken): Promise<{ publisherStatus?: unknown }> {
  const res = await sendAuthed(token, (t) =>
    globalThis.fetch(`${getBaseUrl()}/getMyPublisherStatus`, {
      headers: authHeaders(t),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  )
  return handleResponse(res)
}

export async function getRegistry(): Promise<{ plugins: Array<{ id: string; version: string; name: string }> }> {
  const res = await globalThis.fetch(`${getBaseUrl()}/getRegistry`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  return handleResponse(res)
}
