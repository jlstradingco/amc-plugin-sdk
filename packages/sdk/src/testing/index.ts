/**
 * Test harness for Omniscio plugins. Import from '@omniscio/plugin-sdk/testing' in a
 * vitest / jest test to get a faithful in-memory PluginContext plus capture
 * surfaces, so a backend's activate() logic can be exercised without AMC or
 * Electron.
 *
 *   import { createTestContext } from '@omniscio/plugin-sdk/testing'
 *   import activate from '../src/backend'
 *
 *   const h = createTestContext({ settings: { apiKey: 'x' } })
 *   const be = activate(h.ctx)
 *   be.onEnable?.()
 *   expect(h.toasts).toHaveLength(1)
 */

import type {
  PluginContext,
  PluginSessionRevealResult,
  PluginFileEncoding,
  CliHandler,
  CliRequest,
  CliResponse,
  SidebarItem,
  AnyWidgetSpec,
  WidgetSelector,
  PluginBackendWidget,
  PluginInbox,
  PluginAlertAck,
  InboxItem,
  InboxDismissal,
  PluginAuthUser,
  PluginAuthSession,
  WorkerTokenResult,
  PluginAiStructuredRequest,
  PluginDbRow,
  PluginEngineCatalog,
  Recording,
  QueryOptions,
  SessionMessage,
  SpendReportBreakdown,
  PluginRpc,
  PluginHost,
  CoreSession,
  CoreProject,
  CoreMessage,
  PluginEmailMessage,
  PluginEmailSendResult,
  PluginEmailSchedule,
  PluginEmailSender,
  PluginSmsMessage,
  PluginSmsSendResult,
  PluginSmsStatus,
  PluginEncryptionStatus,
  PluginPickedItemResult,
  PluginMember,
  PluginLaunchRequest,
  PluginLaunchResult,
  PluginOAuthRequest,
  PluginOAuthResult,
  PluginChannelConnectOptions,
  PluginChannelEvent
} from '../types/index.js'
import type {
  BridgeAiAvailability,
  BridgeAiStrictAvailability,
  BridgeAiUsage,
  BridgeImageRefusal,
  BridgeImageSpend,
  BridgeTextCompletionRequest,
  BridgeTextCompletionResult
} from '../types/bridge.js'
import type {
  AppClonerStudyStatus,
  PluginAppCloner,
  PluginAdsLedger,
  PluginAgentToolStatus,
  PluginBrandRef,
  PluginLabelImageJob,
  PluginMediaKey,
  PluginMediaKeyResult,
  PluginYouTubeKeySetupStatus,
  PluginPrintJobResult,
  PluginPrinter,
  PluginPullRequestLink,
  PluginPullRequestState,
  PluginRawJob,
  PluginSessionLinkPullRequestInput,
  PluginSessionLinkPullRequestResult,
  PluginChannels
} from '../types/context.js'
import { assertPluginCronRegistration } from '../validators/cron-schedule.js'
import { validateSidebarItems } from '../validators/sidebar-items.js'
import { createPluginHttpFetch } from '../http/plugin-http-request.js'

export { createPluginHttpFetch, runPluginHttpRequest } from '../http/plugin-http-request.js'
export type {
  PluginHttpRequestDeps,
  PluginHttpRequestOptions,
  PluginHttpRetryOptions
} from '../http/plugin-http-request.js'

export { createRpcDouble } from './rpc-double.js'
export type { RpcDouble } from './rpc-double.js'
export { checkForgedRowsAreInert, describeForgedRowsAreInert } from './forged-rows.js'
export type { ForgedRowsOptions, TestApi } from './forged-rows.js'

/** The status shape a study reports: running while it has workers, and nothing has failed yet. */
function appClonerStatus(studyId: string, workers: number): AppClonerStudyStatus {
  return {
    studyId,
    running: workers > 0,
    signInOpen: false,
    workers,
    writeLockHeld: false,
    lastError: null
  }
}

/** Zeroed spend breakdown — the shape a brand-new install reports. */
function emptySpendBreakdown(): SpendReportBreakdown {
  // `codingOutOfPocket` is a SEPARATE real-money term: a window's true
  // out-of-pocket is `outOfPocket + codingOutOfPocket`, never just the former.
  const zeroWindow = { codingValue: 0, backgroundTotal: 0, outOfPocket: 0, codingOutOfPocket: 0 }
  return {
    generatedAt: new Date(0).toISOString(),
    windows: { yesterday: { ...zeroWindow }, week: { ...zeroWindow }, month: { ...zeroWindow } },
    codingEngines: [],
    backgroundFeatures: [],
    notableCharges: []
  }
}

export interface CapturedLog {
  level: 'info' | 'warn' | 'error' | 'debug'
  message: string
  args: unknown[]
}

export interface TestContextOptions {
  pluginId?: string
  pluginVersion?: string
  dataDir?: string
  /** Seed values for ctx.settings.get / getAll. */
  settings?: Record<string, unknown>
  /** Injected fetch for ctx.http.fetch. Without it, http.fetch rejects. */
  fetch?: (url: string, options?: RequestInit) => Promise<Response>
  /** Override ctx.ai responses. */
  ai?: {
    generateMessage?: (systemPrompt: string, userPrompt: string) => Promise<string> | string
    generateTextViaSubscription?: (systemPrompt: string, userPrompt: string) => Promise<string> | string
    listEngines?: () => Promise<PluginEngineCatalog> | PluginEngineCatalog
    generateTitle?: (text: string) => Promise<string> | string
    /** Defaults to true, so a plugin gating on it takes the configured path. */
    isConfigured?: () => Promise<boolean> | boolean
    /**
     * Stub structured generation. Without an override the harness echoes an
     * empty object — enough to satisfy the call, but a plugin asserting on real
     * fields should supply its own shape here.
     */
    generateStructured?: (opts: PluginAiStructuredRequest) => Promise<unknown> | unknown
    /** Defaults to the API-key route with a zero price, so a plugin that checks first goes on to ask. */
    availability?: () => Promise<BridgeAiAvailability> | BridgeAiAvailability
    /** Defaults to an empty month on the API-key route with no limit. */
    usage?: () => Promise<BridgeAiUsage> | BridgeAiUsage
    /** Without an override the harness answers `ok: true` with an echo of the prompt. */
    completeText?: (request: BridgeTextCompletionRequest) => Promise<BridgeTextCompletionResult> | BridgeTextCompletionResult
    getImageSpend?: () => Promise<BridgeImageSpend | BridgeImageRefusal> | BridgeImageSpend | BridgeImageRefusal
  }
  /** Seed an authenticated user / session. */
  auth?: {
    user?: PluginAuthUser | null
    googleIdToken?: string | null
    session?: PluginAuthSession | null
    workerToken?: WorkerTokenResult
  }
  // NOTE: no tts / sessionHistory / firebase seeding options. Those namespaces
  // are webview-only and are no longer on PluginContext, so an option to seed
  // them would be accepted and then do nothing.
  spend?: Partial<SpendReportBreakdown>
  /**
   * Install a panel-to-backend channel as `ctx.rpc` — usually `createRpcDouble().rpc`. Without
   * it `ctx.rpc` is absent, exactly as on an Omniscio older than v0.1.92.
   */
  rpc?: PluginRpc
  /** Install `ctx.host`. Without it `ctx.host` is absent, as on every released Omniscio so far. */
  host?: PluginHost
  /**
   * Seed `ctx.core` (the `coreRead` permission). Empty by default, like a brand-new
   * install. `messages` is keyed by session id; the mock applies the host's
   * 200-message cap and `window` rule, and answers `null` / `[]` for ids it was
   * not given, as the host does for an unknown session.
   */
  core?: {
    sessions?: CoreSession[]
    projects?: CoreProject[]
    messages?: Record<string, CoreMessage[]>
  }
  email?: (message: PluginEmailMessage) => PluginEmailSendResult | Promise<PluginEmailSendResult>
  emailSender?: PluginEmailSender
  sms?: (message: PluginSmsMessage) => PluginSmsSendResult | Promise<PluginSmsSendResult>
  smsStatus?: PluginSmsStatus
  encryptionStatus?: PluginEncryptionStatus | (() => PluginEncryptionStatus | Promise<PluginEncryptionStatus>)
  pickedItem?: (request: { kind: 'transcript' | 'email-thread' }) => PluginPickedItemResult | Promise<PluginPickedItemResult>
  members?: PluginMember[]
  /** Seed `ctx.brands.list()`. Every other brands call answers the empty, not-ready shape. */
  brands?: PluginBrandRef[]
  launch?: (request: PluginLaunchRequest) => PluginLaunchResult | Promise<PluginLaunchResult>
  /** Without an override every media key press answers `{ ok: true }`. */
  media?: (key: PluginMediaKey) => PluginMediaKeyResult | Promise<PluginMediaKeyResult>
  /** What `ctx.youtube.keySetupStatus()` answers, in order; the last one repeats. Without it the setup is idle. */
  youtubeKeySetup?: PluginYouTubeKeySetupStatus[]
  /** Answers `ctx.cardService.call(fn, args)`. Without it every call answers `null`. */
  cardService?: (fn: string, args?: unknown) => unknown | Promise<unknown>
  agentTools?: PluginAgentToolStatus[]
  /** Seed `ctx.print.listPrinters()`. Without it the computer has no printers. */
  printers?: PluginPrinter[]
  /** Without an override every print job answers `status: 'spooled'` for the printer it named. */
  printJob?: (job: PluginLabelImageJob | PluginRawJob) => PluginPrintJobResult | Promise<PluginPrintJobResult>
  oauth?: (request: PluginOAuthRequest) => PluginOAuthResult | Promise<PluginOAuthResult>
  /** Answers `ctx.adsLedger.call(name, data)`. Without it `ctx.adsLedger` is absent. */
  adsLedger?: PluginAdsLedger
  db?: {
    /**
     * What `ctx.db.stats()` reports as its `method`. Defaults to 'payload-estimate',
     * which is what an in-memory store can honestly measure — seed 'dbstat' to exercise
     * the page-accurate branch the host takes on a healthy install. Only the flag
     * changes; the byte figures are an estimate either way.
     */
    statsMethod?: 'dbstat' | 'payload-estimate'
  }
  manifest?: unknown
}

export interface TestHarness {
  ctx: PluginContext
  /** Captured ctx.toast.show calls. */
  toasts: Array<{
    message: string
    type?: 'info' | 'success' | 'warning' | 'error'
    durationMs?: number
  }>
  /** Captured ctx.toast.notify calls. */
  notifications: Array<{ title: string; body?: string }>
  /** Captured ctx.inbox.postAlert calls. */
  inboxAlerts: Array<{ title: string; body: string; dedupKey?: string; openPlugin?: boolean }>
  /** Captured ctx.inbox.resolveAlert calls, in the order the plugin made them. */
  inboxResolved: Array<{ dedupKey: string; openPlugin?: boolean }>
  /**
   * Captured ctx.sessions.linkPullRequest calls, in the order the plugin made
   * them. The link each call produced is the harness's stored state, so a test
   * can also assert on the ANSWER; this is here for the call itself (what URL,
   * which session, whether it asked to re-link a dismissed pull request).
   */
  pullRequestLinks: Array<{ sessionId: string; url: string; refresh?: boolean }>
  /** Captured ctx.log.* calls. */
  logs: CapturedLog[]
  /** Captured ctx.events.emit calls. */
  emittedEvents: Array<{ channel: string; data: unknown }>
  /** Latest ctx.sidebar.setBadge value (null until set, and `null` also means
   *  the plugin explicitly CLEARED it). A string is legal host-side too. */
  sidebarBadge: number | string | null
  /** Latest ctx.sidebar.setItems value. */
  sidebarItems: SidebarItem[]
  /** Latest ctx.widget.set spec per widget, keyed by widgetId (`''` for the default widget). A clear removes it; a clear with no selector removes every one. */
  widgetSpecs: Record<string, AnyWidgetSpec>
  /** Every ctx.widget.clear call in order, as the widgetId cleared (`''` for the default widget). */
  widgetCleared: string[]
  /** Latest ctx.inbox.setItems value. */
  inboxItems: InboxItem[]
  sentEmails: PluginEmailMessage[]
  sentTexts: PluginSmsMessage[]
  scheduledEmails: PluginEmailSchedule[]
  pickedItemRequests: { kind: 'transcript' | 'email-thread' }[]
  launches: PluginLaunchRequest[]
  /** Captured ctx.media.sendKey calls, in order. */
  mediaKeys: PluginMediaKey[]
  /** Captured ctx.youtube.startKeySetup options, in order. */
  /** Captured ctx.cardService.call requests, in order. */
  cardServiceCalls: Array<{ fn: string; args?: unknown }>
  youtubeKeySetupStarts: Array<{ projectIdHint?: string | null } | undefined>
  /** How many times ctx.youtube.cancelKeySetup ran. */
  youtubeKeySetupCancels: number
  agentToolRetries: number
  /** Captured ctx.print jobs, in order, with the method that sent each one. */
  printJobs: Array<{ kind: 'labelImage'; job: PluginLabelImageJob } | { kind: 'raw'; job: PluginRawJob }>
  /** Captured ctx.appCloner calls, in order: the method and the arguments it was given. */
  appClonerCalls: Array<{ method: keyof PluginAppCloner; args: readonly unknown[] }>
  oauthRequests: PluginOAuthRequest[]
  channelConnects: Array<{ options: PluginChannelConnectOptions; channelId: string }>
  emitChannelEvent(channelId: string, event: PluginChannelEvent): void
  channelSends: Array<{ channelId: string; data: unknown }>
  dismissInboxItem(itemId: string, dismissed?: boolean): void
  /** Trigger a registered cron handler by id. */
  runCron(id: string): Promise<void>
  /** Invoke a registered CLI handler; returns 404 if unregistered. */
  callCli(path: string, req: CliRequest): Promise<CliResponse>
}

/**
 * Why `ctx.workspace` is a wall of rejections rather than a working fake.
 *
 * The reason CHANGED on 2026-08-11 and the distinction matters. It used to be
 * "the host has no workspace namespace"; the host shipped one on 2026-08-05 and
 * this harness went on rejecting for six days while telling authors a falsehood.
 * It still rejects, but now for a narrower and honest reason:
 *
 * `ctx.workspace` reaches the user's REAL checkouts, and every method is gated
 * by machinery this harness cannot reproduce — a per-project runtime grant the
 * user makes and can revoke, a native confirm dialog on `deleteFile` and on
 * almost every `run`, single-flight refusals per (plugin, method, project), and
 * a walker that silently truncates. An in-memory fake would model none of that,
 * so a green test against it would predict nothing about production. That is
 * exactly how `ctx.events` stayed broken for months: this harness implemented it
 * as a real EventEmitter, so unit tests were green the whole time the production
 * path was dead in both directions.
 *
 * So a test that needs workspace injects its own double and thereby states, in
 * its own source, which host behaviours it is choosing to assume.
 *
 * The method list below is the host's real one (18 methods, derived from
 * WORKSPACE_SCHEMAS at origin/master@e4f85b5edc) — a fake that refuses still has
 * to refuse the RIGHT surface, or a typo'd call fails for the wrong reason.
 */
const WORKSPACE_NOT_FAKEABLE =
  'ctx.workspace is implemented by the AMC host, but this test harness does not ' +
  'fake it: the capability is gated by a per-project runtime grant, native ' +
  'confirm dialogs, and single-flight limits that an in-memory double cannot ' +
  'reproduce, so a passing test against a fake would be evidence of nothing. ' +
  'Inject your own double for the methods your test needs.'

const PROCESS_NOT_FAKEABLE =
  'ctx.process is implemented by the AMC host, but this test harness does not ' +
  'fake it: running a program is gated by the host and the real operating ' +
  'system, so a passing test against a fake would be evidence of nothing. ' +
  'Inject your own double for the methods your test needs.'

function processNotFakeable(): PluginContext['process'] {
  const reject = (): Promise<never> => Promise.reject(new Error(PROCESS_NOT_FAKEABLE))
  const unsubscribe = (): void => {}
  return {
    exec: reject,
    spawn: reject,
    kill: reject,
    write: reject,
    closeStdin: reject,
    onOutput: () => unsubscribe,
    onExit: () => unsubscribe
  }
}

/** Every method rejects. Kept in sync with the dev-shell's identical stub. */
function workspaceNotFakeable(): PluginContext['workspace'] {
  // One nullary thunk reused for all 18 methods: it is assignable to every
  // signature (fewer params is fine, and Promise<never> satisfies any Promise<T>)
  // and declares no parameter, so `noUnusedParameters` has nothing to complain
  // about.
  const reject = (): Promise<never> => Promise.reject(new Error(WORKSPACE_NOT_FAKEABLE))
  return {
    listProjects: reject,
    listWorktrees: reject,
    requestAccess: reject,
    resolve: reject,
    glob: reject,
    stat: reject,
    exists: reject,
    findInstructionFiles: reject,
    readFile: reject,
    readFiles: reject,
    writeFile: reject,
    writeFiles: reject,
    mkdir: reject,
    deleteFile: reject,
    run: reject,
    // The exec JOB path. Refused for the same reason as the rest, plus one of
    // its own: a fake job would have to invent a lifecycle (idle watchdog,
    // cursors, truncation) that is the entire thing worth testing.
    exec: reject,
    execStatus: reject,
    execResults: reject,
    execCancel: reject
  }
}

function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Serialized payload size, the same quantity the host's `payload-estimate` fallback
 * measures. Deliberately NOT a page/allocation figure: indexes and page slack have no
 * meaning in a Map, and reporting one would make `stats()` look page-accurate here and
 * disagree with a real host.
 *
 * Exported so the dev shell measures bytes the same way — one definition of a
 * host-parity measurement, the same rule that keeps `createMockSessionMessage` here.
 */
export function estimatePayloadBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? '').length
}

/** Omniscio's page bounds for `ctx.db.query` (`plugin-storage.ts`). */
const HOST_QUERY_PAGE = { defaultLimit: 100, maxLimit: 10_000, maxOffset: 1_000_000 } as const

/**
 * The page Omniscio returns for a query's `limit` and `offset`: 100 rows when no limit is given,
 * never more than 10,000, and an offset only when one is given, never past 1,000,000. Values are
 * truncated to whole numbers; one that is not a number falls back to the default.
 *
 * Exported so the dev shell pages the same way — a plugin that reads one page where it needs all
 * of them must fail its tests here, not in front of a user.
 */
export function hostQueryPage(options?: Pick<QueryOptions, 'limit' | 'offset'>): { offset: number; limit: number } {
  const { defaultLimit, maxLimit, maxOffset } = HOST_QUERY_PAGE
  const limit = clamp(wholeNumberOr(options?.limit ?? defaultLimit, defaultLimit), 1, maxLimit)
  const offset = options?.offset ? clamp(wholeNumberOr(options.offset, 0), 0, maxOffset) : 0
  return { offset, limit }
}

/** The host's per-call ceiling on `ctx.core.messages.list`. */
const CORE_MESSAGES_CAP = 200

/**
 * The messages Omniscio returns for `ctx.core.messages.list`: the first N in transcript order,
 * where `window` can lower the 200-message cap but never raise it. A value that is not a positive
 * number below the cap means the cap.
 *
 * Exported so the dev shell reads them the same way — one definition of the host's rule, like
 * `hostQueryPage` above.
 */
export function coreMessagesPage(messages: CoreMessage[], window?: number): CoreMessage[] {
  const cap =
    typeof window === 'number' && window > 0 && window < CORE_MESSAGES_CAP
      ? window
      : CORE_MESSAGES_CAP
  return messages.slice(0, cap)
}

function wholeNumberOr(value: unknown, fallback: number): number {
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) ? n : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

interface ColumnRange {
  readonly gte?: unknown
  readonly lte?: unknown
}

function isColumnRange(value: unknown): value is ColumnRange {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const keys = Object.keys(value)
  return keys.length > 0 && keys.every((key) => key === 'gte' || key === 'lte')
}

function isOrdered(held: unknown, bound: unknown, direction: 'above' | 'below'): boolean {
  if (typeof held === 'string' && typeof bound === 'string') return direction === 'above' ? held >= bound : held <= bound
  if (typeof held === 'number' && typeof bound === 'number') return direction === 'above' ? held >= bound : held <= bound
  return false
}

function matchesColumn(held: unknown, expected: unknown): boolean {
  if (!isColumnRange(expected)) return held === expected
  if ('gte' in expected && !isOrdered(held, expected.gte, 'above')) return false
  if ('lte' in expected && !isOrdered(held, expected.lte, 'below')) return false
  return true
}

function matchesWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true
  return Object.entries(where).every(([k, v]) => matchesColumn(row[k], v))
}

function applyQuery<T extends Record<string, unknown>>(
  rows: T[],
  options?: QueryOptions
): T[] {
  let out = rows.filter((r) => matchesWhere(r, options?.where))
  if (options?.orderBy) {
    const entries = Object.entries(options.orderBy)
    for (const [, direction] of entries) {
      if (direction !== 'asc' && direction !== 'desc') {
        throw new Error(
          "plugin-storage: invalid orderBy - map a column name to 'asc' or 'desc' (e.g. { created_at: 'desc' })"
        )
      }
    }
    if (entries.length > 0) {
      const lastDir = entries[entries.length - 1][1] === 'desc' ? -1 : 1
      out = out
        .map((row, index) => ({ row, index }))
        .sort((a, b) => {
          for (const [key, direction] of entries) {
            const dir = direction === 'desc' ? -1 : 1
            const av = a.row[key]
            const bv = b.row[key]
            if (av === bv) continue
            if (av === undefined || av === null) return -1 * dir
            if (bv === undefined || bv === null) return 1 * dir
            return (av < bv ? -1 : 1) * dir
          }
          return (a.index - b.index) * lastDir
        })
        .map((entry) => entry.row)
    }
  }
  const { offset, limit } = hostQueryPage(options)
  return out.slice(offset, offset + limit)
}

function upsertConflicts(
  row: Record<string, unknown>,
  conflictColumns: readonly string[],
  data: Record<string, unknown>
): boolean {
  return conflictColumns.every(
    (column) => data[column] !== null && data[column] !== undefined && row[column] === data[column]
  )
}

/**
 * Build one message row in the shape `ctx.sessions.getMessages()` really returns.
 *
 * Shared by this harness and the dev shell's mock so there is ONE definition of
 * the backend row. That matters more than the line count it saves: this surface
 * names the body `text` while both webview surfaces name it `content`, and a
 * mock that drifts from the host teaches plugin authors the wrong field — the
 * exact failure this SDK's parity tests exist to prevent.
 *
 * Exported so a plugin author hand-rolling a session mock gets the real shape
 * too, instead of inventing a fourth one.
 *
 * @param idPrefix distinguishes rows per harness, e.g. `'test-message'`.
 * @param index    1-based position in the session's transcript.
 */
export function createMockSessionMessage(
  idPrefix: string,
  index: number,
  text: string,
  role: SessionMessage['role'] = 'user'
): SessionMessage {
  return {
    id: `${idPrefix}-${index}`,
    role,
    text,
    answer: text,
    partial: false,
    timestamp: new Date().toISOString(),
    cursor: `${idPrefix}:${index}`
  }
}

export const SESSION_MESSAGE_PAGE_DEFAULT = 500
export const SESSION_MESSAGE_PAGE_MAX = 10_000

export function pageSessionMessages(
  messages: readonly SessionMessage[],
  opts?: { after?: string; limit?: number }
): SessionMessage[] {
  let start = 0
  if (opts?.after) {
    const at = messages.findIndex((row) => row.cursor === opts.after)
    if (at < 0) {
      throw new Error('That message cursor is not valid. Omit it to read from the start.')
    }
    start = at + 1
  }
  const requested = opts?.limit === undefined ? SESSION_MESSAGE_PAGE_DEFAULT : Math.trunc(opts.limit) || 1
  const take = Math.min(Math.max(1, requested), SESSION_MESSAGE_PAGE_MAX)
  return messages.slice(start, start + take)
}

export function listDirNames(paths: Iterable<string>, relativePath = ''): string[] {
  const dir = relativePath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
  const prefix = dir === '' ? '' : `${dir}/`
  const names = new Set<string>()
  for (const path of paths) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    if (rest === '') continue
    const slash = rest.indexOf('/')
    const name = slash === -1 ? rest : rest.slice(0, slash)
    if (name !== '') names.add(name)
  }
  return [...names].sort()
}

export const FS_WRITE_MAX_BYTES = 20_971_520
export const FS_FILE_MAX_BYTES = 64 * 1024 * 1024
const BASE64_CONTENT_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/

function isStrictBase64(value: string): boolean {
  return value.length % 4 === 0 && BASE64_CONTENT_PATTERN.test(value)
}

function maxBase64CharsFor(bytes: number): number {
  return Math.ceil(bytes / 3) * 4
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function decodePluginFileWrite(content: string, encoding?: PluginFileEncoding): Uint8Array {
  if (encoding !== 'base64') return new TextEncoder().encode(content)
  if (content.length > maxBase64CharsFor(FS_WRITE_MAX_BYTES) || !isStrictBase64(content)) {
    throw new Error('content is not valid base64 or is too large to write.')
  }
  const bytes = base64ToBytes(content)
  if (bytes.length > FS_WRITE_MAX_BYTES) {
    throw new Error(`That file is too large to write (limit ${FS_WRITE_MAX_BYTES} bytes).`)
  }
  return bytes
}

export function applyPluginFileWrite(
  held: Uint8Array | undefined,
  content: string,
  opts?: { encoding?: PluginFileEncoding; append?: boolean }
): Uint8Array {
  const piece = decodePluginFileWrite(content, opts?.encoding)
  if (opts?.append !== true) return piece
  const base = held ?? new Uint8Array(0)
  if (base.length + piece.length > FS_FILE_MAX_BYTES) {
    throw new Error(
      `That file would be too large (limit ${FS_FILE_MAX_BYTES} bytes once all pieces are added).`
    )
  }
  const joined = new Uint8Array(base.length + piece.length)
  joined.set(base, 0)
  joined.set(piece, base.length)
  return joined
}

export function encodePluginFileRead(bytes: Uint8Array, encoding?: PluginFileEncoding): string {
  return encoding === 'base64' ? bytesToBase64(bytes) : new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
}

export interface MockSessionCreateOptions {
  visible: boolean
  locked: boolean
  startedBy?: 'me' | 'agent'
  clientRequestId?: string
}

export function parseMockClientRequestId(
  value: unknown,
  method: 'create' | 'sendMessage'
): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length < 1 || value.length > 128) {
    throw new Error(`session.${method} \`clientRequestId\` must be text of 1 to 128 characters.`)
  }
  return value
}

export function parseMockSessionCreateOptions(raw: unknown): MockSessionCreateOptions {
  const opts = (raw ?? {}) as Record<string, unknown>
  if (opts.locked !== undefined && typeof opts.locked !== 'boolean') {
    throw new Error('session.create `locked` must be true or false.')
  }
  let startedBy: 'me' | 'agent' | undefined
  if (opts.startedBy !== undefined) {
    if (opts.startedBy !== 'me' && opts.startedBy !== 'agent') {
      throw new Error("session.create `startedBy` must be 'me' or 'agent'.")
    }
    startedBy = opts.startedBy
  }
  const clientRequestId = parseMockClientRequestId(opts.clientRequestId, 'create')
  return {
    visible: opts.userInitiated === true,
    locked: opts.locked === true,
    startedBy,
    clientRequestId
  }
}

function settled<T>(run: () => T): Promise<T> {
  try {
    return Promise.resolve(run())
  } catch (err) {
    return Promise.reject(err)
  }
}

const SESSION_REQUEST_DEDUP_MS = 10 * 60 * 1000
const MOCK_TEAM_CLOUD_RECORD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

interface MockTeamCloudRecord {
  id: string
  data: Record<string, unknown>
  rev: number
  deleted: boolean
  updatedBy: string
  updatedAt: string
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function mockTeamCloudArea(area: unknown): 'shared' | 'locked' {
  if (area !== 'shared' && area !== 'locked') throw new Error('team-cloud: unknown area')
  return area
}

function mockTeamCloudId(id: unknown): string {
  if (typeof id !== 'string' || !MOCK_TEAM_CLOUD_RECORD_ID.test(id)) {
    throw new Error('team-cloud: the record id is not path safe')
  }
  return id
}

function mockTeamCloudRev(rev: unknown): number {
  if (typeof rev !== 'number' || !Number.isInteger(rev) || rev < 1) {
    throw new Error('team-cloud: the record rev must be an integer of 1 or more')
  }
  return rev
}

function mockTeamCloudLimit(limit: unknown): number {
  if (limit === undefined) return 50
  const value = typeof limit === 'number' && Number.isFinite(limit) ? Math.trunc(limit) : 50
  return Math.max(1, Math.min(value, 100))
}

function mockTeamCloudFollowCursor(since: unknown): { updatedAt: string; recordId: string } | null {
  if (since === undefined || since === null) return null
  const cursor = typeof since === 'string' ? since : ''
  const at = cursor.indexOf('|')
  const updatedAt = at > 0 ? cursor.slice(0, at) : ''
  const recordId = at > 0 ? cursor.slice(at + 1) : ''
  if (updatedAt === '' || !MOCK_TEAM_CLOUD_RECORD_ID.test(recordId)) {
    throw new Error('team-cloud: the follow cursor is not valid')
  }
  return { updatedAt, recordId }
}

const MOCK_PULL_REQUEST_URL =
  /^https?:\/\/([A-Za-z0-9.-]+(?::\d+)?)\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/(\d+)(?:[/?#].*)?$/

function mockPullRequestState(raw: string | null | undefined): PluginPullRequestState | null {
  const value = (raw ?? '').trim().toLowerCase()
  return value === 'open' || value === 'closed' || value === 'merged' ? value : null
}

function parseMockPullRequestUrl(
  raw: string
): { key: string; host: string; repository: string; number: number; url: string } | null {
  const match = MOCK_PULL_REQUEST_URL.exec(raw.trim())
  if (!match) return null
  const [, rawHost, owner, name, digits] = match
  const number = Number(digits)
  if (!Number.isInteger(number) || number <= 0) return null
  const host = rawHost!.toLowerCase()
  const repository = `${owner}/${name!.replace(/\.git$/i, '')}`.toLowerCase()
  return {
    key: `${host}/${repository}#${number}`,
    host,
    repository,
    number,
    url: `https://${host}/${repository}/pull/${number}`
  }
}

/**
 * The identity the host gives a pull request — `host/repo#number`, lower-cased —
 * or `null` when the URL is not one. Two URLs that differ only in case, a
 * trailing `/files`, or a `http://` scheme are the same pull request.
 */
export function mockPullRequestLinkKey(url: string): string | null {
  return parseMockPullRequestUrl(url)?.key ?? null
}

/**
 * Build the answer `ctx.sessions.linkPullRequest()` really gives, or `null` when
 * the URL is not a pull-request URL (the host answers `{ linked: false,
 * reason: 'bad-url' }`).
 *
 * Shared by this harness and the dev shell's mock for the same reason
 * `createMockSessionMessage` is: one definition of the host's answer, so an
 * author learning the contract from a mock learns the real one. `existing` is
 * the link this session already holds for that pull request — the host keeps
 * every snapshot field the caller omits and never moves `linkedAt` on a
 * re-link, so linking the same pull request twice updates one link in place.
 */
export function createMockPullRequestLink(
  sessionId: string,
  input: PluginSessionLinkPullRequestInput,
  existing?: PluginPullRequestLink,
  now: Date = new Date()
): { key: string; link: PluginPullRequestLink } | null {
  const parsed = parseMockPullRequestUrl(input.url)
  if (!parsed) return null
  const sent = input.snapshot
  const kept = existing?.snapshot
  const syncedAt = now.toISOString()
  return {
    key: parsed.key,
    link: {
      host: parsed.host,
      repository: parsed.repository,
      number: parsed.number,
      url: parsed.url,
      sessionId,
      source: 'created',
      linkedAt: existing?.linkedAt ?? syncedAt,
      snapshot: {
        title: sent?.title === undefined ? (kept?.title ?? null) : sent.title,
        state: mockPullRequestState(sent?.state === undefined ? kept?.state : sent.state),
        headBranch: sent?.headBranch === undefined ? (kept?.headBranch ?? null) : sent.headBranch,
        baseBranch: sent?.baseBranch === undefined ? (kept?.baseBranch ?? null) : sent.baseBranch,
        isDraft: sent?.isDraft === undefined ? (kept?.isDraft ?? null) : sent.isDraft,
        syncedAt
      }
    }
  }
}

type AlertPostOptions = {
  title: string
  body: string
  dedupKey?: string
  chatRouteTag?: string
  inboxVisible?: boolean
  openPlugin?: boolean
  ownerNeedsToSee?: boolean
  hub?: 'omniscio'
}

function postAlertMock(harness: TestHarness): PluginInbox['postAlert'] {
  function postAlert(opts: AlertPostOptions): Promise<void>
  function postAlert(opts: AlertPostOptions & { acknowledge: true }): Promise<PluginAlertAck>
  function postAlert(opts: AlertPostOptions & { acknowledge?: true }): Promise<PluginAlertAck | void> {
    harness.inboxAlerts.push(opts)
    return Promise.resolve(opts.acknowledge ? { stored: true, created: true } : undefined)
  }
  return postAlert
}

const MAX_WIDGET_ID_LENGTH = 32

function widgetSelectorError(method: 'set' | 'clear', index: number, reason: string): Error {
  return new Error(`widget.${method}: args[${index}].widgetId \u2014 ${reason}`)
}

function widgetSelectorId(method: 'set' | 'clear', index: number, selector: unknown): string | undefined {
  if (selector === undefined) return undefined
  if (typeof selector !== 'object' || selector === null || Array.isArray(selector)) {
    throw widgetSelectorError(method, index, 'Invalid input')
  }
  const record = selector as Record<string, unknown>
  const extra = Object.keys(record).find((key) => key !== 'widgetId')
  if (extra !== undefined) {
    throw widgetSelectorError(method, index, `Unrecognized key(s) in object: '${extra}'`)
  }
  const widgetId = record.widgetId
  if (widgetId === undefined) throw widgetSelectorError(method, index, 'Required')
  if (typeof widgetId !== 'string') throw widgetSelectorError(method, index, 'Invalid input')
  if (widgetId.length < 1) {
    throw widgetSelectorError(method, index, 'String must contain at least 1 character(s)')
  }
  if (widgetId.length > MAX_WIDGET_ID_LENGTH) {
    throw widgetSelectorError(
      method,
      index,
      `String must contain at most ${MAX_WIDGET_ID_LENGTH} character(s)`
    )
  }
  return widgetId
}

function widgetMock(harness: TestHarness): PluginBackendWidget {
  return {
    set: async (spec: AnyWidgetSpec, selector?: WidgetSelector) => {
      const widgetId = widgetSelectorId('set', 1, selector) ?? ''
      harness.widgetSpecs[widgetId] = spec
    },
    clear: async (selector?: WidgetSelector) => {
      const widgetId = widgetSelectorId('clear', 0, selector)
      if (widgetId !== undefined) delete harness.widgetSpecs[widgetId]
      else harness.widgetSpecs = {}
      harness.widgetCleared.push(widgetId ?? '')
    }
  }
}

const SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const MAX_UPDATE_IF_COLUMNS = 16
const MAX_UPDATE_IF_TEXT = 4096
const MAX_RECORD_ENTRIES = 256
const MAX_RECORD_KEY = 1024
const MAX_RECORD_JSON = 1_048_576

function updateIfArgError(path: string, message: string): Error {
  return new Error(`db.updateIf: ${path} \u2014 ${message}`)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkUpdateIfExpect(expect: unknown): Error | undefined {
  if (!isPlainRecord(expect)) return updateIfArgError('args[2]', 'Invalid input')
  const keys = Object.keys(expect)
  if (keys.length < 1 || keys.length > MAX_UPDATE_IF_COLUMNS) {
    return updateIfArgError('args[2]', `expect needs 1 to ${MAX_UPDATE_IF_COLUMNS} columns`)
  }
  for (const key of keys) {
    if (!SQL_IDENTIFIER.test(key)) return updateIfArgError('args[2]', 'Invalid input')
    const value = expect[key]
    const ok =
      value === null ||
      (typeof value === 'string' && value.length <= MAX_UPDATE_IF_TEXT) ||
      (typeof value === 'number' && Number.isFinite(value))
    if (!ok) return updateIfArgError(`args[2].${key}`, 'Invalid input')
  }
  return undefined
}

function checkUpdateIfFields(fields: unknown): Error | undefined {
  if (!isPlainRecord(fields)) return updateIfArgError('args[3]', 'Invalid input')
  if (Object.keys(fields).length > MAX_RECORD_ENTRIES) {
    return updateIfArgError('args[3]', `record exceeds ${MAX_RECORD_ENTRIES} entries`)
  }
  if (Object.keys(fields).some((key) => key.length > MAX_RECORD_KEY)) {
    return updateIfArgError('args[3]', 'Invalid input')
  }
  let serialized: string
  try {
    serialized = JSON.stringify(fields)
  } catch {
    return updateIfArgError('args[3]', 'record JSON exceeds 1 MiB cap')
  }
  if (serialized.length > MAX_RECORD_JSON) return updateIfArgError('args[3]', 'record JSON exceeds 1 MiB cap')
  return undefined
}

function assertSafeColumnNames(keys: string[], kind: 'update field' | 'condition column'): void {
  for (const key of keys) {
    if (SQL_IDENTIFIER.test(key)) continue
    throw new Error(
      `plugin-storage: invalid ${kind} identifier - names must start with a letter or underscore, ` +
        'use only letters, digits, and underscores, and be at most 64 characters'
    )
  }
}

function declaredColumnsOf(manifest: unknown, collection: string): Set<string> | null {
  if (!isPlainRecord(manifest)) return null
  const storage = manifest.storage
  if (!isPlainRecord(storage) || !isPlainRecord(storage.collections)) return null
  const schema = storage.collections[collection]
  if (!isPlainRecord(schema) || !isPlainRecord(schema.columns)) return null
  return new Set(['id', 'created_at', 'updated_at', ...Object.keys(schema.columns)])
}

function assertWritableUpdateColumns(collection: string, known: Set<string>, keys: string[]): void {
  const unknown = keys.filter((key) => !known.has(key))
  if (unknown.length === 0) return
  const named = unknown.map((column) => `"${column}"`).join(', ')
  const writable = [...known].sort().join(', ')
  throw new Error(
    `plugin-storage: collection "${collection}" has no column ${named}. Writable columns: ${writable}. ` +
      "Declare the column in the manifest's columns block, or remove it from the write."
  )
}

function assertKnownConditionColumns(known: Set<string>, keys: string[]): void {
  const unknown = keys.find((key) => !known.has(key))
  if (unknown !== undefined) throw new Error(`no such column: ${unknown}`)
}


const MOCK_CHANNEL_NETWORKS = [
  'x',
  'linkedin',
  'facebook-pages',
  'instagram',
  'threads',
  'pinterest',
  'tiktok'
] as const

type MockChannelNetwork = (typeof MOCK_CHANNEL_NETWORKS)[number]

const MOCK_CHANNEL_NETWORK_MISSING: Readonly<Record<MockChannelNetwork, { reason: string; message: string }>> = {
  x: {
    reason: 'x-app-missing',
    message:
      'Add your X developer app client id to channels/x-app.json in the app data folder before connecting X.'
  },
  linkedin: {
    reason: 'linkedin-app-missing',
    message:
      'Add your LinkedIn developer app client id and client secret to channels/linkedin-app.json in the app data folder before connecting LinkedIn.'
  },
  'facebook-pages': {
    reason: 'facebook-pages-app-missing',
    message:
      'Add your Facebook developer app client id and client secret to channels/facebook-pages-app.json in the app data folder before connecting a Facebook Page.'
  },
  instagram: {
    reason: 'instagram-app-missing',
    message:
      'Add your Meta developer app client id and client secret to channels/instagram-app.json in the app data folder before connecting Instagram.'
  },
  threads: {
    reason: 'threads-app-missing',
    message:
      'Add your Threads developer app client id and client secret to channels/threads-app.json in the app data folder before connecting Threads.'
  },
  pinterest: {
    reason: 'pinterest-app-missing',
    message:
      'Add your Pinterest developer app client id and client secret to channels/pinterest-app.json in the app data folder before connecting Pinterest.'
  },
  tiktok: {
    reason: 'tiktok-app-missing',
    message:
      'Add your TikTok developer app client key and client secret to channels/tiktok-app.json in the app data folder before connecting TikTok.'
  }
}

const MOCK_CHANNEL_BAD_ARGS_MESSAGE = 'The publishing door could not read that request.'
const MOCK_CHANNEL_UNKNOWN_MESSAGE = 'That channel is not connected on this account.'
const MOCK_CHANNEL_AUTONOMY = ['draft-only', 'approve-each', 'auto-within-policy'] as const
const MOCK_CHANNEL_POLICY_KEYS = [
  'autonomy',
  'dailyCap',
  'minIntervalMinutes',
  'brandVoice',
  'blockedTerms',
  'linkAllowed'
] as const
const MOCK_CHANNEL_PUBLISH_KEYS = [
  'channelId',
  'segments',
  'link',
  'replyToId',
  'idempotencyKey'
] as const
const MOCK_CHANNEL_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

function isMockChannelRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyMockChannelKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key))
}

function isMockChannelTrimmedString(value: unknown, min: number, max: number): boolean {
  if (typeof value !== 'string') return false
  const length = value.trim().length
  return length >= min && length <= max
}

function isMockChannelPatternString(value: unknown, pattern: RegExp, max: number): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed.length >= 1 && trimmed.length <= max && pattern.test(trimmed)
}

function isMockChannelPostId(value: unknown): boolean {
  return isMockChannelPatternString(value, /^[A-Za-z0-9:_.-]+$/, 200)
}

function isMockChannelHttpsUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 1000 || !value.startsWith('https://')) return false
  if (/\s/.test(value)) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function isMockChannelDateTime(value: unknown): boolean {
  return typeof value === 'string' && MOCK_CHANNEL_DATETIME.test(value) && !Number.isNaN(Date.parse(value))
}

function optionalMockChannel(value: unknown, check: (candidate: unknown) => boolean): boolean {
  return value === undefined || check(value)
}

function isMockChannelBlockedTerms(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every((term) => isMockChannelTrimmedString(term, 1, 80))
  )
}

function isMockChannelPolicyField(key: (typeof MOCK_CHANNEL_POLICY_KEYS)[number], value: unknown): boolean {
  if (key === 'autonomy') return typeof value === 'string' && (MOCK_CHANNEL_AUTONOMY as readonly string[]).includes(value)
  if (key === 'dailyCap') return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
  if (key === 'minIntervalMinutes') {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1440
  }
  if (key === 'brandVoice') return typeof value === 'string' && value.length <= 4000
  if (key === 'blockedTerms') return isMockChannelBlockedTerms(value)
  return typeof value === 'boolean'
}

function isMockChannelPolicyPatch(value: unknown): boolean {
  if (!isMockChannelRecord(value) || !hasOnlyMockChannelKeys(value, MOCK_CHANNEL_POLICY_KEYS)) return false
  return MOCK_CHANNEL_POLICY_KEYS.every((key) =>
    optionalMockChannel(value[key], (field) => isMockChannelPolicyField(key, field))
  )
}

function isMockChannelSegment(value: unknown): boolean {
  if (!isMockChannelRecord(value) || !hasOnlyMockChannelKeys(value, ['text', 'images'])) return false
  if (!isMockChannelTrimmedString(value.text, 1, 25000)) return false
  return optionalMockChannel(
    value.images,
    (images) => Array.isArray(images) && images.length <= 4 && images.every(isMockChannelHttpsUrl)
  )
}

function isMockChannelPublishFields(record: Record<string, unknown>): boolean {
  if (!isMockChannelTrimmedString(record.channelId, 1, 120)) return false
  const segments = record.segments
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 25) return false
  if (!segments.every(isMockChannelSegment)) return false
  if (!optionalMockChannel(record.link, isMockChannelHttpsUrl)) return false
  if (!optionalMockChannel(record.replyToId, isMockChannelPostId)) return false
  return optionalMockChannel(record.idempotencyKey, (key) => isMockChannelTrimmedString(key, 1, 120))
}

function isMockChannelPublishArgs(value: unknown): boolean {
  return (
    isMockChannelRecord(value) &&
    hasOnlyMockChannelKeys(value, MOCK_CHANNEL_PUBLISH_KEYS) &&
    isMockChannelPublishFields(value)
  )
}

function isMockChannelScheduleArgs(value: unknown): boolean {
  return (
    isMockChannelRecord(value) &&
    hasOnlyMockChannelKeys(value, [...MOCK_CHANNEL_PUBLISH_KEYS, 'scheduledFor']) &&
    isMockChannelPublishFields(value) &&
    isMockChannelDateTime(value.scheduledFor)
  )
}

function isMockChannelConnectArgs(
  value: unknown
): value is { network: MockChannelNetwork; label?: string; organizationId?: string; pageId?: string } {
  if (!isMockChannelRecord(value)) return false
  if (!hasOnlyMockChannelKeys(value, ['network', 'label', 'organizationId', 'pageId'])) return false
  if (typeof value.network !== 'string' || !(MOCK_CHANNEL_NETWORKS as readonly string[]).includes(value.network)) {
    return false
  }
  if (!optionalMockChannel(value.label, (label) => isMockChannelTrimmedString(label, 0, 80))) return false
  if (
    !optionalMockChannel(value.organizationId, (id) =>
      isMockChannelPatternString(id, /^[A-Za-z0-9_-]{1,100}$/, 100)
    )
  ) {
    return false
  }
  return optionalMockChannel(value.pageId, (id) => isMockChannelPatternString(id, /^\d{1,32}$/, 32))
}

function isMockChannelFlowArgs(value: unknown): boolean {
  return (
    isMockChannelRecord(value) &&
    hasOnlyMockChannelKeys(value, ['flowId']) &&
    isMockChannelTrimmedString(value.flowId, 1, 80)
  )
}

function isMockChannelIdArgs(value: unknown): boolean {
  return (
    isMockChannelRecord(value) &&
    hasOnlyMockChannelKeys(value, ['channelId']) &&
    isMockChannelTrimmedString(value.channelId, 1, 120)
  )
}

function isMockChannelDeleteArgs(value: unknown): boolean {
  return (
    isMockChannelRecord(value) &&
    hasOnlyMockChannelKeys(value, ['channelId', 'postId']) &&
    isMockChannelTrimmedString(value.channelId, 1, 120) &&
    isMockChannelPostId(value.postId)
  )
}

function isMockChannelMetricsArgs(value: unknown): boolean {
  if (!isMockChannelRecord(value) || !hasOnlyMockChannelKeys(value, ['channelId', 'postIds'])) return false
  if (!isMockChannelTrimmedString(value.channelId, 1, 120)) return false
  const postIds = value.postIds
  return (
    Array.isArray(postIds) &&
    postIds.length >= 1 &&
    postIds.length <= 100 &&
    postIds.every(isMockChannelPostId)
  )
}

function isMockChannelSetPolicyArgs(value: unknown): boolean {
  return (
    isMockChannelRecord(value) &&
    hasOnlyMockChannelKeys(value, ['channelId', 'policy']) &&
    isMockChannelTrimmedString(value.channelId, 1, 120) &&
    isMockChannelPolicyPatch(value.policy)
  )
}

export interface MockChannelsOptions {
  onCall?: (method: string, args: readonly unknown[]) => void
}

export function createMockChannels(options: MockChannelsOptions = {}): PluginChannels {
  const report = (method: string, args: readonly unknown[]): void => {
    options.onCall?.(method, args)
  }
  const badArgs = (): { ok: false; message: string } => ({
    ok: false,
    message: MOCK_CHANNEL_BAD_ARGS_MESSAGE
  })
  const unknownChannel = (): { ok: false; message: string } => ({
    ok: false,
    message: MOCK_CHANNEL_UNKNOWN_MESSAGE
  })
  return {
    list: () => {
      report('list', [])
      return Promise.resolve({ channels: [] })
    },
    connectBegin: (args) => {
      report('connectBegin', [args])
      if (!isMockChannelConnectArgs(args)) {
        return Promise.resolve({
          ok: false,
          reason: 'bad-args',
          message: MOCK_CHANNEL_BAD_ARGS_MESSAGE
        })
      }
      const missing = MOCK_CHANNEL_NETWORK_MISSING[args.network]
      return Promise.resolve({ ok: false, reason: missing.reason, message: missing.message })
    },
    connectStatus: (args) => {
      report('connectStatus', [args])
      return Promise.resolve(
        isMockChannelFlowArgs(args)
          ? { ok: true, status: 'unknown' }
          : { ok: false, status: 'unknown', message: MOCK_CHANNEL_BAD_ARGS_MESSAGE }
      )
    },
    connectCancel: (args) => {
      report('connectCancel', [args])
      return Promise.resolve({ ok: isMockChannelFlowArgs(args) })
    },
    disconnect: (args) => {
      report('disconnect', [args])
      return Promise.resolve(isMockChannelIdArgs(args) ? unknownChannel() : badArgs())
    },
    publish: (args) => {
      report('publish', [args])
      return Promise.resolve(isMockChannelPublishArgs(args) ? unknownChannel() : badArgs())
    },
    schedule: (args) => {
      report('schedule', [args])
      if (!isMockChannelScheduleArgs(args)) return Promise.resolve(badArgs())
      if (Date.parse(args.scheduledFor) <= Date.now()) {
        return Promise.resolve({
          ok: false,
          message: 'A scheduled post needs a time in the future.'
        })
      }
      return Promise.resolve(unknownChannel())
    },
    delete: (args) => {
      report('delete', [args])
      return Promise.resolve(isMockChannelDeleteArgs(args) ? unknownChannel() : badArgs())
    },
    metrics: (args) => {
      report('metrics', [args])
      return Promise.resolve(isMockChannelMetricsArgs(args) ? unknownChannel() : badArgs())
    },
    getPolicy: (args) => {
      report('getPolicy', [args])
      return Promise.resolve(isMockChannelIdArgs(args) ? unknownChannel() : badArgs())
    },
    setPolicy: (args) => {
      report('setPolicy', [args])
      return Promise.resolve(isMockChannelSetPolicyArgs(args) ? unknownChannel() : badArgs())
    }
  }
}

export function createTestContext(opts: TestContextOptions = {}): TestHarness {
  const pluginId = opts.pluginId ?? 'test-plugin'
  const pluginVersion = opts.pluginVersion ?? '1.0.0'

  const storageMap = new Map<string, unknown>()
  const secretsMap = new Map<string, string>()
  const collections = new Map<string, PluginDbRow[]>()
  const statsMethod = opts.db?.statsMethod ?? 'payload-estimate'
  const fsFiles = new Map<string, Uint8Array>()
  const eventHandlers = new Map<string, Set<(data: unknown) => void>>()
  const cronHandlers = new Map<string, () => void | Promise<void>>()
  const cliHandlers = new Map<string, CliHandler>()
  const inboxDismissHandlers = new Set<(dismissal: InboxDismissal) => void>()
  const sessionStatus = new Map<string, string>()
  const sessionMessages = new Map<string, SessionMessage[]>()
  const sessionPullRequestLinks = new Map<string, PluginPullRequestLink>()
  const sessionMeta = new Map<string, { visible: boolean; locked: boolean; startedBy?: 'me' | 'agent' }>()
  const sessionCreateReplays = new Map<
    string,
    { expiresAt: number; result: Awaited<ReturnType<PluginContext['sessions']['create']>> }
  >()
  const sessionSendReplays = new Map<string, number>()
  const teamCloudRecords = new Map<string, MockTeamCloudRecord>()
  const teamCloudUid = opts.auth?.user?.uid ?? 'test-user'
  let teamCloudLastWrite = 0
  const teamCloudUpdatedAt = (): string => {
    teamCloudLastWrite = Math.max(teamCloudLastWrite + 1, Date.now())
    return new Date(teamCloudLastWrite).toISOString()
  }
  const recordings: Recording[] = []
  const settings = { ...(opts.settings ?? {}) }
  let teamCloudLockedOpenToMembers = false
  let teamCloudStopped = false
  let teamCloudPresent = false
  let youtubeKeySetupRunning = false
  let nextScheduleNumber = 0

  const harness: TestHarness = {
    // ctx filled in below
    ctx: undefined as unknown as PluginContext,
    toasts: [],
    notifications: [],
    logs: [],
    emittedEvents: [],
    sidebarBadge: null,
    sidebarItems: [],
    widgetSpecs: {},
    widgetCleared: [],
    inboxItems: [],
    inboxAlerts: [],
    inboxResolved: [],
    pullRequestLinks: [],
    sentEmails: [],
    sentTexts: [],
    scheduledEmails: [],
    pickedItemRequests: [],
    launches: [],
    mediaKeys: [],
    cardServiceCalls: [],
    youtubeKeySetupStarts: [],
    youtubeKeySetupCancels: 0,
    agentToolRetries: 0,
    printJobs: [],
    appClonerCalls: [],
    oauthRequests: [],
    channelConnects: [],
    channelSends: [],
    emitChannelEvent(channelId: string, event: PluginChannelEvent) {
      channelHandlers.get(channelId)?.(event)
    },
    dismissInboxItem(itemId: string, dismissed = true) {
      for (const handler of inboxDismissHandlers) handler({ itemId, dismissed })
    },
    async runCron(id: string) {
      const handler = cronHandlers.get(id)
      if (!handler) throw new Error(`No cron job registered with id "${id}"`)
      await handler()
    },
    async callCli(path: string, req: CliRequest) {
      const handler = cliHandlers.get(path)
      if (!handler) return { status: 404, body: { error: `No CLI handler for "${path}"` } }
      return handler(req)
    }
  }

  const channelHandlers = new Map<string, (event: PluginChannelEvent) => void>()

  function recordAppCloner<T>(
    method: keyof PluginAppCloner,
    args: readonly unknown[],
    result: T
  ): Promise<T> {
    harness.appClonerCalls.push({ method, args })
    return Promise.resolve(result)
  }

  const runSignIn = (request: PluginOAuthRequest): Promise<PluginOAuthResult> => {
    harness.oauthRequests.push(request)
    if (opts.oauth) return Promise.resolve(opts.oauth(request))
    return Promise.resolve({
      ok: false as const,
      error: 'the test harness runs no sign-in flow'
    })
  }

  const ctx: PluginContext = {
    pluginId,
    pluginVersion,
    dataDir: opts.dataDir ?? `/tmp/amc-test/${pluginId}`,

    storage: {
      get: (key) => Promise.resolve(storageMap.get(key)),
      set: (key, value) => { storageMap.set(key, value); return Promise.resolve() },
      delete: (key) => { storageMap.delete(key); return Promise.resolve() },
      list: (prefix) => Promise.resolve(
        [...storageMap.entries()]
          .filter(([k]) => !prefix || k.startsWith(prefix))
          .map(([key, value]) => ({ key, value }))
      )
    },

    // Deliberately a SEPARATE map from `storageMap`: the host keeps secrets in their own
    // table so a plugin holding `storage` alone cannot enumerate them, and a test double
    // that shared one map would let a test pass that the real bridge would reject.
    secrets: {
      get: (key) => Promise.resolve(secretsMap.get(key) ?? null),
      set: (key, value) => { secretsMap.set(key, value); return Promise.resolve() },
      delete: (key) => { secretsMap.delete(key); return Promise.resolve() },
      list: () => Promise.resolve([...secretsMap.keys()].sort())
    },

    db: {
      insert: (collection, data) => {
        const rows = collections.get(collection) ?? []
        const row: PluginDbRow = {
          ...data,
          id: crypto.randomUUID(),
          created_at: nowIso(),
          updated_at: nowIso()
        }
        rows.push(row)
        collections.set(collection, rows)
        return Promise.resolve({ ...row })
      },
      writeBatch: (steps) => {
        if (!Array.isArray(steps) || steps.length < 1 || steps.length > 500) {
          return Promise.reject(new Error('writeBatch takes 1 to 500 steps'))
        }
        const working = new Map<string, PluginDbRow[]>(
          [...collections.entries()].map(([name, rows]) => [name, rows.map((row) => ({ ...row }))])
        )
        const changes: number[] = []
        for (const step of steps) {
          if (step.op === 'insert') {
            const rows = working.get(step.collection) ?? []
            rows.push({
              ...step.data,
              id: crypto.randomUUID(),
              created_at: nowIso(),
              updated_at: nowIso()
            })
            working.set(step.collection, rows)
            changes.push(1)
            continue
          }
          if (step.op === 'deleteWhere') {
            const rows = working.get(step.collection) ?? []
            const kept = rows.filter((row) => !matchesWhere(row, step.where))
            working.set(step.collection, kept)
            changes.push(rows.length - kept.length)
            continue
          }
          if (step.op === 'upsert') {
            if (step.conflictColumns.length === 0 || Object.keys(step.data).length === 0) {
              return Promise.reject(
                new Error('writeBatch upsert step needs a conflict column and data')
              )
            }
            for (const col of step.conflictColumns) {
              if (!(col in step.data)) {
                return Promise.reject(
                  new Error(
                    `writeBatch upsert conflict column "${col}" must be present in the inserted data`
                  )
                )
              }
            }
            const rows = working.get(step.collection) ?? []
            const existing = rows.find((row) =>
              upsertConflicts(row, step.conflictColumns, step.data)
            )
            if (existing) {
              for (const [k, v] of Object.entries(step.data)) {
                if (step.conflictColumns.includes(k) || k === 'id' || k === 'created_at') continue
                existing[k] = v
              }
              existing.updated_at = nowIso()
              working.set(step.collection, rows)
              changes.push(1)
              continue
            }
            rows.push({
              ...step.data,
              id: crypto.randomUUID(),
              created_at: nowIso(),
              updated_at: nowIso()
            })
            working.set(step.collection, rows)
            changes.push(1)
            continue
          }
          return Promise.reject(new Error('writeBatch step has an unknown op'))
        }
        collections.clear()
        for (const [name, rows] of working) collections.set(name, rows)
        return Promise.resolve(changes)
      },
      query: async (collection, options) =>
        applyQuery(collections.get(collection) ?? [], options).map((r) => ({ ...r })),
      getById: (collection, id) => {
        const row = (collections.get(collection) ?? []).find((r) => r.id === id)
        return Promise.resolve(row ? { ...row } : null)
      },
      update: (collection, id, fields) => {
        const rows = collections.get(collection) ?? []
        const row = rows.find((r) => r.id === id)
        if (!row) return Promise.reject(new Error(`No row "${id}" in "${collection}"`))
        Object.assign(row, fields, { updated_at: nowIso() })
        return Promise.resolve({ ...row })
      },
      updateIf: (collection, id, expect, fields) => {
        const expectProblem = checkUpdateIfExpect(expect)
        if (expectProblem) return Promise.reject(expectProblem)
        const fieldsProblem = checkUpdateIfFields(fields)
        if (fieldsProblem) return Promise.reject(fieldsProblem)
        const rows = collections.get(collection) ?? []
        try {
          const known = declaredColumnsOf(opts.manifest, collection)
          assertSafeColumnNames(Object.keys(fields), 'update field')
          if (known) assertWritableUpdateColumns(collection, known, Object.keys(fields))
          assertSafeColumnNames(Object.keys(expect), 'condition column')
          if (known) assertKnownConditionColumns(known, Object.keys(expect))
        } catch (err) {
          return Promise.reject(err)
        }
        const row = rows.find((r) => r.id === id)
        if (!row) return Promise.resolve({ updated: false, row: null })
        const holds = Object.entries(expect).every(([column, value]) => (row[column] ?? null) === value)
        if (!holds) return Promise.resolve({ updated: false, row: { ...row } })
        Object.assign(row, fields, { updated_at: nowIso() })
        return Promise.resolve({ updated: true, row: { ...row } })
      },
      delete: (collection, id) => {
        const rows = collections.get(collection) ?? []
        collections.set(collection, rows.filter((r) => r.id !== id))
        return Promise.resolve()
      },
      deleteWhere: (collection, where) => {
        const rows = collections.get(collection) ?? []
        collections.set(collection, rows.filter((r) => !matchesWhere(r, where)))
        return Promise.resolve()
      },
      // Mirrors the host's `INSERT … ON CONFLICT (tuple) DO UPDATE` (never REPLACE):
      // on a collision the existing row keeps its id + created_at and every supplied
      // column EXCEPT the conflict tuple is refreshed. Rejecting the same three inputs
      // the host rejects matters more than the happy path — a harness that accepts a
      // write the host throws on lets a plugin's suite go green on a write that fails
      // in production.
      //
      // NOT modelled, because this store has no manifest and no SQL (a green test here
      // is NOT proof the write succeeds on a real host):
      //   - the host requires the conflict tuple to be backed by a `uniqueIndexes`
      //     declaration and raises a SQLite error when it is not; this row-scans, so a
      //     forgotten declaration passes here and throws in production;
      //   - the host's SQL-identifier rejection of unsafe collection/column names.
      upsert: (collection, conflictColumns, data) => {
        if (conflictColumns.length === 0) {
          return Promise.reject(new Error('upsert requires at least one conflict column'))
        }
        if (Object.keys(data).length === 0) {
          return Promise.reject(new Error('upsert requires at least one column of data'))
        }
        for (const col of conflictColumns) {
          if (!(col in data)) {
            return Promise.reject(
              new Error(`upsert conflict column "${col}" must be present in the inserted data`)
            )
          }
        }

        const rows = collections.get(collection) ?? []
        const existing = rows.find((r) => upsertConflicts(r, conflictColumns, data))
        if (existing) {
          for (const [k, v] of Object.entries(data)) {
            if (conflictColumns.includes(k) || k === 'id' || k === 'created_at') continue
            existing[k] = v
          }
          existing.updated_at = nowIso()
          collections.set(collection, rows)
          return Promise.resolve({ ...existing })
        }

        const row: PluginDbRow = {
          ...data,
          id: crypto.randomUUID(),
          created_at: nowIso(),
          updated_at: nowIso()
        }
        rows.push(row)
        collections.set(collection, rows)
        return Promise.resolve({ ...row })
      },
      // NOTE the host throws ("no such table") for a collection the manifest never
      // declared, where this returns 0 — collections here are created by first write,
      // not by a manifest. Same caveat as `query` on an unknown collection, which has
      // always returned [] rather than throwing.
      count: (collection, options) => {
        const rows = collections.get(collection) ?? []
        const where = Object.entries(options?.where ?? {})
        return Promise.resolve(rows.filter((row) => where.every(([key, value]) => row[key] === value)).length)
      },
      // There are no SQLite pages in a Map, so bytes are always the host's DEGRADED
      // `payload-estimate` quantity — never a faked `dbstat` figure.
      //
      // `method`, though, is seedable via `db.statsMethod`, because the host reports
      // 'dbstat' on a healthy install and its docs tell authors to branch on it. Pinning
      // this to 'payload-estimate' would leave the branch they were told to write
      // permanently unexercised. The reported BYTES stay an estimate either way, so a
      // test seeding 'dbstat' is asserting on its own branching, not on real page counts.
      stats: () => {
        const byCollection = [...collections.entries()]
          .map(([name, rows]) => ({ name, rows: rows.length, bytes: estimatePayloadBytes(rows) }))
          .sort((a, b) => a.name.localeCompare(b.name))
        return Promise.resolve({
          method: statsMethod,
          totalRows: byCollection.reduce((n, c) => n + c.rows, 0),
          totalBytes: byCollection.reduce((n, c) => n + c.bytes, 0),
          collections: byCollection,
          kvBytes: estimatePayloadBytes([...storageMap.entries()]),
          secretsBytes: estimatePayloadBytes([...secretsMap.entries()])
        })
      }
    },

    settings: {
      getAll: () => Promise.resolve({ ...settings }),
      get: (key) => Promise.resolve(settings[key]),
      set: (key, value) => {
        settings[key] = value
        return Promise.resolve()
      }
    },

    members: {
      list: () => Promise.resolve([...(opts.members ?? [])])
    },

    plugins: {
      isInstalledAndEnabled: () => Promise.resolve(false)
    },

    netlify: {
      status: () => Promise.resolve({ connected: false, accountId: null, accountName: null }),
      json: () => Promise.reject(new Error('Netlify is not connected in this test context.')),
      list: () => Promise.reject(new Error('Netlify is not connected in this test context.')),
      upload: () => Promise.reject(new Error('Netlify is not connected in this test context.')),
      connectFromPlugin: () =>
        Promise.resolve({
          action: 'keep-secret' as const,
          status: { connected: false, accountId: null, accountName: null }
        })
    },

    ...(opts.adsLedger === undefined ? {} : { adsLedger: opts.adsLedger }),

    brands: {
      list: () => Promise.resolve({ kits: [...(opts.brands ?? [])] }),
      create: () => Promise.reject(new Error('Creating a brand is not available in this test context.')),
      get: ({ kitId }) => Promise.resolve({ kitId, kit: null, ready: false }),
      brief: ({ kitId }) =>
        Promise.resolve({
          kitId,
          brandName: '',
          ready: false,
          brief: { text: '', fieldIds: [], capped: false }
        }),
      check: ({ kitId }) => Promise.resolve({ kitId, brandName: '', flags: [] }),
      fine: ({ kitId }) => Promise.resolve({ kitId, remembered: false }),
      link: ({ name }) => Promise.resolve({ kitId: null, name }),
      readAsset: () => Promise.reject(new Error('This brand, or this part of it, could not be found.')),
      kitForChannel: () => Promise.resolve({ contractVersion: '1.1', match: 'none' as const }),
      suggest: ({ kitId }) => Promise.resolve({ kitId, accepted: false as const })
    },

    teamCloud: {
      set: (input) =>
        settled(() => {
          const area = mockTeamCloudArea(input?.area)
          const id = mockTeamCloudId(input?.id)
          const data = input?.data
          if (typeof data !== 'object' || data === null || Array.isArray(data)) {
            throw new Error('team-cloud: the record data must be an object')
          }
          const rev = mockTeamCloudRev(input?.rev)
          const key = `${area}/${id}`
          const existing = teamCloudRecords.get(key)
          if (existing === undefined && rev !== 1) {
            throw new Error('team-cloud: a new record must be written with rev 1')
          }
          if (existing !== undefined && rev <= existing.rev) {
            throw new Error(
              `team-cloud: the record rev must be greater than the stored revision (${existing.rev})`
            )
          }
          teamCloudRecords.set(key, {
            id,
            data: cloneJson(data as Record<string, unknown>),
            rev,
            deleted: false,
            updatedBy: teamCloudUid,
            updatedAt: teamCloudUpdatedAt()
          })
          return { ok: true as const }
        }),
      read: (input) =>
        settled(() => {
          const area = mockTeamCloudArea(input?.area)
          const id = mockTeamCloudId(input?.id)
          const record = teamCloudRecords.get(`${area}/${id}`)
          return record === undefined ? null : cloneJson(record)
        }),
      list: (input) =>
        settled(() => {
          const area = mockTeamCloudArea(input?.area)
          const limit = mockTeamCloudLimit(input?.limit)
          const cursor = typeof input?.cursor === 'string' && input.cursor !== '' ? input.cursor : null
          const rows = [...teamCloudRecords.entries()]
            .filter(([key]) => key.startsWith(`${area}/`))
            .map(([, record]) => record)
            .filter((record) => cursor === null || record.id > cursor)
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          const page = rows.slice(0, limit)
          const last = page[page.length - 1]
          return {
            records: page.map(cloneJson),
            cursor: rows.length > limit && last !== undefined ? last.id : null
          }
        }),
      follow: (input) =>
        settled(() => {
          const area = mockTeamCloudArea(input?.area)
          const cursor = mockTeamCloudFollowCursor(input?.since)
          const limit = mockTeamCloudLimit(input?.limit)
          const rows = [...teamCloudRecords.entries()]
            .filter(([key]) => key.startsWith(`${area}/`))
            .map(([, record]) => record)
            .filter(
              (record) =>
                cursor === null ||
                record.updatedAt > cursor.updatedAt ||
                (record.updatedAt === cursor.updatedAt && record.id > cursor.recordId)
            )
            .sort((a, b) => {
              if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1
              return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
            })
          const page = rows.slice(0, limit)
          const last = page[page.length - 1]
          return {
            records: page.map(cloneJson),
            cursor: last ? `${last.updatedAt}|${last.id}` : (input?.since ?? null)
          }
        }),
      delete: (input) =>
        settled(() => {
          const area = mockTeamCloudArea(input?.area)
          const id = mockTeamCloudId(input?.id)
          const rev = mockTeamCloudRev(input?.rev)
          const key = `${area}/${id}`
          const existing = teamCloudRecords.get(key)
          if (existing === undefined) throw new Error('team-cloud: the record does not exist')
          if (rev <= existing.rev) {
            throw new Error(
              `team-cloud: the record rev must be greater than the stored revision (${existing.rev})`
            )
          }
          teamCloudRecords.set(key, {
            id,
            data: {},
            rev,
            deleted: true,
            updatedBy: teamCloudUid,
            updatedAt: teamCloudUpdatedAt()
          })
          return { ok: true as const }
        }),
      purge: (input) =>
        settled(() => {
          const area = mockTeamCloudArea(input?.area)
          const id = mockTeamCloudId(input?.id)
          teamCloudRecords.delete(`${area}/${id}`)
          return { ok: true as const }
        }),
      stop: (stopped) => {
        teamCloudStopped = stopped
        teamCloudPresent = true
        return Promise.resolve({ ok: true as const })
      },
      access: () =>
        Promise.resolve({
          lockedOpenToMembers: teamCloudLockedOpenToMembers,
          stopped: teamCloudStopped,
          present: teamCloudPresent
        }),
      setAccess: ({ open }) => {
        teamCloudLockedOpenToMembers = open
        teamCloudPresent = true
        return Promise.resolve({ ok: true as const })
      }
    },

    media: {
      sendKey: (key) => {
        harness.mediaKeys.push(key)
        if (opts.media) return Promise.resolve(opts.media(key))
        return Promise.resolve({ ok: true })
      },
      nowPlaying: () => Promise.resolve({ supported: true, session: null, like: 'unavailable', updatedAt: 0 }),
      like: () => Promise.resolve({ ok: false, reason: 'unavailable' })
    },

    youtube: {
      startKeySetup: (options) => {
        harness.youtubeKeySetupStarts.push(options)
        if (youtubeKeySetupRunning) return Promise.resolve({ alreadyRunning: true })
        youtubeKeySetupRunning = true
        return Promise.resolve({ alreadyRunning: false })
      },
      keySetupStatus: () => {
        const queue = opts.youtubeKeySetup ?? []
        const next = (queue.length > 1 ? queue.shift() : queue[0]) ?? { phase: 'idle' as const }
        if (next.phase === 'idle' || next.phase === 'done' || next.phase === 'failed') {
          youtubeKeySetupRunning = false
        }
        return Promise.resolve(next)
      },
      cancelKeySetup: () => {
        harness.youtubeKeySetupCancels += 1
        youtubeKeySetupRunning = false
        return Promise.resolve()
      }
    },

    cardService: {
      call: (fn, args) => {
        harness.cardServiceCalls.push(args === undefined ? { fn } : { fn, args })
        return Promise.resolve(opts.cardService ? opts.cardService(fn, args) : null)
      }
    },

    agentTools: {
      status: () => Promise.resolve((opts.agentTools ?? []).map((server) => ({ ...server }))),
      retry: () => {
        harness.agentToolRetries += 1
        return Promise.resolve()
      }
    },

    print: {
      listPrinters: () => Promise.resolve({ ok: true, printers: [...(opts.printers ?? [])] }),
      labelImage: (job) => {
        harness.printJobs.push({ kind: 'labelImage', job })
        if (opts.printJob) return Promise.resolve(opts.printJob(job))
        return Promise.resolve({ ok: true, status: 'spooled', printer: job.printer, copies: job.copies })
      },
      raw: (job) => {
        harness.printJobs.push({ kind: 'raw', job })
        if (opts.printJob) return Promise.resolve(opts.printJob(job))
        return Promise.resolve({
          ok: true,
          status: 'spooled',
          printer: job.printer,
          bytes: Math.ceil((job.zplBase64.length * 3) / 4)
        })
      }
    },

    appCloner: {
      openSignIn: (studyId, url) =>
        recordAppCloner('openSignIn', [studyId, url], { ok: true as const }),
      finishSignIn: (studyId) => recordAppCloner('finishSignIn', [studyId], { url: '' }),
      startStudy: (config) =>
        recordAppCloner('startStudy', [config], appClonerStatus(config.studyId, config.workers)),
      stopStudy: (studyId) => recordAppCloner('stopStudy', [studyId], appClonerStatus(studyId, 0)),
      deleteStudy: (studyId) => recordAppCloner('deleteStudy', [studyId], undefined),
      snapshot: (studyId, worker) => recordAppCloner('snapshot', [studyId, worker], {}),
      navigate: (studyId, worker, url) =>
        recordAppCloner('navigate', [studyId, worker, url], {}),
      act: (studyId, action) => recordAppCloner('act', [studyId, action], {}),
      extractInventory: (studyId) => recordAppCloner('extractInventory', [studyId], {}),
      coverage: (studyId, seenTemplateIds, seenCalls) =>
        recordAppCloner('coverage', [studyId, seenTemplateIds, seenCalls], {}),
      journal: (studyId, sinceSeq) => recordAppCloner('journal', [studyId, sinceSeq], []),
      undo: (studyId, journalId) => recordAppCloner('undo', [studyId, journalId], {}),
      probeErrors: (studyId, worker, serverCall) =>
        recordAppCloner('probeErrors', [studyId, worker, serverCall], []),
      status: (studyId) => recordAppCloner('status', [studyId], appClonerStatus(studyId, 0)),
      screenshot: (studyId, captureId) =>
        recordAppCloner('screenshot', [studyId, captureId], null)
    },

    storageBackup: {
      backup: () => Promise.resolve({ ok: true as const }),
      restore: () => Promise.resolve({ restored: 0 })
    },

    crm: {
      createLead: async () => ({ status: 'refused' }),
      listCompanies: async () => ({ status: 'refused', companies: [] }),
      contractorRecovery: async () => ({ status: 'refused', installed: null }),
      contractorHostReport: async () => ({ status: 'refused' })
    },

    launch: {
      open: (request) => {
        harness.launches.push(request)
        if (opts.launch) return Promise.resolve(opts.launch(request))
        return Promise.resolve({ ok: true })
      }
    },

    oauth: {
      authorize: (request) => runSignIn(request),
      authorizeAssisted: (request) => runSignIn(request),
      cancelAuthorize: () => Promise.resolve(false)
    },

    channels: createMockChannels(),

    channel: {
      connect: (options, onMessage) => {
        const channelId = `test-channel-${harness.channelConnects.length + 1}`
        harness.channelConnects.push({ options, channelId })
        if (onMessage) channelHandlers.set(channelId, onMessage)
        return Promise.resolve({
          send: (data) => {
            harness.channelSends.push({ channelId, data })
            return Promise.resolve({ ok: true as const })
          },
          close: () => {
            channelHandlers.delete(channelId)
            return Promise.resolve()
          }
        })
      }
    },

    log: {
      info: (message, ...args) => { harness.logs.push({ level: 'info', message, args }) },
      warn: (message, ...args) => { harness.logs.push({ level: 'warn', message, args }) },
      error: (message, ...args) => { harness.logs.push({ level: 'error', message, args }) },
      debug: (message, ...args) => { harness.logs.push({ level: 'debug', message, args }) }
    },

    // `on` returns NOTHING, because the host's backend `on` returns nothing —
    // there is no unsubscribe wire protocol for the event bus at all, and the
    // worker's handler set is append-only.
    //
    // This mock used to hand back a working unsubscribe. That is the precise
    // shape of the failure this repo keeps citing as its cautionary tale: the
    // harness implemented `ctx.events` as a live EventEmitter, so tests were
    // green while production was dead. Handing back an `off()` the host cannot
    // provide is the same mistake in miniature — a plugin that cleans up in
    // `onDisable` would crash with `off is not a function`.
    events: {
      emit: (channel, data) => {
        harness.emittedEvents.push({ channel, data })
        const handlers = eventHandlers.get(channel)
        if (handlers) {
          for (const handler of handlers) {
            try {
              handler(data)
            } catch (err) {
              harness.logs.push({
                level: 'error',
                message: `Event handler error for '${channel}':`,
                args: [err instanceof Error ? err.message : String(err)]
              })
            }
          }
        }
        return Promise.resolve()
      },
      on: (channel, handler) => {
        const existing = eventHandlers.get(channel)
        if (existing) existing.add(handler)
        else eventHandlers.set(channel, new Set([handler]))
      }
    },

    sessions: {
      create: (createOpts) => {
        try {
          const parsed = parseMockSessionCreateOptions(createOpts)
          const replayKey =
            parsed.clientRequestId === undefined ? null : `${pluginId}:cr:${parsed.clientRequestId}`
          if (replayKey !== null) {
            const cached = sessionCreateReplays.get(replayKey)
            if (cached !== undefined && cached.expiresAt > Date.now()) {
              return Promise.resolve({ ...cached.result })
            }
            if (cached !== undefined) sessionCreateReplays.delete(replayKey)
          }
          const sessionId = `test-session-${crypto.randomUUID().slice(0, 8)}`
          sessionStatus.set(sessionId, 'running')
          sessionMessages.set(sessionId, [])
          sessionMeta.set(sessionId, {
            visible: parsed.visible,
            locked: parsed.locked,
            startedBy: parsed.startedBy
          })
          const result = {
            sessionId,
            ...(parsed.locked ? { locked: true as const } : {}),
            ...(parsed.startedBy === 'agent' ? { startedBy: 'agent' as const } : {})
          }
          if (replayKey !== null) {
            sessionCreateReplays.set(replayKey, {
              expiresAt: Date.now() + SESSION_REQUEST_DEDUP_MS,
              result
            })
          }
          return Promise.resolve({ ...result })
        } catch (err) {
          return Promise.reject(err)
        }
      },
      sendMessage: (sessionId, text, _options, clientRequestId) => {
        try {
          const requestId = parseMockClientRequestId(clientRequestId, 'sendMessage')
          if (!sessionStatus.has(sessionId)) {
            return Promise.reject(new Error(`Session not found: ${sessionId}`))
          }
          if (requestId !== undefined) {
            const key = `${pluginId}:${sessionId}:cr:${requestId}`
            const expiresAt = sessionSendReplays.get(key)
            if (expiresAt !== undefined && expiresAt > Date.now()) return Promise.resolve()
            if (expiresAt !== undefined) sessionSendReplays.delete(key)
          }
          const messages = sessionMessages.get(sessionId) ?? []
          messages.push(createMockSessionMessage('test-message', messages.length + 1, text))
          if (requestId !== undefined) {
            sessionSendReplays.set(
              `${pluginId}:${sessionId}:cr:${requestId}`,
              Date.now() + SESSION_REQUEST_DEDUP_MS
            )
          }
          return Promise.resolve()
        } catch (err) {
          return Promise.reject(err)
        }
      },
      getStatus: ((sessionId: string, opts?: { detail?: boolean }) => {
        const status = sessionStatus.get(sessionId)
        if (status === undefined) return Promise.reject(new Error(`Session not found: ${sessionId}`))
        return Promise.resolve(opts?.detail === true ? { status, pendingAction: null, recoveryTerminal: false } : status)
      }) as PluginContext['sessions']['getStatus'],
      getStatuses: (ids: string[]) => {
        const statuses: Record<string, string> = {}
        for (const id of ids) {
          const status = sessionStatus.get(id)
          if (status !== undefined) statuses[id] = status
        }
        return Promise.resolve(statuses)
      },
      getUsage: (sessionId) =>
        sessionStatus.has(sessionId)
          ? Promise.resolve({ ok: true, kind: 'unknown', sessionId, cumulativeUSD: null })
          : Promise.reject(new Error(`Session not found: ${sessionId}`)),
      getDailyBudget: () =>
        Promise.resolve({
          ok: true,
          advisory: true,
          limit: 20,
          used: 0,
          reserved: 0,
          remaining: 20,
          nextFreeAt: null,
          nextFreeReason: null
        }),
      getMessages: (sessionId, opts) =>
        sessionStatus.has(sessionId)
          ? settled(() => pageSessionMessages(sessionMessages.get(sessionId) ?? [], opts))
          : Promise.reject(new Error(`Session not found: ${sessionId}`)),
      stop: (sessionId) => {
        if (!sessionStatus.has(sessionId)) {
          return Promise.reject(new Error(`Session not found: ${sessionId}`))
        }
        sessionStatus.set(sessionId, 'ended')
        return Promise.resolve()
      },
      archive: (sessionId) => {
        if (!sessionStatus.has(sessionId)) {
          return Promise.reject(new Error(`Session not found: ${sessionId}`))
        }
        sessionStatus.set(sessionId, 'archived')
        return Promise.resolve()
      },
      delete: (sessionId) => {
        if (!sessionStatus.has(sessionId)) {
          return Promise.reject(new Error(`Session not found: ${sessionId}`))
        }
        if (sessionMeta.get(sessionId)?.visible === true) {
          return Promise.reject(
            new Error(
              `Session ${sessionId} does not belong to plugin "${pluginId}" as a hidden plugin session, so it cannot be deleted. Archive it instead.`
            )
          )
        }
        sessionStatus.delete(sessionId)
        sessionMessages.delete(sessionId)
        sessionMeta.delete(sessionId)
        for (const key of [...sessionPullRequestLinks.keys()]) {
          if (key.startsWith(`${sessionId}|`)) sessionPullRequestLinks.delete(key)
        }
        return Promise.resolve()
      },
      reveal: (sessionId) => {
        if (!sessionStatus.has(sessionId)) {
          return Promise.reject(new Error(`Session not found: ${sessionId}`))
        }
        const meta = sessionMeta.get(sessionId)
        if (meta !== undefined) meta.visible = true
        return Promise.resolve<PluginSessionRevealResult>({ outcome: 'navigated' })
      },
      onStatusChange: () => () => {},
      linkPullRequest: (sessionId, input) => {
        if (!sessionStatus.has(sessionId)) {
          return Promise.reject(new Error(`Session not found: ${sessionId}`))
        }
        harness.pullRequestLinks.push({
          sessionId,
          url: input.url,
          ...(input.refresh === undefined ? {} : { refresh: input.refresh })
        })
        const existing = sessionPullRequestLinks.get(`${sessionId}|${mockPullRequestLinkKey(input.url)}`)
        const built = createMockPullRequestLink(sessionId, input, existing)
        if (!built) {
          return Promise.resolve<PluginSessionLinkPullRequestResult>({ linked: false, reason: 'bad-url' })
        }
        sessionPullRequestLinks.set(`${sessionId}|${built.key}`, built.link)
        return Promise.resolve<PluginSessionLinkPullRequestResult>({ linked: true, link: built.link })
      },
      fanout: (fanoutOpts) => {
        const launched = fanoutOpts.targets.map((target) => {
          const sessionId = `test-session-${crypto.randomUUID().slice(0, 8)}`
          sessionStatus.set(sessionId, 'running')
          sessionMessages.set(sessionId, [])
          sessionMeta.set(sessionId, { visible: true, locked: false })
          return {
            sessionId,
            projectId: target.projectId,
            provider: target.provider ?? 'claude',
            model: target.model ?? null
          }
        })
        return Promise.resolve({
          launched,
          queued: [],
          skipped: [],
          ...(fanoutOpts.swarm === true
            ? { swarmBoard: `test-swarm-${crypto.randomUUID().slice(0, 8)}` }
            : {})
        })
      }
    },

    ai: {
      generateMessage: (systemPrompt, userPrompt) =>
        Promise.resolve(
          opts.ai?.generateMessage
            ? opts.ai.generateMessage(systemPrompt, userPrompt)
            : `[test-ai] ${userPrompt.slice(0, 100)}`
        ),
      generateTextViaSubscription: (systemPrompt, userPrompt) =>
        Promise.resolve(
          opts.ai?.generateTextViaSubscription
            ? opts.ai.generateTextViaSubscription(systemPrompt, userPrompt)
            : `[test-ai] ${userPrompt.slice(0, 100)}`
        ),
      generateTitle: (text) =>
        Promise.resolve(
          opts.ai?.generateTitle ? opts.ai.generateTitle(text) : `[test-ai] ${text.slice(0, 40)}`
        ),
      isConfigured: () => Promise.resolve(opts.ai?.isConfigured ? opts.ai.isConfigured() : true),
      hasOpenAiKey: () => Promise.resolve(true),
      askOpenAiWebSearch: ({ question, model }) =>
        Promise.resolve({
          provider: 'openai',
          model: model ?? 'test-model',
          question,
          answerText: `[test-ai] ${question.slice(0, 100)}`,
          citations: [],
          checkedAt: new Date(0).toISOString()
        }),
      listEngines: () =>
        Promise.resolve(
          opts.ai?.listEngines
            ? opts.ai.listEngines()
            : {
                version: 0,
                defaults: {
                  session: { provider: 'test', model: null, label: 'Test' },
                  writing: { provider: 'test', model: null, label: 'Test' }
                },
                engines: []
              }
        ),
      generateStructured: (structuredOpts) =>
        Promise.resolve(
          opts.ai?.generateStructured ? opts.ai.generateStructured(structuredOpts) : {}
        ),
      availability: ((ask?: { model: string }) => {
        const configured = opts.ai?.availability
        if (ask) {
          const model = ask.model
          const strictFrom = (route: BridgeAiAvailability['route']): BridgeAiStrictAvailability =>
            route === 'api-key'
              ? {
                  route: 'api-key',
                  model,
                  seatId: '0000000000000000',
                  pricing: { inUsdPerMTok: 0, outUsdPerMTok: 0 },
                  policy: {
                    servedAs: [model],
                    retainsPrompts: true,
                    serverTools: [],
                    localAccess: false,
                    source: 'https://example.invalid/test-retention-terms'
                  }
                }
              : { route: 'none', model, seatId: null, pricing: null, policy: null }
          if (!configured) return Promise.resolve(strictFrom('api-key'))
          return Promise.resolve()
            .then(() => configured())
            .then((answer) => strictFrom(answer.route))
        }
        return Promise.resolve(
          configured
            ? configured()
            : ({
                route: 'api-key',
                model: 'test-model',
                pricing: { inUsdPerMTok: 0, outUsdPerMTok: 0 },
                billed: true,
                limits: { maxConcurrent: 1, maxRowsPerRun: null }
              } satisfies BridgeAiAvailability)
        )
      }) as PluginContext['ai']['availability'],
      usage: () =>
        Promise.resolve(
          opts.ai?.usage
            ? opts.ai.usage()
            : {
                month: new Date().toISOString().slice(0, 7),
                requests: 0,
                inputTokens: 0,
                outputTokens: 0,
                costUsd: 0,
                billedTo: 'api-key',
                monthlyCapUsd: null
              }
        ),
      completeText: (request) =>
        Promise.resolve(
          opts.ai?.completeText
            ? opts.ai.completeText(request)
            : {
                ok: true,
                text: `[test-ai] ${request.prompt.slice(0, 100)}`,
                route: request.expectRoute ?? 'api-key',
                model: 'test-model',
                inTokens: 0,
                outTokens: 0,
                tokensEstimated: true,
                truncated: false
              }
        ),
      getImageSpend: () =>
        Promise.resolve(
          opts.ai?.getImageSpend
            ? opts.ai.getImageSpend()
            : { ok: true, todayUsd: 0, monthUsd: 0, dailyLimitUsd: 2 }
        )
    },

    fs: {
      readFile: (relativePath, readOpts) => {
        const bytes = fsFiles.get(relativePath)
        return bytes === undefined
          ? Promise.reject(new Error(`No such file: ${relativePath}`))
          : Promise.resolve(encodePluginFileRead(bytes, readOpts?.encoding))
      },
      writeFile: (relativePath, content, writeOpts) =>
        settled(() => {
          const next = applyPluginFileWrite(fsFiles.get(relativePath), content, writeOpts)
          fsFiles.set(relativePath, next)
        }),
      exists: (relativePath) => Promise.resolve(fsFiles.has(relativePath)),
      listDir: (relativePath) => Promise.resolve(listDirNames(fsFiles.keys(), relativePath)),
      deleteFile: (relativePath) => { fsFiles.delete(relativePath); return Promise.resolve() }
    },

    http: {
      fetch: (url, options) => {
        if (!opts.fetch) {
          return Promise.reject(
            new Error('ctx.http.fetch is not mocked — pass { fetch } to createTestContext')
          )
        }
        return createPluginHttpFetch(opts.fetch)(url, options)
      }
    },

    // All three cross an RPC on the host, so all three are async. `isRegistered`
    // in particular was typed as a bare boolean while returning a Promise, which
    // made every `if (ctx.cron.isRegistered(id))` guard unconditionally true.
    cron: {
      register: (id, schedule, handler) => {
        try {
          assertPluginCronRegistration(String(id), String(schedule))
        } catch (err) {
          return Promise.reject(err)
        }
        cronHandlers.set(id, handler)
        return Promise.resolve()
      },
      unregister: (id) => {
        cronHandlers.delete(id)
        return Promise.resolve()
      },
      isRegistered: (id) => Promise.resolve(cronHandlers.has(id))
    },

    cli: {
      handle: (path, handler) => { cliHandlers.set(path, handler) },
      removeHandler: (path) => { cliHandlers.delete(path) }
    },

    sidebar: {
      setBadge: (count) => { harness.sidebarBadge = count },
      setItems: (items) => {
        const check = validateSidebarItems(items)
        if (!check.refused) harness.sidebarItems = check.kept
      }
    },

    widget: widgetMock(harness),

    toast: {
      show: (toastOpts) => { harness.toasts.push(toastOpts) },
      notify: (notifyOpts) => { harness.notifications.push(notifyOpts) }
    },

    inbox: {
      setItems: (items) => { harness.inboxItems = items; return Promise.resolve() },
      postAlert: postAlertMock(harness),
      resolveAlert: ({ dedupKey, openPlugin }) => {
        harness.inboxAlerts = harness.inboxAlerts.filter(
          (alert) => alert.dedupKey !== dedupKey || Boolean(alert.openPlugin) !== Boolean(openPlugin)
        )
        harness.inboxResolved.push({ dedupKey, openPlugin })
        return Promise.resolve({ resolved: true })
      },
      onDismiss: (handler) => {
        inboxDismissHandlers.add(handler)
        return () => { inboxDismissHandlers.delete(handler) }
      },
      listMine: () => Promise.resolve({ items: [], truncated: false })
    },

    auth: {
      getUser: () => Promise.resolve(opts.auth?.user ?? null),
      getGoogleIdToken: () => Promise.resolve(opts.auth?.googleIdToken ?? null),
      getWorkerToken: () => Promise.resolve(opts.auth?.workerToken ?? { ok: false, reason: 'signed-out' }),
      isAuthenticated: () => Promise.resolve(Boolean(opts.auth?.user)),
      onAuthStateChange: () => () => {},
      requestSignIn: () => Promise.resolve({ success: Boolean(opts.auth?.user) }),
      getSession: () => Promise.resolve(opts.auth?.session ?? null)
    },

    // Mirrors the host's real contract: `start` resolves a DISCRIMINATED result
    // rather than a bare handle, `stop` takes a bare id string, and there is no
    // getShareUrl/delete — the host redacts the share token and never lets a
    // plugin delete a recording. The old mock faked both, so a plugin test could
    // go green calling two methods that do not exist.
    recording: {
      start: () =>
        Promise.resolve({
          ok: true as const,
          recordingId: `test-recording-${crypto.randomUUID().slice(0, 8)}`
        }),
      stop: () => Promise.resolve({ ok: true }),
      list: () => Promise.resolve([...recordings]),
      get: (recordingId) =>
        Promise.resolve(recordings.find((r) => r.id === recordingId) ?? null)
    },

    // NOTE: no `tts`, `sessionHistory` or `firebase` here. All three are
    // webview-only capabilities that the host does NOT put on a backend ctx, so
    // mocking them made a plugin test go green against namespaces that are
    // `undefined` in production. See the note on PluginContext in ../types/context.ts.
    email: {
      send: (message) => {
        harness.sentEmails.push(message)
        if (opts.email) return Promise.resolve(opts.email(message))
        return Promise.resolve({
          ok: true as const,
          id: `test-email-${harness.sentEmails.length}`,
          deduped: false
        })
      },
      schedule: (issue) => {
        const schedule: PluginEmailSchedule = {
          scheduleId: `test-schedule-${++nextScheduleNumber}`,
          state: 'scheduled',
          sendAt: issue.sendAt,
          total: issue.to.length,
          sent: 0,
          remaining: issue.to.length,
          unsubscribed: [],
          rejected: [],
          failed: 0,
          nextAttemptAt: null,
          subject: issue.subject
        }
        harness.scheduledEmails.push(schedule)
        return Promise.resolve({
          ok: true as const,
          scheduleId: schedule.scheduleId,
          sendAt: schedule.sendAt,
          recipients: schedule.total
        })
      },
      cancel: (scheduleId) => {
        const index = harness.scheduledEmails.findIndex((s) => s.scheduleId === scheduleId)
        if (index < 0) return Promise.resolve({ ok: false as const, reason: 'not-found' as const })
        const state = harness.scheduledEmails[index]?.state
        if (state === 'sent' || state === 'failed') {
          return Promise.resolve({ ok: false as const, reason: 'already-sent' as const })
        }
        harness.scheduledEmails.splice(index, 1)
        return Promise.resolve({ ok: true as const })
      },
      status: (scheduleId) => {
        const schedule = harness.scheduledEmails.find((s) => s.scheduleId === scheduleId)
        return Promise.resolve(
          schedule
            ? { ok: true as const, schedule: { ...schedule } }
            : { ok: false as const, reason: 'not-found' as const }
        )
      },
      list: () =>
        Promise.resolve({ ok: true as const, schedules: harness.scheduledEmails.map((s) => ({ ...s })) }),
      sender: () =>
        Promise.resolve(
          opts.emailSender ?? { ok: true as const, state: 'ready' as const, address: 'agent@test.example' }
        )
    },

    outboundMail: {
      send: () => Promise.resolve({ ok: true as const, messageId: 'mock-message' })
    },

    sms: {
      send: (message) => {
        harness.sentTexts.push(message)
        if (opts.sms) return Promise.resolve(opts.sms(message))
        return Promise.resolve({ ok: true as const, guid: `test-sms-${harness.sentTexts.length}` })
      },
      status: () =>
        Promise.resolve(
          opts.smsStatus ?? {
            ok: true as const,
            paired: true,
            monthlySent: 0,
            monthlyLimit: 100,
            monthlyRemaining: 100
          }
        )
    },
    pickedItem: {
      pick: (request) => {
        harness.pickedItemRequests.push(request)
        if (opts.pickedItem) return Promise.resolve(opts.pickedItem(request))
        return Promise.resolve({
          ok: true as const,
          status: 'picked' as const,
          item:
            request.kind === 'transcript'
              ? {
                  kind: 'transcript' as const,
                  provider: 'fathom' as const,
                  title: 'Test meeting',
                  when: null,
                  summary: null,
                  transcript: 'Speaker: hello'
                }
              : {
                  kind: 'email-thread' as const,
                  subject: 'Test thread',
                  messages: []
                }
        })
      }
    },

    encryption: {
      status: async () => {
        const provided = opts.encryptionStatus
        return typeof provided === 'function' ? provided() : (provided ?? { enabled: false })
      }
    },

    spend: {
      getBreakdown: () => Promise.resolve({ ...emptySpendBreakdown(), ...(opts.spend ?? {}) }),
      reportLiveVoiceUsage: () => Promise.resolve()
    },

    // A brand-new install's answer: no reading taken yet and empty pages, the way the host
    // answers before the Performance plugin has run.
    performance: {
      latestReading: () => Promise.resolve({ apiVersion: 1 as const, data: null }),
      latestMetrics: () => Promise.resolve({ apiVersion: 1 as const, data: null }),
      readings: () => Promise.resolve({ apiVersion: 1 as const, data: { items: [], nextCursor: null, hasMore: false } }),
      findings: () => Promise.resolve({ apiVersion: 1 as const, data: { items: [], nextCursor: null, hasMore: false } }),
      fixes: () => Promise.resolve({ apiVersion: 1 as const, data: { items: [], nextCursor: null, hasMore: false } })
    },

    // Stateful the way the host answers: the report echoes what was asked for, so a
    // panel that reads `window`/`period` back sees the request it made rather than a
    // fixed stub. `window` stays null and `comparable` false, which is what the host
    // returns when it has nothing to compare against.
    marketing: {
      getReport: (request) =>
        Promise.resolve({
          report: request.report,
          windowDays: request.windowDays,
          period: request.period,
          window: null,
          comparable: false,
          generatedAt: new Date(0).toISOString(),
          data: {}
        }),
      getDrip: (request) => {
        const windowDays = request?.windowDays ?? 28
        const generatedAt = new Date(0).toISOString()
        return Promise.resolve({
          generatedAt,
          windowDays,
          switch: {
            enabled: false,
            dailySendCap: 50,
            launchAt: null,
            updatedAt: null,
            disabledReason: null,
            flows: { visitorNurture: false, firstWin: false, winBack: false }
          },
          flows: [],
          report: {
            report: 'email-marketing',
            windowDays,
            period: 'current' as const,
            window: null,
            comparable: false,
            generatedAt,
            data: {}
          }
        })
      },
      setDrip: (request) =>
        Promise.resolve({
          generatedAt: new Date(0).toISOString(),
          switch: {
            enabled: request.enabled,
            dailySendCap: 50,
            launchAt: null,
            updatedAt: null,
            disabledReason: null,
            flows: { visitorNurture: false, firstWin: false, winBack: false }
          },
          flows: []
        })
    },

    // Answers the address it was asked for, because the test context has no browser. The host
    // refuses any site id it does not list and reads the page itself.
    publicPage: {
      read: (request) =>
        Promise.resolve({ finalUrl: request.url, status: 200, html: '<html></html>' })
    },

    listingFill: {
      preview: (request) => {
        const target = new URL(request.url)
        return Promise.resolve({
          ok: true as const,
          previewId: 'mock-preview',
          finalUrl: request.url,
          origin: target.origin,
          path: `${target.pathname}${target.search}`,
          fields: [],
          risks: []
        })
      },
      requestConsent: (request) =>
        Promise.resolve({
          ok: true as const,
          consent: `mock-consent:${request.previewId}`,
          expiresAt: new Date(Date.now() + 120000).toISOString()
        }),
      fill: (request) => Promise.resolve({ ok: true as const, filled: request.fields.length })
    },

    // Mirrors the host's read rules: a missing id is `null` / `[]` rather than an
    // error, and `messages.list` caps at 200, where `window` can only lower it.
    core: {
      sessions: {
        list: (filter) =>
          Promise.resolve(
            (opts.core?.sessions ?? []).filter(
              (s) => !filter?.projectId || s.projectId === filter.projectId
            )
          ),
        get: (sessionId) =>
          Promise.resolve((opts.core?.sessions ?? []).find((s) => s.id === sessionId) ?? null)
      },
      projects: {
        list: () => Promise.resolve([...(opts.core?.projects ?? [])]),
        get: (projectId) =>
          Promise.resolve((opts.core?.projects ?? []).find((p) => p.id === projectId) ?? null)
      },
      messages: {
        list: (sessionId, window) => {
          const known = (opts.core?.sessions ?? []).some((s) => s.id === sessionId)
          if (!known) return Promise.resolve([])
          return Promise.resolve(coreMessagesPage(opts.core?.messages?.[sessionId] ?? [], window))
        }
      }
    },

    workspace: workspaceNotFakeable(),
    process: processNotFakeable(),
    ...(opts.rpc ? { rpc: opts.rpc } : {}),
    ...(opts.host ? { host: opts.host } : {})
  }

  harness.ctx = ctx
  return harness
}
