export type DeepLinkStatus = 'handled' | 'not-found' | 'error'

export interface DeepLinkResult {
  status: DeepLinkStatus
  message?: string
}

export interface DeepLinkTarget {
  path: string
  query: Record<string, string>
}

export type DeepLinkHandler = (
  target: DeepLinkTarget
) => DeepLinkResult | void | Promise<DeepLinkResult | void>

export interface DeepLinkHost {
  commands: {
    onCommand(callback: (command: string, payload: Record<string, unknown>) => unknown): () => void
  }
}

export interface DeepLinkClipboardHost extends DeepLinkHost {
  clipboard: { writeText(text: string): Promise<void> }
}

export interface BuildPluginDeepLinkOptions {
  phoneOrigin?: string
  scheme?: 'omniscio' | 'agentmc'
}

const VALID_STATUSES: ReadonlySet<string> = new Set(['handled', 'not-found', 'error'])
const MAX_MESSAGE_LENGTH = 300
const PLUGIN_ID_MAX = 100
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/
const FIRST_PRINTABLE_CODE = 32
const DELETE_CODE = 127

function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code < FIRST_PRINTABLE_CODE || code === DELETE_CODE) return true
  }
  return false
}

function readableMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text || text.length > MAX_MESSAGE_LENGTH || hasControlCharacter(text)) return undefined
  return text
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message.slice(0, MAX_MESSAGE_LENGTH)
  return 'The deep link handler failed.'
}

export function normalizeDeepLinkResult(value: unknown): DeepLinkResult {
  if (value === undefined || value === null) return { status: 'handled' }
  if (typeof value !== 'object') {
    return { status: 'error', message: 'The deep link handler returned an unrecognized result.' }
  }
  const candidate = value as { status?: unknown; message?: unknown }
  if (typeof candidate.status !== 'string' || !VALID_STATUSES.has(candidate.status)) {
    return { status: 'error', message: 'The deep link handler returned an unrecognized status.' }
  }
  const message = readableMessage(candidate.message)
  return { status: candidate.status as DeepLinkStatus, ...(message ? { message } : {}) }
}

function readTarget(payload: Record<string, unknown>): DeepLinkTarget {
  const path = typeof payload.path === 'string' ? payload.path : ''
  const query: Record<string, string> = {}
  const rawQuery = payload.query
  if (rawQuery && typeof rawQuery === 'object' && !Array.isArray(rawQuery)) {
    for (const [key, value] of Object.entries(rawQuery as Record<string, unknown>)) {
      if (typeof value === 'string') query[key] = value
    }
  }
  return { path, query }
}

export function onDeepLink(host: DeepLinkHost, handler: DeepLinkHandler): () => void {
  if (!host || typeof host.commands?.onCommand !== 'function') {
    throw new Error('onDeepLink needs the plugin host (window.Omniscio).')
  }
  return host.commands.onCommand((command, payload) => {
    if (command !== 'deep-link') return undefined
    const target = readTarget(payload ?? {})
    return Promise.resolve()
      .then(() => handler(target))
      .then(normalizeDeepLinkResult)
      .catch((error: unknown) => ({ status: 'error' as const, message: errorMessage(error) }))
  })
}

function trimOrigin(origin: string): string | null {
  const base = origin.trim().replace(/\/+$/, '')
  return /^https?:\/\/[^/]+/i.test(base) ? base : null
}

export function buildPluginDeepLink(
  pluginId: string,
  path?: string,
  query?: Record<string, string>,
  options: BuildPluginDeepLinkOptions = {}
): string | null {
  if (typeof pluginId !== 'string' || pluginId.length > PLUGIN_ID_MAX || !PLUGIN_ID_RE.test(pluginId)) {
    return null
  }
  let encodedPath = ''
  if (path) {
    for (const segment of path.split('/').filter((part) => part.length > 0)) {
      if (segment === '.' || segment === '..') return null
      encodedPath += `/${encodeURIComponent(segment)}`
    }
  }
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (!key) continue
    params.set(key, value)
  }
  const queryText = params.toString()
  const scheme = options.scheme === 'agentmc' ? 'agentmc' : 'omniscio'
  const appLink = `${scheme}://plugin/${encodeURIComponent(pluginId)}${encodedPath}${
    queryText ? `?${queryText}` : ''
  }`
  if (options.phoneOrigin === undefined) return appLink
  const origin = trimOrigin(options.phoneOrigin)
  if (!origin) return null
  return `${origin}/#to=${encodeURIComponent(appLink)}`
}

export async function copyPluginDeepLink(
  host: DeepLinkClipboardHost,
  pluginId: string,
  path?: string,
  query?: Record<string, string>,
  options: BuildPluginDeepLinkOptions = {}
): Promise<string | null> {
  const link = buildPluginDeepLink(pluginId, path, query, options)
  if (!link) return null
  await host.clipboard.writeText(link)
  return link
}
