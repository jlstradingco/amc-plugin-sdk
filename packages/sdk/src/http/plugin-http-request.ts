export interface PluginHttpRetryOptions {
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  retryNonIdempotent?: boolean
  retryOnTimeout?: boolean
}

export interface PluginHttpRequestOptions {
  method?: string
  signal?: AbortSignal
  timeoutMs?: number
  retry?: number | PluginHttpRetryOptions
}

export interface PluginHttpRequestDeps {
  rand?: () => number
  now?: () => number
}

export type PluginHttpSendOnce = (signal: AbortSignal) => Promise<Response>

export interface PluginHttpInitLike extends RequestInit {
  timeoutMs?: number
  retry?: number | PluginHttpRetryOptions
}

export type PluginHttpFetchImpl = (url: string, init?: RequestInit) => Promise<Response>

export type PluginHttpFetch = (url: string, options?: PluginHttpInitLike) => Promise<Response>

interface NormalizedRetry {
  maxRetries: number
  baseDelayMs: number
  maxDelayMs: number
  retryOnTimeout: boolean
}

interface AttemptOutcome {
  response?: Response
  error?: unknown
  timedOut?: boolean
}

interface AttemptArm {
  controller: AbortController
  race: Promise<never>
  timedOut: () => boolean
  dispose: () => void
}

const MAX_RETRIES_CAP = 5
const MAX_TIMER_MS = 2 ** 31 - 1
const DEFAULT_BASE_DELAY_MS = 500
const DEFAULT_MAX_DELAY_MS = 8000
const RETRYABLE_STATUS = new Set([429])
const SERVER_ERROR_MIN = 500
const SERVER_ERROR_MAX = 599
const GUARD_REFUSAL_PREFIX = 'http.fetch:'
const IDEMPOTENT_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS', 'TRACE'])

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function timeoutError(): DOMException {
  return new DOMException('The operation was aborted due to timeout', 'TimeoutError')
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function delaySetting(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0) return fallback
  return Math.min(value, MAX_TIMER_MS)
}

function timerTimeout(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined
  return Math.max(1, Math.min(Math.floor(value), MAX_TIMER_MS))
}

function normalizeRetry(retry: number | PluginHttpRetryOptions | undefined, method: string): NormalizedRetry | null {
  if (retry === undefined || retry === null) return null
  const raw: PluginHttpRetryOptions = typeof retry === 'number' ? { maxRetries: retry } : retry
  const requested = clampInt(raw.maxRetries, 0, MAX_RETRIES_CAP, 0)
  if (requested <= 0) return null
  if (!IDEMPOTENT_METHODS.has(method) && raw.retryNonIdempotent !== true) return null
  const baseDelayMs = delaySetting(raw.baseDelayMs, DEFAULT_BASE_DELAY_MS)
  const maxDelayMs = Math.max(baseDelayMs, delaySetting(raw.maxDelayMs, DEFAULT_MAX_DELAY_MS))
  return { maxRetries: requested, baseDelayMs, maxDelayMs, retryOnTimeout: raw.retryOnTimeout === true }
}

function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status) || (status >= SERVER_ERROR_MIN && status <= SERVER_ERROR_MAX)
}

function hasName(error: unknown, name: string): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === name
}

function isRetryableThrown(error: unknown, timedOut: boolean, policy: NormalizedRetry): boolean {
  if (hasName(error, 'AbortError')) return false
  if (timedOut || hasName(error, 'TimeoutError')) return policy.retryOnTimeout
  if (error instanceof Error && error.message.startsWith(GUARD_REFUSAL_PREFIX)) return false
  return true
}

type HeaderBag = Headers | Record<string, string | string[] | undefined> | undefined | null

const HTTP_DATE_MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11
}
const MAX_SERVER_SUPPLIED_DELAY_MS = 5 * 60 * 1000

function firstHeader(headers: HeaderBag, names: readonly string[]): { value: string; name: string } | undefined {
  if (!headers) return undefined
  const maybeGet = (headers as Headers).get
  if (typeof maybeGet === 'function') {
    for (const name of names) {
      const value = maybeGet.call(headers, name)
      if (value != null) return { value, name: name.toLowerCase() }
    }
    return undefined
  }
  const bag = headers as Record<string, string | string[] | undefined>
  for (const name of names) {
    const key = Object.keys(bag).find((entry) => entry.toLowerCase() === name.toLowerCase())
    if (key === undefined) continue
    const value = bag[key]
    const text = Array.isArray(value) ? value[0] : value
    if (text != null) return { value: text, name: name.toLowerCase() }
  }
  return undefined
}

function httpDateToMs(yearStr: string, monStr: string, dayStr: string, hh: string, mm: string, ss: string): number | null {
  const month = HTTP_DATE_MONTHS[monStr.toLowerCase()]
  if (month === undefined) return null
  let year = Number(yearStr)
  if (yearStr.length === 2) year += year <= 69 ? 2000 : 1900
  return Date.UTC(year, month, Number(dayStr), Number(hh), Number(mm), Number(ss))
}

function parseHttpDateMs(value: string): number | null {
  const dayFirst = /^[A-Za-z]{3,9}, (\d{2})[ -]([A-Za-z]{3})[ -](\d{4}|\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(value)
  if (dayFirst) {
    return httpDateToMs(dayFirst[3] ?? '', dayFirst[2] ?? '', dayFirst[1] ?? '', dayFirst[4] ?? '', dayFirst[5] ?? '', dayFirst[6] ?? '')
  }
  const asctime = /^[A-Za-z]{3} ([A-Za-z]{3}) {1,2}(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(value)
  if (asctime) {
    return httpDateToMs(asctime[6] ?? '', asctime[1] ?? '', asctime[2] ?? '', asctime[3] ?? '', asctime[4] ?? '', asctime[5] ?? '')
  }
  return null
}

function parseRetryAfterMs(
  headers: HeaderBag,
  now: number = Date.now(),
  headerNames: readonly string[] = ['retry-after'],
  maxMs: number = MAX_SERVER_SUPPLIED_DELAY_MS,
  epochSecondsHeaderNames: readonly string[] = []
): number | null {
  const found = firstHeader(headers, headerNames)
  if (found === undefined || found.value.trim() === '') return null
  const trimmed = found.value.trim()
  const clamp = (ms: number): number => Math.min(ms, maxMs)
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed)
    if (epochSecondsHeaderNames.some((name) => name.toLowerCase() === found.name)) return clamp(Math.max(0, seconds * 1000 - now))
    return clamp(seconds * 1000)
  }
  const when = parseHttpDateMs(trimmed) ?? Date.parse(trimmed)
  if (Number.isNaN(when)) return null
  return clamp(Math.max(0, when - now))
}

function withJitter(ms: number, rand: () => number = Math.random): number {
  if (ms <= 0) return 0
  return ms + Math.floor(rand() * ms * 0.25)
}

function computeBackoffCeilingMs(attempt: number, options: { baseMs?: number; maxMs?: number } = {}): number {
  const baseMs = options.baseMs ?? DEFAULT_BASE_DELAY_MS
  const maxMs = options.maxMs ?? DEFAULT_MAX_DELAY_MS
  return Math.min(baseMs * 2 ** Math.max(0, attempt - 1), maxMs)
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onAbort = (): void => {
      if (timer !== undefined) clearTimeout(timer)
      reject(abortError())
    }
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, Math.max(0, ms))
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function backoffDelay(attempt: number, policy: NormalizedRetry, deps: PluginHttpRequestDeps): number {
  const ceiling = computeBackoffCeilingMs(attempt, { baseMs: policy.baseDelayMs, maxMs: policy.maxDelayMs })
  return Math.min(policy.maxDelayMs, withJitter(ceiling, deps.rand))
}

function responseDelay(response: Response, attempt: number, policy: NormalizedRetry, deps: PluginHttpRequestDeps): number {
  const now = deps.now ?? Date.now
  const asked = parseRetryAfterMs(response.headers, now(), ['retry-after'], policy.maxDelayMs)
  if (asked === null) return backoffDelay(attempt, policy, deps)
  return Math.min(policy.maxDelayMs, withJitter(asked, deps.rand))
}

function armAttempt(callerSignal: AbortSignal | undefined, timeoutMs: number | undefined): AttemptArm {
  const controller = new AbortController()
  let timedOut = false
  let rejectRace: (error: unknown) => void = () => {}
  const race = new Promise<never>((_resolve, reject) => {
    rejectRace = reject
  })
  const onCallerAbort = (): void => {
    controller.abort()
    rejectRace(abortError())
  }
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true })
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
    timedOut = true
    controller.abort()
    rejectRace(timeoutError())
  }, timeoutMs)
  return {
    controller,
    race,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer)
      callerSignal?.removeEventListener('abort', onCallerAbort)
    }
  }
}

async function runAttempt(
  send: PluginHttpSendOnce,
  timeoutMs: number | undefined,
  callerSignal: AbortSignal | undefined
): Promise<AttemptOutcome> {
  if (callerSignal?.aborted) throw abortError()
  const arm = armAttempt(callerSignal, timerTimeout(timeoutMs))
  let work: Promise<Response>
  try {
    work = Promise.resolve(send(arm.controller.signal))
  } catch (error) {
    work = Promise.reject(error)
  }
  try {
    return { response: await Promise.race([work, arm.race]) }
  } catch (error) {
    if (arm.timedOut()) return { error: timeoutError(), timedOut: true }
    return { error, timedOut: false }
  } finally {
    arm.dispose()
  }
}

export async function runPluginHttpRequest(
  send: PluginHttpSendOnce,
  options: PluginHttpRequestOptions = {},
  deps: PluginHttpRequestDeps = {}
): Promise<Response> {
  const method = (options.method ?? 'GET').toUpperCase()
  const policy = normalizeRetry(options.retry, method)
  const maxRetries = policy?.maxRetries ?? 0
  for (let attempt = 0; ; attempt += 1) {
    const outcome = await runAttempt(send, options.timeoutMs, options.signal)
    if (outcome.response !== undefined) {
      const retryStatus = policy !== null && attempt < maxRetries && isRetryableStatus(outcome.response.status)
      if (!retryStatus) return outcome.response
      await pause(responseDelay(outcome.response, attempt + 1, policy, deps), options.signal)
      continue
    }
    const retryable =
      policy !== null &&
      attempt < maxRetries &&
      isRetryableThrown(outcome.error, outcome.timedOut === true, policy)
    if (!retryable) throw outcome.error
    await pause(backoffDelay(attempt + 1, policy, deps), options.signal)
  }
}

export function requestPolicyOf(init: unknown): PluginHttpRequestOptions {
  const src = (init ?? {}) as Record<string, unknown>
  const policy: PluginHttpRequestOptions = {}
  if (typeof src.method === 'string') policy.method = src.method
  if (src.signal instanceof AbortSignal) policy.signal = src.signal
  if (typeof src.timeoutMs === 'number' && Number.isFinite(src.timeoutMs) && src.timeoutMs > 0) {
    policy.timeoutMs = src.timeoutMs
  }
  if (typeof src.retry === 'number' || (src.retry !== null && typeof src.retry === 'object')) {
    policy.retry = src.retry as number | PluginHttpRetryOptions
  }
  return policy
}

export function policyWidensFetch(policy: PluginHttpRequestOptions): boolean {
  if (policy.timeoutMs !== undefined) return true
  if (typeof policy.retry === 'number') return policy.retry > 0
  return policy.retry !== undefined
}

function strippedInit(init: PluginHttpInitLike | undefined, signal: AbortSignal): RequestInit {
  const out: RequestInit = { signal }
  if (init === undefined) return out
  const fields: Array<keyof RequestInit> = [
    'method',
    'headers',
    'body',
    'redirect',
    'cache',
    'credentials',
    'integrity',
    'keepalive',
    'mode',
    'referrer',
    'referrerPolicy'
  ]
  for (const field of fields) {
    const value = init[field]
    if (value !== undefined) Object.assign(out, { [field]: value })
  }
  return out
}

export function createPluginHttpFetch(fetchImpl: PluginHttpFetchImpl, deps: PluginHttpRequestDeps = {}): PluginHttpFetch {
  return (url: string, options?: PluginHttpInitLike): Promise<Response> => {
    const policy = requestPolicyOf(options)
    if (!policyWidensFetch(policy)) return fetchImpl(url, options)
    return runPluginHttpRequest((signal) => fetchImpl(url, strippedInit(options, signal)), policy, deps)
  }
}
