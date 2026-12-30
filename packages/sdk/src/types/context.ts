import type {
  BridgeAiAvailability,
  BridgeAiStrictAvailability,
  BridgeAiUsage,
  BridgeApprovalCancelResult,
  BridgeApprovalDecision,
  BridgeApprovalRaiseResult,
  BridgeApprovalRequest,
  BridgeApprovalStatusResult,
  BridgeImageRefusal,
  BridgeImageSpend,
  BridgeLive,
  BridgeTextCompletionRequest,
  BridgeTextCompletionResult,
  PdfPageAnswer,
  PdfPageSize,
  StoredUpload,
  WidgetSelector,
  AnyWidgetSpec,
} from './bridge.js'
import type { SidebarTagColor } from '../generated/sdk-facts.js'

export type { SidebarTagColor }

/**
 * Options for `ctx.db.query` (also published as `PluginDbQueryOptions`).
 *
 * **The default row order is INSERTION order, and the host declares it.** Omit
 * `orderBy` and the host appends `ORDER BY "rowid" ASC`, so paginating with
 * `limit` + `offset` is deterministic. Do not infer this from SQLite: without
 * an `ORDER BY`, SQLite may return rows in any order, and it only holds among
 * SURVIVING rows because every plugin collection has a TEXT primary key — a
 * `VACUUM` may renumber those rowids. Pass `orderBy` explicitly when the
 * ordering matters to your data, not to its arrival.
 *
 * `limit` becomes the SQL `LIMIT` (how many rows come back); pair it with
 * `offset` to page through a collection.
 *
 * `orderBy` applies every column you list, in the order listed. Ties fall back
 * to the row id in the direction of the last listed column (unless `rowid`
 * itself is listed). An empty `orderBy` uses the default insertion order.
 *
 * `where` compares each column by strict equality. A column value may also be
 * `{ gte, lte }` (either side optional) to read a window of one column as a
 * single read, such as a date range: `where: { date: { gte: from, lte: to } }`,
 * or `{ in: [...] }` (1 to 500 plain values) to match any of a short list.
 * Any other operator key is refused.
 */
export interface QueryOptions {
  where?: Record<string, unknown>
  orderBy?: Record<string, 'asc' | 'desc'>
  limit?: number
  offset?: number
  fields?: string[]
}

/**
 * One row in your plugin's sidebar list.
 *
 * **`status` is REQUIRED**, and getting that wrong was expensive: the host
 * validates each row against its push schema and, on any failure, logs one
 * warning and DROPS THAT ROW — it never throws and never returns an error. So
 * an item missing `status` made `setItems` resolve successfully while that row
 * never reached the sidebar. This type declared it optional.
 *
 * At most 200 items per call from a webview; over that the call is rejected.
 */
export interface SidebarItem {
  id: string
  title: string
  /** Required. Free-form, up to 200 chars — e.g. `'3 failing'`, `'idle'`. */
  status: string
  subtitle?: string
  needsYou?: boolean
  /** 0-100. */
  progress?: number
  currentStep?: number
  totalSteps?: number
  /** Up to 5 chars, e.g. `'A+'`. */
  grade?: string
  /** 0-100. */
  score?: number
  lastScanDate?: string
  /** The one item the column is showing. */
  selected?: boolean
  /** `true` offers a Delete action on the row's menu. */
  canDelete?: boolean
  /**
   * `true` marks the row as the one the person keeps at the top — a pinned row shows your
   * plugin's own mark in place of its status dot. The order you send is kept.
   */
  pinned?: boolean
  /**
   * View ids this row belongs to, declared under `ui.sidebar.views`. At most 8 ids of 1 to 40
   * characters; an id no view declares is ignored by the host.
   */
  views?: string[]
  /** A short tag (1 to 40 characters) drawn as a chip beside the row's subtitle. */
  tag?: string
  /** The tag chip's colour: one of `neutral`, `sky`, `emerald`, `amber`, `rose`, `violet`, `teal`, `orange`, `pink`. */
  tagColor?: SidebarTagColor
  /** A Lucide icon name the host resolves; unknown names draw nothing. */
  icon?: string
}

export interface CliRequest {
  method: string
  path: string
  body?: unknown
  query?: Record<string, string>
  caller?: { sessionId: string; proven?: boolean; sessionName?: string }
  person?: true
}

export interface CliResponse {
  status: number
  body?: unknown
}

export type CliHandler = (req: CliRequest) => Promise<CliResponse>

export type PluginCliRequest = CliRequest
export type PluginCliResponse = CliResponse

export interface PluginStorageVersioned {
  value: unknown
  version: number
}

export interface PluginStorageSetOptions {
  ifVersion: number
}

export type PluginStorageConditionalSetResult =
  | { ok: true; version: number }
  | { ok: false; conflict: true; version: number; value: unknown }

export interface PluginStorage {
  get(key: string): Promise<unknown>
  getVersioned?(key: string): Promise<PluginStorageVersioned>
  set(key: string, value: unknown): Promise<void>
  set(
    key: string,
    value: unknown,
    options: PluginStorageSetOptions
  ): Promise<void | PluginStorageConditionalSetResult>
  delete(key: string): Promise<void>
  list(prefix?: string): Promise<{ key: string; value: unknown }[]>
  lastBackupAt?(): Promise<string | null>
}

/**
 * Store and read this plugin's own credentials, encrypted by the operating system's
 * keychain (macOS Keychain, Windows DPAPI, libsecret) rather than kept as plaintext
 * rows the way `PluginStorage` and `PluginDb` are.
 * Requires the `secrets` permission.
 *
 * Scoped to this plugin, in its own table: a plugin holding `storage` but not
 * `secrets` cannot read these values or even enumerate their keys.
 *
 * Four behaviours matter and none of them are visible in the signatures:
 *
 * - `set` THROWS when the machine has no available keyring. There is no plaintext
 *   fallback anywhere, so a `set` that resolves was definitely encrypted.
 * - `get` returns `null` for BOTH "never set" and "stored but no longer
 *   decryptable". Do not read `null` as "nothing here, safe to overwrite".
 * - `list` returns KEYS only. No layer exposes a read-all-values primitive.
 * - A key is 1–256 characters and a value 1–8192. An empty value is rejected
 *   rather than stored, so `''` is never a value you can read back.
 */
export interface PluginSecrets {
  /** The stored secret, or `null` if it is missing OR no longer decryptable. */
  get(key: string): Promise<string | null>
  /** Encrypt and store. Throws if this computer has no available keychain. */
  set(key: string, value: string): Promise<void>
  /** Remove a secret. Succeeds whether or not the key existed. */
  delete(key: string): Promise<void>
  /** The keys this plugin has stored, sorted. Never the values. */
  list(): Promise<string[]>
}

/** This plugin's storage footprint, returned by `ctx.db.stats()`. */
export interface PluginStorageStats {
  /** `dbstat` is page-accurate; `payload-estimate` is the degraded fallback (reads ~33% low). */
  method: 'dbstat' | 'payload-estimate'
  totalRows: number
  /** Allocated bytes across every collection: table b-tree + autoindex + declared indexes. */
  totalBytes: number
  collections: { name: string; rows: number; bytes: number }[]
  /** Payload bytes of this plugin's rows in the shared `plugin_kv` table. */
  kvBytes: number
  /** Payload bytes of this plugin's rows in the shared `plugin_secrets` table. */
  secretsBytes: number
}

export interface PluginDbRow {
  id: string
  created_at: string
  updated_at: string
  [column: string]: unknown
}

export type PluginDbQueryOptions = QueryOptions

export type PluginDbWriteStep =
  | { op: 'insert'; collection: string; data: Record<string, unknown> }
  | {
      op: 'upsert'
      collection: string
      conflictColumns: string[]
      data: Record<string, unknown>
    }
  | { op: 'deleteWhere'; collection: string; where: Record<string, unknown> }

export interface PluginDb {
  insert(collection: string, data: Record<string, unknown>): Promise<PluginDbRow>
  /**
   * Apply 1 to 500 insert, upsert or deleteWhere steps across this plugin's own declared
   * collections in one transaction: every step commits together or none does. Resolves with one
   * affected-row count per step, in order.
   */
  writeBatch(steps: PluginDbWriteStep[]): Promise<number[]>
  query(collection: string, options?: QueryOptions): Promise<PluginDbRow[]>
  getById(collection: string, id: string): Promise<PluginDbRow | null>
  update(collection: string, id: string, fields: Record<string, unknown>): Promise<PluginDbRow>
  updateIf(
    collection: string,
    id: string,
    expect: Record<string, string | number | null>,
    fields: Record<string, unknown>
  ): Promise<{ updated: boolean; row: PluginDbRow | null }>
  delete(collection: string, id: string): Promise<void>
  deleteWhere(collection: string, where: Record<string, unknown>): Promise<void>
  /** Atomic insert-or-update on a declared UNIQUE column tuple; returns the persisted row. */
  upsert(
    collection: string,
    conflictColumns: string[],
    data: Record<string, unknown>
  ): Promise<PluginDbRow>
  /** Row count for one collection, optionally narrowed by the same `where` filter `query` takes. */
  count(collection: string, options?: { where?: Record<string, unknown> }): Promise<number>
  /** This plugin's storage footprint: per-collection row counts and allocated bytes. */
  stats(): Promise<PluginStorageStats>
}

export interface PluginSettings {
  getAll(): Promise<Record<string, unknown>>
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

/**
 * Where a `ctx.rpc` handler call came from. `'desktop'` is the app itself; `'phone'` is a phone
 * with full access, and `device` is an opaque handle stable for one plugin, account and phone
 * (it cannot be reversed to a device or account id). A call that did not come through this
 * plugin's own screen reads `null`.
 */
export type PluginCallOrigin =
  | { readonly where: 'desktop' }
  | { readonly where: 'phone'; readonly device: string }

/**
 * The backend half of your plugin's own panel-to-backend request channel: your panel calls
 * `Omniscio.backend.invoke(method, ...args)` and awaits what your handler returns. Only your own
 * panel (and, where Omniscio relays it, the person's approved phone) can reach it — the local
 * control server that AI agent sessions use cannot. For commands, prefer
 * `createCommandChannel` from `@omniscio/plugin-sdk/commands`, which builds on this.
 *
 * Three host behaviours the signatures cannot show:
 * - Arguments and the return value cross a JSON boundary (the worker uses Node's `json` IPC
 *   serialization): a `Date` arrives as a string, `undefined` in an array as `null`, and a
 *   `BigInt` or cyclic return value fails the call.
 * - A thrown error reaches the panel as its MESSAGE only — no class, no `code`.
 * - The host gives up after 240 seconds, and caps a plugin at 100 calls in flight.
 *
 * Present from Omniscio v0.1.92; `undefined` on older hosts.
 */
export interface PluginRpc {
  /** Register (or replace) the handler for `method`. Handlers stay in the worker. */
  handle(method: string, handler: (...args: unknown[]) => unknown): void
  removeHandler(method: string): void
  emit(channel: string, data: unknown): Promise<void>
  /** Where the current handler call came from — read it at the top of the handler. */
  callOrigin?(): PluginCallOrigin | null
}

/**
 * What this Omniscio can do for a plugin: a curated list of capability tokens such as
 * `'ai-engine-choice'`. Absence of a token means no. Read-only and ungated.
 */
export interface PluginHost {
  getCapabilities(): Promise<string[]>
  /**
   * Ask the host to show the other half of this plugin's own surface: its screen (`'items'`) or
   * its AI sessions (`'sessions'`). The plugin can only move ITSELF, and the host owns the
   * result, so do not treat this call as having won.
   */
  setSurfaceTab(input: {
    tab: 'items' | 'sessions'
    sessionId?: string
    rail?: { width: number; top: number; folded?: boolean }
  }): Promise<void>
  /**
   * Whether this Omniscio permits a pull request in `repoFullName` to be merged ON GitHub. It
   * answers false only for the repository this build was made from — local master is the master
   * there, and a publisher fast-forwards GitHub from it — and true for every other repository.
   * Optional: a host older than this method cannot answer, so read it as
   * `ctx.host?.canMergeOnGitHub?.(repo)` rather than assuming it.
   */
  canMergeOnGitHub?(repoFullName: string): Promise<boolean>
  /**
   * A stable, opaque string for the account this backend was started under: the same for that
   * account every time, different for every other account and every other plugin. A backend of a
   * previous account is refused once another account signs in.
   */
  accountNamespace?(): Promise<string>
  listAgentAccess?(): Promise<{
    allowed: Array<{
      sessionId: string
      grantedAt: string
      source: 'picker' | 'panel'
      name: string
      project: string
      status: string
    }>
    candidates: Array<{ sessionId: string; name: string; project: string; status: string }>
  }>
  revokeSession?(sessionId: string): Promise<{ ok: true }>
}

export interface PluginUsage {
  record(action: string, count?: number): Promise<void>
}

export type PluginMemberRole = 'owner' | 'admin' | 'member' | 'guest'

export type PluginLaunchKind = 'url' | 'path' | 'exe' | 'cmd'

export interface PluginLogger {
  info(message: string, ...args: unknown[]): void
  warn(message: string, ...args: unknown[]): void
  error(message: string, ...args: unknown[]): void
  debug(message: string, ...args: unknown[]): void
}

export interface PluginEvents {
  emit(channel: string, data: unknown): Promise<void>
  /**
   * Subscribe to a channel.
   *
   * **On the BACKEND this returns nothing.** It was typed `() => void`, so
   * `const off = ctx.events.on(...); off()` type-checked and threw
   * `TypeError: off is not a function`. There is no unsubscribe path at all on
   * this surface — no `events.off`, no unsubscribe message in the worker
   * protocol, and the handler set is append-only — so a subscription lives
   * until the worker exits. Guard inside your handler instead.
   *
   * The WEBVIEW surface genuinely does return an unsubscribe; `BridgeEvents`
   * narrows this member to say so.
   */
  on(channel: string, handler: (data: unknown) => void): void
}

/**
 * Every status AMC can report for a session, in the host's own order.
 *
 * ONE list, because this vocabulary is the host's: `ALL_SESSION_STATUSES` in the
 * app's `src/shared/types/session-status.ts` owns it, and the app's own test
 * (`tests/unit/author-sdk-session-vocabulary-drift.test.ts`) fails the build if
 * this tuple and the host's ever disagree, in either direction.
 *
 * The TYPE is deliberately an OPEN union: the `(string & {})` arm keeps editor
 * autocomplete for the known values while still accepting a status the host
 * adds later. A closed union would turn an exhaustive `switch` into a silent
 * misroute the day that happens.
 */
export const SESSION_STATUSES = [
  'running',
  'needs_you',
  'error',
  'stalled',
  'starting',
  'ready',
  'terminating',
  'ended',
  'archived',
  'paused',
  'waiting'
] as const

export type SessionStatus = (typeof SESSION_STATUSES)[number] | (string & {})

/**
 * What a session is waiting for when it reports `needs_you`, `error` or
 * `waiting`, in the host's own order. `null` when it is not waiting on anything.
 *
 * The host owns this vocabulary too: `ALL_PENDING_ACTIONS` in the app's
 * `src/shared/types/session-status.ts`, pinned to this tuple by the same test as
 * {@link SESSION_STATUSES}. It is here in full rather than in part, because a
 * plugin author's exhaustive `switch` over a shortened list silently misroutes
 * every state the list does not name.
 *
 * Open, for the same reason as {@link SessionStatus}.
 */
export const SESSION_PENDING_ACTIONS = [
  'question',
  'plan_approval',
  'permission_request',
  'rate_limited',
  'api_error',
  'auth_error',
  'user_stopped',
  'spend_cap_stopped',
  'subagent_timeout',
  'wait_timeout',
  'response_aborted',
  'recovery_failed',
  'machine_gone',
  'machine_unreachable',
  'mission',
  'suspended',
  'merge_conflict',
  'balance_parked',
  'disk_space_blocked',
  'folder_wait',
  'pipeline_complete',
  'attention_other',
  'overseer_handoff',
  'overseer_status_update',
  'spawner_skipped',
  'review_loop_cap',
  'declared_wait'
] as const

export type SessionPendingAction = (typeof SESSION_PENDING_ACTIONS)[number] | (string & {})

/**
 * One message from `ctx.sessions.getMessages()` — the BACKEND shape.
 *
 * The body field is called `text` here. On both webview surfaces the very same
 * row arrives with the body in `content` instead
 * ({@link BridgeSessionMessage}, {@link HistoryMessage}). That split is why
 * plugin code has historically hedged with `m.text ?? m.content ?? ''`; you do
 * not need the hedge if you use the type for the surface you are actually on.
 */
export interface SessionMessage {
  id: string
  /**
   * `'user'` for operator turns, `'assistant'` for agent turns, otherwise the
   * host's raw source — `'system'` rows reach you unfiltered on this surface.
   */
  role: 'user' | 'assistant' | 'system' | (string & {})
  /** The message body. Raw: tool calls and tool output are NOT stripped here. */
  text: string
  /** The agent's own words with activity and tool lines removed; for a non-assistant row, the same as `text`. */
  answer?: string
  /** True while an assistant turn is still streaming. */
  partial?: boolean
  /**
   * Opaque position of this row in the transcript. Pass the last row's cursor as
   * `after` to read the next page; absent on hosts older than paging.
   */
  cursor?: string
  timestamp: string
  /**
   * Pages the assistant turn actually fetched through WebFetch, in fetch order.
   * Each entry carries the url argument and the page title when the tool result
   * carried one, otherwise an empty string. Absent on turns that fetched no page
   * and on non-assistant rows; at most 50 entries, url at most 2048 characters,
   * title at most 300.
   */
  fetchedPages?: Array<{ url: string; title: string }>
}

export interface PluginSessionImage {
  data: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
}

export interface PluginSubjectIdentifiers {
  email?: string
  phone?: string
  handle?: string
  uid?: string
}

export interface PluginSessionCreateOptions {
  prompt?: string
  userInitiated?: boolean
  clientRequestId?: string
  provider?: string
  model?: 'genius' | 'smart' | 'worker' | 'basic' | (string & {})
  locked?: boolean
  access?: 'text' | 'web'
  startedBy?: 'me' | 'agent'
  name?: string
  /**
   * A pre-written opening reply shown at once as the agent's first message, with the setup
   * `prompt` held back until the person answers it. Needs a non-empty `prompt`, and is refused
   * together with `scope`. On an engine that cannot read a deferred prompt, the session starts
   * immediately with the prompt shown instead.
   */
  stockResponse?: string
  /**
   * Optional one-line note shown above the stock opening reply, naming where the chat came from.
   * Needs `stockResponse`.
   */
  originNote?: string
  /**
   * Thinking level for the session's model. Refused when given together with `scope`.
   */
  thinkingLevel?: 'auto' | 'minimal' | 'low' | 'medium' | 'high' | 'max' | 'xhigh' | 'ultra' | null
  /**
   * Route through which the engine is called; `null` leaves the default route.
   * Refused when given together with `scope`.
   */
  route?: string | null
  /**
   * Id of a custom provider configured in the app. Refused when given together with `scope`.
   */
  customProviderId?: string | null
  /**
   * Id of a configured engine instance. Refused when given together with `scope`.
   */
  engineInstanceId?: string | null
  /**
   * Turn individual MCP servers on or off by name; the plugin's own declared servers are
   * merged in. Refused when given together with `scope`, and refused behind the plugin floor.
   */
  mcpOverrides?: Record<string, boolean>
  /**
   * Per-skill preference. Refused when given together with `scope`, and refused behind the
   * plugin floor.
   */
  skillPreferences?: Record<string, 'inherit' | 'on' | 'off'>
  /**
   * Id of a saved SSH host to run the session on. Refused behind the plugin floor and when
   * given together with `scope`.
   */
  sshRemoteId?: string | null
  /**
   * Name of a WSL distribution to run the session in. Refused behind the plugin floor and
   * when given together with `scope`.
   */
  wslDistro?: string | null
  /**
   * Where the session runs: `'local'` on this computer, `'cloud'` on the app's cloud where the
   * host allows it, or `'auto'` to leave the choice to the host. While the plugin floor locks
   * the session to this computer, `'cloud'` is refused. Running on another computer or in the
   * shared pool is not supported and is refused out loud. Refused when given together with `scope`.
   */
  location?: 'local' | 'cloud' | 'auto'
}

export interface PluginSessionCreateResult {
  sessionId: string
  locked?: true
  startedBy?: 'agent'
}

/**
 * What a session status carries beside the status itself. `recoveryTerminal`
 * is `true` once auto-recovery has given up on the session for good, and
 * `false` while it is still retrying or was never in recovery.
 */
export interface SessionStatusInfo {
  pendingAction: SessionPendingAction | null
  recoveryTerminal: boolean
}

export interface SessionDisplay {
  label: string
  colourKey: 'agent' | 'needs-you' | 'error' | 'ready' | 'question' | 'approval' | 'ember-400' | 'ember-500' | 'surface-500' | 'surface-600'
}

/** What `getStatus(sessionId, { detail: true })` resolves to. */
export interface SessionStatusDetail extends SessionStatusInfo {
  display?: SessionDisplay
  status: SessionStatus
  name?: string
  /** The engine the session actually runs on (the host's default chain may have decided it). */
  provider?: string | null
  /** The model the session actually runs on, or null when the engine default was used. */
  model?: string | null
}

export type PluginSessionUsageKind = 'known' | 'estimated' | 'unknown'

/** What `ctx.sessions.getUsage(sessionId)` resolves to. `cumulativeUSD` is null exactly when `kind` is 'unknown'. */
export interface PluginSessionUsage {
  ok: true
  kind: PluginSessionUsageKind
  sessionId: string
  cumulativeUSD: number | null
}

export type PluginSessionNextFreeReason =
  | 'rolling-window'
  | 'in-flight-reservations'
  | 'cap-lowered'

/** What `ctx.sessions.getDailyBudget()` resolves to: the same source admission reads, advisory. */
export interface PluginSessionDailyBudget {
  ok: true
  advisory: true
  limit: number
  used: number
  reserved: number
  remaining: number
  nextFreeAt: string | null
  nextFreeReason: PluginSessionNextFreeReason | null
}

export interface PluginSessionDailyBudgetUnavailable {
  ok: false
  code: 'unavailable'
}

export type PluginSessionRevealOutcome = 'navigated' | 'suggested' | 'inbox-card' | 'refused'

export interface PluginSessionRevealResult {
  outcome: PluginSessionRevealOutcome
}

export interface PluginSessions {
  /**
   * Create a session on your plugin's own virtual project.
   *
   * There is no `projectId` option. Earlier versions of this SDK declared one
   * and the host has never read it — the project is always derived from your
   * plugin id (`__plugin_<id>__`), so code passing a project appeared to target
   * it and silently did not.
   *
   * `userInitiated` marks the session as user-provoked rather than
   * plugin-background, which is what decides whether AMC surfaces it in the
   * sidebar or hides it as plugin chatter. It is read on THIS backend surface
   * only; the webview's `Omniscio.session.create` silently discards it.
   *
   * The session has NO built-in tools (Read, Bash, Edit…) unless the manifest
   * declares `sessionTools: true` (see `PluginManifest.sessionTools`).
   *
   * Pass a stable `clientRequestId` (1 to 128 characters) when you may retry:
   * a create that repeats it within 10 minutes returns the first session's id
   * instead of starting another one.
   */
  create(opts: PluginSessionCreateOptions): Promise<PluginSessionCreateResult>
  /**
   * Send a follow-up message to one of your sessions.
   *
   * Pass a stable `clientRequestId` (1 to 128 characters) as the fourth argument
   * when you may retry: a send that repeats it within 10 minutes returns the
   * first delivery instead of injecting the operator message a second time. The
   * key is read positionally (the host reads the fourth argument), so pass
   * `undefined` for `options` when you only need the key.
   *
   * Omitting it keeps the older in-flight-only behaviour: two calls that overlap
   * collapse onto one delivery, but a retry after the first has settled delivers
   * again.
   */
  sendMessage(
    sessionId: string,
    text: string,
    options?: { images?: PluginSessionImage[]; subject?: PluginSubjectIdentifiers },
    clientRequestId?: string
  ): Promise<void>
  /**
   * Resolves a bare status string.
   *
   * Backend-only shape. The webview's `Omniscio.session.getStatus` resolves
   * `{ status, pendingAction }` instead — same method name, two shapes. Check
   * which surface you are on before comparing the result to a string.
   */
  getStatus(sessionId: string): Promise<SessionStatus>
  /**
   * Opt-in object form: `{ status, pendingAction, recoveryTerminal }`. An older
   * host ignores the option and resolves the bare string.
   */
  getStatus(sessionId: string, opts: { detail: true }): Promise<SessionStatusDetail>
  /**
   * Batched status read for up to 50 of YOUR sessions in one host call.
   *
   * The answer maps each id you own to its status; an id the plugin does not own
   * or that no longer exists is omitted.
   */
  getStatuses(ids: string[]): Promise<Record<string, SessionStatus>>
  /**
   * What one of YOUR sessions has cost so far, with the confidence the engine allows.
   *
   * `kind: 'known'` is a price the engine reports exactly; `'estimated'` is an engine the host
   * prices from its own table; `'unknown'` is an engine that reports no dollar figure at all
   * (subscription-billed), and then `cumulativeUSD` is null - never a made-up zero.
   */
  getUsage(sessionId: string): Promise<PluginSessionUsage>
  /**
   * The hidden background-session budget this plugin's daily starts are checked against.
   *
   * Advisory: it reads the SAME limit and 24-hour count admission reads, so a plugin can tell
   * how many starts it has left and when the next one frees up, without attempting a spawn.
   */
  getDailyBudget(): Promise<PluginSessionDailyBudget | PluginSessionDailyBudgetUnavailable>
  /**
   * A page of the raw transcript, unfiltered.
   *
   * Of the three message-read surfaces this is the only genuinely raw one:
   * partial (still-streaming) rows are NOT filtered out and `system` rows are
   * included, so a poll can observe a half-written assistant turn. The two
   * webview surfaces both drop partial rows.
   *
   * Without `opts` the host returns up to 500 rows from the start. Pass `after`
   * (the `cursor` of the last row you saw) to continue, and `limit` (1-10000)
   * to size the page. Each row carries a `cursor`; older hosts ignore options.
   */
  getMessages(
    sessionId: string,
    opts?: { after?: string; limit?: number }
  ): Promise<SessionMessage[]>
  stop(sessionId: string): Promise<void>
  archive(sessionId: string): Promise<void>
  reveal(sessionId: string): Promise<PluginSessionRevealResult>
  /**
   * Permanently erase a hidden background session your plugin created in its own
   * sandbox and never revealed: the host stops it, then deletes the session and
   * every message it stored, at once (not a hidden or archived row). Rejects, and
   * removes nothing, for a session a person can see (`userInitiated` or revealed),
   * one launched into a real project, another plugin's session, one already gone,
   * or one that cannot be stopped. Desktop only: a paired phone cannot call it.
   */
  delete(sessionId: string): Promise<void>
  /**
   * The handler's second argument carries `pendingAction` and
   * `recoveryTerminal`. An older host calls it with the status only.
   *
   * Watching a session that is gone does nothing: the refused subscription is
   * logged and the plugin backend keeps running.
   */
  onStatusChange(
    sessionId: string,
    handler: (status: SessionStatus, info: SessionStatusInfo) => void
  ): () => void
  /**
   * Start one session per target project from a single prompt — 1 to 20 targets.
   *
   * Gated twice: the manifest must declare `sessions.launchAny`, AND the plugin
   * must be built-in or classified first-party by the Marketplace.
   */
  fanout(opts: PluginSessionFanoutOptions): Promise<PluginSessionFanoutResult>
  /**
   * Attach a pull request to one of this plugin's sessions, so the person sees
   * it on the session row and in the PR list.
   *
   * `snapshot` is what you already know about the PR (title, state, branches);
   * anything you leave out keeps whatever the host has stored. `refresh: true`
   * re-links a PR the person DISMISSED; without it a dismissed PR stays
   * dismissed and the answer is `{ linked: false, reason: 'dismissed' }`.
   */
  linkPullRequest(
    sessionId: string,
    input: PluginSessionLinkPullRequestInput
  ): Promise<PluginSessionLinkPullRequestResult>
}

export type PluginPullRequestState = 'open' | 'closed' | 'merged'

export interface PluginPullRequestSnapshot {
  title: string | null
  state: PluginPullRequestState | null
  headBranch: string | null
  baseBranch: string | null
  isDraft: boolean | null
  syncedAt: string | null
}

export interface PluginPullRequestWatch {
  active: boolean
  startedAt: string | null
  startedBy: 'person' | 'agent' | null
  wakes: number
  lastWakeAt: string | null
  endedAt: string | null
  endedReason: string | null
}

export interface PluginPullRequestLink {
  host: string
  repository: string
  number: number
  url: string
  sessionId: string
  source: 'created' | 'manual' | 'detected' | 'agent'
  linkedAt: string
  snapshot: PluginPullRequestSnapshot
  watch?: PluginPullRequestWatch
}

export interface PluginSessionLinkPullRequestInput {
  /** The pull request's web URL. */
  url: string
  /** What you already know about it; omitted fields keep the host's stored value. */
  snapshot?: {
    title?: string | null
    state?: string | null
    headBranch?: string | null
    baseBranch?: string | null
    isDraft?: boolean | null
  }
  /** Re-link a PR the person dismissed. */
  refresh?: boolean
}

export type PluginSessionLinkPullRequestResult =
  | { linked: true; link: PluginPullRequestLink }
  | { linked: false; reason: 'bad-url' | 'no-session' | 'dismissed' }

export interface PluginSessionFanoutOptions {
  prompt: string
  targets: Array<{
    projectId: string
    provider?: string
    model?: string
    thinkingLevel?: string
    mcpOverrides?: Record<string, boolean> | null
    location?: 'local' | 'cloud'
  }>
  name?: string
  peerAwareness?: boolean
  swarm?: boolean
}

export interface PluginSessionFanoutResult {
  launched: Array<{ sessionId: string; projectId: string; provider: string; model: string | null }>
  queued: Array<{ projectId: string; position: number; etaSeconds: number }>
  skipped: Array<{
    projectId: string
    reason: string
    kind?: 'foreign' | 'retired'
  }>
  swarmBoard?: string
}

/**
 * Options for {@link PluginAi.generateStructured}. The host forces the model to
 * call `tool`, so the JSON Schema you want filled goes in `tool.inputSchema` —
 * there is no separate `schema` field. `prompt` and `systemPrompt` are each
 * capped at 32 KB host-side (a spend guard), and every call counts against a
 * per-plugin daily cost ceiling.
 */
export interface PluginAiStructuredRequest {
  /** The user-turn text the model reads. */
  prompt: string
  /** The tool the model is forced to call; its input is what you get back. */
  tool: {
    name: string
    description?: string
    /** JSON Schema describing the object the model must produce. */
    inputSchema: Record<string, unknown>
  }
  systemPrompt?: string
  /** Route to the premium model instead of the default. Costs more. */
  premium?: boolean
}

export interface PluginEngineCatalog {
  version: number
  defaults: {
    session: { provider: string; model: string | null; label: string }
    writing: { provider: string; model: string | null; label: string }
  }
  engines: Array<{
    id: string
    label: string
    ready: boolean
    writing: boolean
    writingReady: boolean
    canRunNoTools?: boolean
    defaultModel: string | null
    models: Array<{ id: string; label: string }>
    data: {
      operator: string
      hostedIn: string | null
      passesOn: boolean
      dependsOnModel: boolean
    }
  }>
  agentsLocked?: boolean
}

export interface PluginAi {
  generateMessage(
    systemPrompt: string,
    userPrompt: string,
    opts?: { provider?: string; model?: string }
  ): Promise<string>
  generateTextViaSubscription(
    systemPrompt: string,
    userPrompt: string,
    opts?: { model?: string }
  ): Promise<string>
  listEngines(): Promise<PluginEngineCatalog>
  getImageSpend(): Promise<BridgeImageSpend | BridgeImageRefusal>
  generateTitle(text: string): Promise<string>
  /**
   * Whether an AI these calls can use is set up: a Claude API key or Claude
   * setup, or the shared road allowed to bundled and store plugins (an API
   * key or the own-key seat; dev and sideloaded plugins cannot use it).
   * False when neither can serve. Unpinned calls use the shared road only
   * when there is no Claude road and Claude is not set up. Pinned Claude
   * models or providers, and images, still need the Claude road.
   */
  isConfigured(): Promise<boolean>
  hasOpenAiKey(): Promise<boolean>
  askOpenAiWebSearch(opts: { question: string; model?: string }): Promise<{
    provider: 'openai'
    model: string
    question: string
    answerText: string
    citations: string[]
    checkedAt: string
  }>
  /**
   * Forced-tool generation — resolves with the model's raw structured output
   * (the tool input), already matching `tool.inputSchema`. Available to plugin
   * webviews and worker backends alike.
   */
  generateStructured(opts: PluginAiStructuredRequest): Promise<unknown>
  /**
   * Which route a {@link completeText} would take RIGHT NOW: the person's API
   * key, their Claude subscription, or none — with the host-chosen model, its
   * list price and the route's limits.
   *
   * Never throws for "not configured": that is `route: 'none'`. Call it before
   * offering a completion, so the person is never shown an action that cannot
   * run.
   */
  availability(): Promise<BridgeAiAvailability>
  /** The seat a {@link completeText} pinned to `model` would use right now. */
  availability(ask: { model: string }): Promise<BridgeAiStrictAvailability>
  /**
   * This plugin's own AI use for the local calendar month so far. Read-only; it takes no argument, so a
   * plugin can only read its own use.
   *
   * Tokens and dollars are exact for calls billed to an API key. A call billed to the person's
   * Claude plan counts as a request and an estimated dollar figure, never as tokens.
   */
  usage(): Promise<BridgeAiUsage>
  /**
   * One text completion, on the person's API key when there is one, else their
   * Claude subscription (only if the manifest declares `ai.subscription`).
   *
   * The HOST chooses the model unless you pin one with `model`; a pinned request runs only on a
   * direct Anthropic API key. An unknown field is refused.
   * `expectRoute` is the route you showed the person and budgeted for: if the
   * host would now answer on a different route the call is refused
   * `route-changed` instead of running.
   *
   * A model-side failure is RETURNED as `{ ok: false, kind }`, not thrown.
   *
   * Backend only: abort `options.signal` to stop the call. It then rejects with an `AbortError`. A
   * cancelled call on the person's Claude plan does not count toward the day's call ceiling. A
   * cancelled call that had already reached a paid API key can still be billed, so it stays in the
   * spend figures. An older Omniscio refuses the second argument.
   */
  completeText(
    request: BridgeTextCompletionRequest,
    options?: { signal?: AbortSignal }
  ): Promise<BridgeTextCompletionResult>
}

/**
 * How a file's bytes are spelled in the string you pass or receive. `'utf8'` (the default) is
 * text; `'base64'` is the raw bytes, so binary files (images, PDFs, zips) survive intact.
 */
export type PluginFileEncoding = 'utf8' | 'base64'

export interface PluginFs {
  /**
   * With `{ encoding: 'base64' }` resolves the file's raw bytes as base64 (no text
   * extraction, up to the host's 64 MiB read cap). Without it, text, as before.
   */
  readFile(relativePath: string, opts?: { encoding?: PluginFileEncoding }): Promise<string>
  /**
   * With `{ encoding: 'base64' }`, `content` is decoded and the raw bytes are written. A
   * malformed base64 string, or one that decodes to over 20 MiB, is refused and nothing is
   * written. Without it, `content` is written as UTF-8 text, as before.
   *
   * A file bigger than 20 MiB is written in pieces: send the first piece without `append`
   * (it starts the file, replacing any earlier one), then each later piece with
   * `{ append: true }` (it is added to the end; the file is created if it is not there). Each
   * piece is at most 20 MiB and the whole file at most 64 MiB; a piece that would take the file
   * past 64 MiB is refused and nothing of it is written. If a later piece fails, the earlier
   * pieces stay on disk: write the file again from its first piece. Pieces sent at the same moment
   * are written one at a time and each lands whole, but await each piece: pieces sent without
   * waiting may land in any order. Split text on whole
   * characters, and prefer `base64` for anything that is not plain text.
   */
  writeFile(
    relativePath: string,
    content: string,
    opts?: { encoding?: PluginFileEncoding; append?: boolean; durable?: boolean }
  ): Promise<void>
  exists(relativePath: string): Promise<boolean>
  listDir(relativePath?: string): Promise<string[]>
  deleteFile(relativePath: string): Promise<void>
  /**
   * Builds a zip file at `destination` from files in your data folder. Each source is `{ path, name? }`: the file, and the
   * name it gets inside the zip (default: the file's own name; use `folder/file.pdf` to make folders). Names are checked: no
   * absolute path, no `..`, no backslash. A call takes at most 5,000 files and 256 MiB of files together; past that it is
   * refused in plain words (error `reason` `zip-too-many-files` or `zip-too-large`) before anything is read or written. An
   * existing file at `destination` is replaced by a whole zip, never left half written. Optional: feature-detect it.
   */
  zipCreate?(destination: string, sources: PluginZipSource[]): Promise<PluginZipCreated>
  /**
   * Lists what is inside a zip in your data folder: name, size, compressed size, date and whether it is a folder. The
   * zip can be any size (it is read from the disk entry by entry); more than 50,000 entries is refused. Names are labels:
   * never join one to a path. A zip with an entry named like a path out of its folder stops the walk at that entry (`zip-unsafe-name`). Optional: feature-detect it.
   */
  zipList?(relativePath: string): Promise<PluginZipEntry[]>
  /**
   * Reads ONE entry of a zip, by its exact name: text by default, or `{ encoding: 'base64' }` for raw bytes. The zip can be any
   * size; the entry is capped at 64 MiB uncompressed (`reason` `zip-entry-too-large`, checked against what really comes out,
   * not only the size the zip claims). A name that is not in the zip is `zip-no-such-entry`; a password-protected entry is
   * `zip-encrypted`; a file that is not a zip is `zip-unreadable`. Nothing is written. Optional: feature-detect it.
   */
  zipReadEntry?(relativePath: string, name: string, opts?: { encoding?: PluginFileEncoding }): Promise<string>
  /**
   * Reads SEVERAL entries of a zip in ONE walk of the zip's directory, in the order you name them: `[{ name, content }]`. Every call walks
   * the whole directory, so a plugin that unpacks a zip asks for a batch at a time (up to 5,000 names) and not one call per entry. The entries
   * together may hold at most 64 MiB uncompressed (`zip-entry-too-large` past that: ask for fewer at a time). A name that is not in the zip
   * is `zip-no-such-entry`; the same name twice is `zip-duplicate-name`. Optional: feature-detect it.
   */
  zipReadEntries?(relativePath: string, names: string[], opts?: { encoding?: PluginFileEncoding }): Promise<PluginZipEntryContent[]>
}

/** One file to put in a new zip (`ctx.fs.zipCreate`): the file, and the name it gets inside the zip. */
export interface PluginZipSource {
  path: string
  name?: string
}

/** One entry read by `ctx.fs.zipReadEntries`: its name and its content (text, or base64 when asked). */
export interface PluginZipEntryContent {
  name: string
  content: string
}

/** What `ctx.fs.zipCreate` made. */
export interface PluginZipCreated {
  entries: number
  inputBytes: number
  zipBytes: number
}

/** One entry of a zip, as `ctx.fs.zipList` lists it. */
export interface PluginZipEntry {
  name: string
  size: number
  compressedSize: number
  modified: string
  isDirectory: boolean
}

/**
 * `ctx.export` — the one export call a background worker may make. Every other export call
 * opens a native dialog and stays on a screen (`AgentMC.export`).
 */
export interface PluginExport {
  /**
   * Renders each file's `html` to a PDF and writes it under `directory`, a folder inside the
   * plugin's own data folder (a relative path is taken from its root). 1-32 files, each `name`
   * ending in `.pdf` and distinct; all of them are checked before any is rendered, so one
   * refused name writes nothing. The files are made one after another; if one fails, the files
   * before it stay written and the message says how many. Each PDF may be up to 20,000,000
   * bytes. Needs the `storage` permission, like `ctx.fs`.
   */
  writePdfs(opts: {
    directory: string
    files: {
      name: string
      html: string
      preferCSSPageSize?: boolean
      landscape?: boolean
    }[]
  }): Promise<{ files: { name: string; bytes: number }[] }>
}

export interface PluginCrmLeadInput {
  inquiryId: string
  name: string
  phone?: string
  email?: string
  message: string
  preferredTime?: string
  sourceRef: string
  companyId: string
  country: string
}

export type PluginCrmLeadStatus =
  | 'created'
  | 'exists'
  | 'held'
  | 'refused'
  | 'busy'
  | 'erp-off'
  | 'no-crm'

export interface PluginCrmLeadAnswer {
  status: PluginCrmLeadStatus
  leadId?: string
}

export interface PluginCrmCompany {
  id: string
  name: string
}

export type PluginCrmListStatus = 'ok' | 'refused' | 'busy' | 'erp-off' | 'no-crm'

export interface PluginCrmListAnswer {
  status: PluginCrmListStatus
  companies: PluginCrmCompany[]
}

export interface PluginContractorRecoveryDue {
  withdraw: boolean
  drain: boolean
  renew: boolean
}

export interface PluginContractorRecoveryInstalled {
  epoch: number
  revision: number
  phase: string
  bindings: { live: string | null; staging: string | null } | null
  withdrawal_pending: boolean
  due: PluginContractorRecoveryDue
}

export type PluginContractorRecoveryStatus = 'ok' | 'refused' | 'busy' | 'erp-off' | 'no-crm'

export interface PluginContractorRecoveryAnswer {
  status: PluginContractorRecoveryStatus
  installed: PluginContractorRecoveryInstalled | null
}

export type PluginContractorHostReportFact =
  | { kind: 'withdrawal_confirmed'; revoked_at: string }
  | { kind: 'drained'; remaining: number; complete: boolean }
  | { kind: 'renewed'; expires_at: string }

export interface PluginContractorHostReportInput {
  companyId: string
  expectedEpoch: number
  expectedRevision: number
  bindingId: string
  operationId: string
  fact: PluginContractorHostReportFact
}

export type PluginContractorHostReportStatus = 'applied' | 'held' | 'refused' | 'busy' | 'erp-off' | 'no-crm'

export interface PluginContractorHostReportAnswer {
  status: PluginContractorHostReportStatus
  code?: string
  detail?: string
}

export interface PluginCrm {
  createLead(input: PluginCrmLeadInput): Promise<PluginCrmLeadAnswer>
  listCompanies(): Promise<PluginCrmListAnswer>
  contractorRecovery(input: { companyId: string }): Promise<PluginContractorRecoveryAnswer>
  contractorHostReport(input: PluginContractorHostReportInput): Promise<PluginContractorHostReportAnswer>
}

export interface PluginHttpInit extends RequestInit {
  timeoutMs?: number
  retry?:
    | number
    | {
        maxRetries?: number
        baseDelayMs?: number
        maxDelayMs?: number
        retryNonIdempotent?: boolean
        retryOnTimeout?: boolean
      }
}

export interface PluginHttpResponse {
  ok: boolean
  status: number
  headers?: Record<string, string>
  json(): Promise<unknown>
  text(): Promise<string>
}

export interface PluginHttp {
  fetch(url: string, options?: PluginHttpInit): Promise<Response>
}

/**
 * Schedule recurring work. Requires the `cron` permission.
 *
 * Every method here crosses an RPC, so all three return promises — they were
 * typed `void`/`boolean`. That is not cosmetic:
 *
 * - `register` REJECTS on an empty id or an invalid cron expression. Typed as
 *   `void`, nothing awaited it, so an invalid schedule became an unhandled
 *   rejection in the host log and the job simply never ran.
 * - `isRegistered` was typed as a bare `boolean` while returning a Promise, so
 *   `if (ctx.cron.isRegistered(id))` was **always truthy** — a Promise object is
 *   never falsy. Every guarded re-register path built on it was dead code.
 */
export interface PluginCron {
  register(
    id: string,
    schedule: string,
    handler: () => void | Promise<void>
  ): Promise<void>
  unregister(id: string): Promise<void>
  /** Await this. See the note above — the old `boolean` made every guard true. */
  isRegistered(id: string): Promise<boolean>
}

export interface PluginCli {
  handle(path: string, handler: CliHandler): void
  removeHandler(path: string): void
}

/** A row this plugin shows in the person's system tray menu, under the plugin's name. */
export interface PluginTrayMenuItem {
  id: string
  label: string
  icon?: string
  position?: 'top' | 'bottom'
}

/**
 * `ctx.tray` - the backend's rows in the system tray menu. Rows belong to the plugin and
 * disappear when it is disabled; adding a row with an id you already used replaces it.
 * A click reaches `onMenuItemClick` without opening Omniscio's main window. The popup
 * page declared under `ui.trayPopup` opens beside the tray with `openPopup`.
 */
export interface PluginTray {
  addMenuItem(item: PluginTrayMenuItem): Promise<void>
  removeMenuItem(itemId: string): Promise<void>
  updateMenuItem(
    itemId: string,
    fields: { label?: string; enabled?: boolean; checked?: boolean }
  ): Promise<void>
  /**
   * Opens your `ui.trayPopup` page beside the tray, or brings it forward when it is already
   * open. Resolves `'opened'` for a new popup, `'already-open'` when the existing one was
   * brought forward, and `'refused'` when it could not be shown. Rejects without a tray
   * click in the last 5 seconds or when the manifest declares no `ui.trayPopup` page.
   */
  openPopup(): Promise<'opened' | 'already-open' | 'refused'>
  /** Closes your tray popup if it is open. Needs no tray click. */
  closePopup(): Promise<void>
  /** Fires when the person clicks one of your rows. Returns the unsubscribe function. */
  onMenuItemClick(callback: (itemId: string) => void): () => void
}

/**
 * `ctx.window` - open one of this plugin's own declared pages in a separate window.
 *
 * The key names a page declared under `ui.windows` in the manifest; set that declaration's
 * `alwaysOnTop` to true to keep the window above other windows. The window runs on the
 * plugin's own origin and session, cannot open further windows, and cannot navigate away from
 * that origin. It remembers where the person last moved and sized it, and never reopens by
 * itself at launch. `window:closed` reaches the plugin with the window's key, and
 * `window:visibility` carries `{ key, state }` for `shown`, `hidden`, `minimized`, `restored`
 * and `closed`.
 *
 * A declaration with `floating: true` (first-party plugins only) opens one small frameless
 * window that stays on top and never takes keyboard focus on open or update. `setBounds` moves
 * and resizes it, down to a small pill, and `focus` gives it the keyboard. Omniscio asks Windows
 * to leave it out of screen captures. That is best effort, never proof that the window is private:
 * Remote Desktop viewers still see the window, Windows 10 before version 2004 shows it as a black
 * box, its title and what accessibility readers read are not covered, macOS screen capture can
 * still record it, and Linux has no capture exclusion. Omniscio does not ask for
 * the window on every macOS Space. On Windows it may appear on every virtual desktop. A window
 * opened or moved while you are presenting can appear on the shared screen.
 * `captureProtected` answers `true` only when the exclusion was requested on Windows without an
 * error. Do not decide to show private content on that answer alone. A first-party backend also
 * hears its manifest `keybindings` while Omniscio is in the background, as the
 * `keybindings:command` event carrying `{ commandId }`.
 */
export interface PluginWindow {
  open(key: string): Promise<'opened' | 'already-open' | 'refused'>
  close(key: string): Promise<void>
  /** Floating windows only. Absent on an Omniscio that predates it. */
  setBounds?(key: string, bounds: { x?: number; y?: number; width?: number; height?: number }): Promise<void>
  /** Floating windows only. Absent on an Omniscio that predates it. */
  focus?(key: string): Promise<void>
  /**
   * Floating windows only. `true` means the window is open and its exclusion from screen
   * captures was requested on Windows without an error. It is best effort, not a promise that
   * nobody can see the window. `false` on macOS, on Linux and for a closed window. Absent on an
   * Omniscio that predates it.
   */
  captureProtected?(key: string): Promise<boolean>
}

export interface PluginSidebar {
  /**
   * `null` CLEARS the badge, and a short string is allowed for a non-numeric
   * marker — both were unspellable while this took `number` alone.
   *
   * Requires the `notifications` permission (`setItems` does not). Since the
   * call returns a promise nothing awaits, a denial surfaces as an unhandled
   * rejection in the host log rather than at your call site.
   */
  setBadge(count: number | string | null): void
  /** At most 200 items; a longer array is rejected outright. */
  setItems(items: SidebarItem[]): void
}

/**
 * `ctx.widget` — your plugin's live widgets, from the backend. Requires BOTH the
 * `chrome` and `chrome.widget` permissions. The same checks and the same 250 ms
 * per-widget coalescing as `Omniscio.widget` on a page. There is no `action`
 * here: an action needs a person's click. Absent on an Omniscio older than this SDK:
 * check `ctx.widget` before calling it.
 */
export interface PluginBackendWidget {
  /** Replace the widget's spec. The last call in a 250 ms window wins. */
  set(spec: AnyWidgetSpec, selector?: WidgetSelector): Promise<void>
  /** Remove the widget's data. */
  clear(selector?: WidgetSelector): Promise<void>
}

/**
 * Toasts and OS notifications. Requires the `notifications` permission — which
 * this type never mentioned, and which matters more than usual here: the call
 * returns a promise the SDK types as `void`, so a permission denial surfaces as
 * an unhandled rejection in the log rather than at your call site.
 *
 * A malformed payload is dropped with a warning host-side, never thrown.
 */
export interface PluginToast {
  /**
   * `type` is OPTIONAL and includes `'warning'`, which this type omitted — a
   * `'warning'` toast was unspellable and any 4th value was silently discarded.
   */
  show(opts: {
    message: string
    type?: 'info' | 'success' | 'warning' | 'error'
    /** Up to 60000. */
    durationMs?: number
  }): void
  /** `body` is optional host-side. */
  notify(opts: { title: string; body?: string }): void
}

export interface PluginAuthUser {
  uid: string
  email: string
  displayName: string | null
  photoURL: string | null
}

export interface PluginAuthSession {
  provider: 'google' | 'github'
  accessToken: string
  scopes: string[]
  /** Epoch ms — the plugin should re-request near/after this.
   *  For providers without native expiry (GitHub), the broker sets a synthetic 8h TTL. */
  expiresAt: number
  account: { uid: string; email: string }
}

export type WorkerTokenResult =
  | { ok: true; token: string; expiresAt: number; uid: string; origin?: string }
  | {
      ok: false
      reason: 'signed-out' | 'not-allowed' | 'refused' | 'unavailable'
      retryAfterMs?: number
    }

export interface WorkerTokenOptions {
  refresh?: boolean
}

export interface PluginAuth {
  getUser(): Promise<PluginAuthUser | null>
  getGoogleIdToken(): Promise<string | null>
  getWorkerToken(options?: WorkerTokenOptions): Promise<WorkerTokenResult>
  isAuthenticated(): Promise<boolean>
  onAuthStateChange(handler: (user: PluginAuthUser | null) => void): () => void
  requestSignIn(): Promise<{ success: boolean }>
  getSession(
    provider: 'google' | 'github',
    scopes: string[],
    options?: { createIfNone?: boolean; forceNewSession?: boolean }
  ): Promise<PluginAuthSession | null>
}

/**
 * One row your plugin contributes to AMC's unified inbox.
 *
 * **`timestamp` is REQUIRED** — it is what the inbox orders on, and the plugin
 * owns recency. A shape failure makes the host log a warning and drop the
 * WHOLE batch silently rather than throwing, so an item without a timestamp
 * meant `setItems` resolved and nothing appeared.
 *
 * `body`, `icon`, `priority`, `actionLabel` and `actionId` were declared here
 * and have never existed host-side; the real optional fields are `subtitle` and
 * `dotColor`. Sending the old shape is what triggered the silent drop.
 */
export interface InboxItem {
  id: string
  title: string
  /** Required ISO timestamp — the inbox's sort key. */
  timestamp: string
  subtitle?: string
  /** Overrides the per-source dot colour. */
  dotColor?: string
  quiet?: boolean
}

export interface InboxDismissal {
  itemId: string
  dismissed: boolean
}

export interface PluginMyInboxItem {
  id: string
  kind: 'alert' | 'session'
  title: string
  createdAt: string
  asksYou: boolean
}

export interface PluginMyInboxQuery {
  limit?: number
}

export interface PluginMyInboxPage {
  items: PluginMyInboxItem[]
  truncated: boolean
}

export type PluginAlertAck =
  | { stored: true; created: boolean }
  | { stored: false; reason: 'agent-alerts-off' | 'not-stored' | 'failed' | 'queued' }

export type PluginAlertResolveAck = { resolved: true } | { resolved: false; reason: 'failed' }

export interface PluginInbox {
  /** At most 500 items. Replaces this plugin's whole set. */
  setItems(items: InboxItem[]): Promise<void>
  /**
   * Raise a one-off alert, independent of the `setItems` list.
   *
   * `body` is markdown. `dedupKey` suppresses repeats and is namespaced to your
   * plugin host-side, so it cannot collide with another plugin's.
   *
   * `ownerNeedsToSee: true` declares THIS card one the person should see now, so the
   * host also sends it to their phone (the same page an owner-critical alert gets).
   * Reserve it for the few cards that are worth an interruption — the host's push
   * ceilings, a re-page cooldown and notification silence all still apply — and cap
   * your own use, because every use spends the person's attention.
   *
   * Resolves `{ stored: true, created }` once the card is stored (`created: false` means it
   * coalesced onto your earlier card with the same `dedupKey`), or `{ stored: false, reason }`
   * when it is not. It never rejects for a storage failure. Re-posting the same `dedupKey` is
   * always safe. An older host resolves `undefined`: that means the host cannot say, not that it failed.
   */
  postAlert(opts: {
    title: string
    body: string
    dedupKey?: string
    /** Your own plugin id: also posts the card into the Team Chat channels the person routed it to. */
    chatRouteTag?: string
    /** `false` with a kept `chatRouteTag`: post to Team Chat only, not the person's inbox. */
    inboxVisible?: boolean
    openPlugin?: boolean
    /** Page the person's phone about this one card. See the method docs above. */
    ownerNeedsToSee?: boolean
    /** File this card in the person's Omniscio hub instead of the routine alerts pile.
     *  `'omniscio'` is the only value: the host owns which project that is. Filing only — it
     *  does not page the phone, so use it for the card that belongs where the person lives. */
    hub?: 'omniscio'
  }): Promise<void>
  postAlert(opts: {
    title: string
    body: string
    dedupKey?: string
    chatRouteTag?: string
    inboxVisible?: boolean
    openPlugin?: boolean
    ownerNeedsToSee?: boolean
    hub?: 'omniscio'
    acknowledge: true
  }): Promise<PluginAlertAck>
  resolveAlert(opts: { dedupKey: string; openPlugin?: boolean; hub?: 'omniscio' }): Promise<PluginAlertResolveAck>
  onDismiss(handler: (dismissal: InboxDismissal) => void): () => void
  listMine(query?: PluginMyInboxQuery): Promise<PluginMyInboxPage>
}

/**
 * Outcome of {@link PluginRecording.start}.
 *
 * A REFUSAL IS NOT A REJECTION. The recorder being off, already busy,
 * rate-limited, or the user dismissing the native confirm all RESOLVE with
 * `{ ok: false, error }`. So `await start()` succeeding tells you nothing —
 * branch on `ok` before touching `recordingId`.
 */
export type RecordingStartResult =
  | { ok: true; recordingId: string }
  | { ok: false; error: string }

/** Outcome of {@link PluginRecording.stop}. Also resolves rather than rejecting. */
export interface RecordingStopResult {
  ok: boolean
  error?: string
}

/**
 * The redacted view a plugin gets of one recording.
 *
 * Deliberately carries NO file path, share token, or transcript — the host
 * redacts them, so there is no field here to reach them through. `filename`,
 * `sizeBytes` and `createdAt` were previously declared and never existed;
 * `startedAt` is the field that was meant by `createdAt`.
 */
export interface Recording {
  id: string
  status: string
  durationMs: number
  sourceType: string
  sourceLabel: string
  startedAt: string
  /** `null` while still recording. */
  endedAt: string | null
}

/**
 * Start and stop screen recordings, mediated entirely host-side.
 * Requires the `recording` permission (Tier-1 elevated).
 *
 * The plugin never chooses a capture source, never receives frames or file
 * descriptors, and cannot delete or share a recording — `getShareUrl` and
 * `delete` were declared by earlier versions of this SDK and have never existed
 * host-side. They are deliberate non-capabilities, not missing wiring.
 *
 * Every `start` requires a fresh native confirm the plugin cannot bypass, and
 * `list`/`get` only ever return recordings THIS plugin started.
 */
export interface PluginRecording {
  /**
   * Begin recording. Takes no arguments: the host owns source selection and
   * discards anything passed. Resolves a discriminated result — see
   * {@link RecordingStartResult}.
   */
  start(): Promise<RecordingStartResult>
  /**
   * Stop a recording by its ID — a BARE STRING, not a handle object. Passing an
   * object resolves `{ ok: false }` silently rather than throwing, so this is a
   * mistake nothing surfaces at runtime.
   *
   * Only works for a recording this plugin started AND that is still the
   * active one.
   */
  stop(recordingId: string): Promise<RecordingStopResult>
  /** Recordings this plugin started. `[]` when there are none. */
  list(): Promise<Recording[]>
  /** `null` — never a throw — for an unknown or non-owned id. */
  get(recordingId: string): Promise<Recording | null>
}

export interface PluginEmailMessage {
  to: string
  subject: string
  html: string
  idempotencyKey?: string
  fromName?: string
}

export type PluginEmailFailureReason =
  | 'invalid-input'
  | 'not-permitted'
  | 'from-name-not-permitted'
  | 'from-name-not-allowed'
  | 'not-set-up'
  | 'rate-limited'
  | 'plugin-daily-cap'
  | 'duplicate'
  | 'recipient-unsubscribed'
  | 'recipient-rejected'
  | 'daily-send-cap'
  | 'monthly-send-cap'
  | 'recipient-limit'
  | 'plugin-daily-cap'
  | 'address-unavailable'
  | 'account-suspended'
  | 'server-error'

export type PluginEmailSendResult =
  | { ok: true; id: string; deduped: boolean }
  | { ok: false; reason: PluginEmailFailureReason }

export interface PluginEmailIssue {
  to: string[]
  subject: string
  html: string
  sendAt: string
  idempotencyKey?: string
  fromName?: string
}

export type PluginEmailScheduleReason =
  | 'invalid-input'
  | 'not-permitted'
  | 'from-name-not-permitted'
  | 'from-name-not-allowed'
  | 'not-set-up'
  | 'not-available'
  | 'server-error'
  | 'send-at-passed'
  | 'send-at-too-far'
  | 'too-many-recipients'
  | 'schedule-limit'
  | 'not-found'
  | 'already-sent'

export interface PluginEmailSchedule {
  scheduleId: string
  state: 'scheduled' | 'sending' | 'continuing' | 'held' | 'sent' | 'cancelled' | 'failed'
  sendAt: string
  total: number
  sent: number
  remaining: number
  unsubscribed: string[]
  rejected: string[]
  failed: number
  nextAttemptAt: string | null
  subject?: string | null
}

export type PluginEmailScheduleRefusal = { ok: false; reason: PluginEmailScheduleReason }

export type PluginEmailScheduleResult =
  | { ok: true; scheduleId: string; sendAt: string; recipients: number }
  | PluginEmailScheduleRefusal

export type PluginEmailSender =
  | { ok: true; state: 'ready'; address: string }
  | { ok: true; state: 'not-claimed' }
  | { ok: true; state: 'signed-out' }

export interface PluginEmail {
  send(message: PluginEmailMessage): Promise<PluginEmailSendResult>
  schedule(issue: PluginEmailIssue): Promise<PluginEmailScheduleResult>
  cancel(scheduleId: string): Promise<{ ok: true } | PluginEmailScheduleRefusal>
  status(scheduleId: string): Promise<{ ok: true; schedule: PluginEmailSchedule } | PluginEmailScheduleRefusal>
  list(): Promise<{ ok: true; schedules: PluginEmailSchedule[] } | PluginEmailScheduleRefusal>
  sender(): Promise<PluginEmailSender>
}

export interface PluginOutboundMailbox {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  fromAddress: string
  fromName?: string
}

export interface PluginOutboundMailMessage {
  mailbox: PluginOutboundMailbox
  to: string
  subject: string
  text: string
  unsubscribeMailto?: string
  replyTo?: string
}

export type PluginOutboundMailResult =
  | { ok: true; messageId: string }
  | { ok: false; reason: 'not-permitted' | 'invalid-input' | 'shared-domain' | 'send-failed' }

export interface PluginOutboundMail {
  send(message: PluginOutboundMailMessage): Promise<PluginOutboundMailResult>
}

/** Autonomy for a connected channel: draft only, ask every time, or post inside the written policy. */
export type PluginChannelAutonomy = 'draft-only' | 'approve-each' | 'auto-within-policy'

export interface PluginChannelPolicy {
  autonomy: PluginChannelAutonomy
  dailyCap: number
  minIntervalMinutes: number
  brandVoice: string
  blockedTerms: string[]
  linkAllowed: boolean
}

export type PluginChannelNetwork =
  | 'x'
  | 'linkedin'
  | 'facebook-pages'
  | 'instagram'
  | 'threads'
  | 'pinterest'
  | 'tiktok'
  | 'youtube'
  | 'reddit'
  | 'discord'
  | 'slack'
  | 'bluesky'
  | 'mastodon'

export interface PluginChannelConnectArgs {
  network: PluginChannelNetwork
  label?: string
  organizationId?: string
  pageId?: string
}

export interface PluginChannelView {
  id: string
  network: PluginChannelNetwork
  handle: string
  displayName: string | null
  connectedAt: string
  policy: PluginChannelPolicy
}

export interface PluginChannelSegment {
  text: string
  images?: string[]
}

export interface PluginChannelPublishArgs {
  channelId: string
  segments: PluginChannelSegment[]
  link?: string
  replyToId?: string
  idempotencyKey?: string
  requireImmediate?: boolean
}

export interface PluginChannelDoorResult {
  ok: boolean
  state?: string
  itemId?: string
  postId?: string | null
  permalink?: string | null
  approvalId?: string | null
  reason?: string
  message?: string
}

export interface PluginChannels {
  list(): Promise<{ channels: PluginChannelView[] }>
  connectBegin(args: PluginChannelConnectArgs): Promise<Record<string, unknown>>
  connectStatus(args: { flowId: string }): Promise<Record<string, unknown>>
  connectCancel(args: { flowId: string }): Promise<{ ok: boolean }>
  disconnect(args: { channelId: string }): Promise<{ ok: boolean; message?: string }>
  publish(args: PluginChannelPublishArgs): Promise<PluginChannelDoorResult>
  schedule(args: PluginChannelPublishArgs & { scheduledFor: string }): Promise<PluginChannelDoorResult>
  delete(args: { channelId: string; postId: string }): Promise<{ ok: boolean; removed?: boolean; message?: string }>
  metrics(args: { channelId: string; postIds: string[] }): Promise<Record<string, unknown>>
  getPolicy(args: { channelId: string }): Promise<Record<string, unknown>>
  setPolicy(args: { channelId: string; policy: Partial<PluginChannelPolicy> }): Promise<Record<string, unknown>>
}

/**
 * One text message `ctx.sms.send()` sends from the user's paired phone.
 *
 * `to` is one phone number, never a list. `idempotencyKey` is optional and
 * namespaced to your plugin before it reaches the phone, so a retry sends once.
 */
export interface PluginSmsMessage {
  to: string
  message: string
  idempotencyKey?: string
}

export type PluginSmsFailureReason =
  | 'invalid-input'
  | 'not-paired'
  | 'rate-limited'
  | 'monthly-limit-reached'
  | 'send-failed'

export type PluginSmsSendResult =
  | { ok: true; guid: string }
  | { ok: false; reason: PluginSmsFailureReason }

/** What `ctx.sms.status()` reports about the paired phone and the monthly ceiling. */
export interface PluginSmsStatus {
  ok: true
  paired: boolean
  monthlySent: number
  monthlyLimit: number | null
  monthlyRemaining: number | null
}

/**
 * Send a text through the user's paired phone. Requires the elevated `sms.send`
 * permission. Backend only; the host owns the phone, the monthly ceiling and a
 * per-plugin rate limit.
 */
export interface PluginSms {
  send(message: PluginSmsMessage): Promise<PluginSmsSendResult>
  status(): Promise<PluginSmsStatus>
}

/** What `ctx.encryption.status()` answers: `enabled` is true only when the user's Omniscio data is encrypted right now. */
export interface PluginEncryptionStatus {
  enabled: boolean
}

/**
 * Ask whether Database Encryption is on. Requires the `encryption.read` permission.
 * Backend only. Throws when the user has turned off "Let apps see if encryption is on".
 */
export interface PluginEncryption {
  status(): Promise<PluginEncryptionStatus>
}

export type PluginPickedItemKind = 'transcript' | 'email-thread'

export type PluginPickedTranscriptProvider = 'fathom' | 'fireflies' | 'granola'

export type PluginPickedItemChoice = {
  id: string
  provider: 'fathom' | 'fireflies' | 'granola' | 'gmail'
  title: string
  subtitle: string
}

export type PluginPickedTranscript = {
  kind: 'transcript'
  provider: PluginPickedTranscriptProvider
  title: string
  when: string | null
  summary: string | null
  transcript: string
}

export type PluginPickedEmailMessage = {
  from: string
  to: string
  date: string
  bodyText: string
}

export type PluginPickedEmailThread = {
  kind: 'email-thread'
  subject: string
  messages: PluginPickedEmailMessage[]
}

export type PluginPickedItem = PluginPickedTranscript | PluginPickedEmailThread

export type PluginPickedItemRefusal =
  | 'consent_required'
  | 'local_only'
  | 'invalid_input'
  | 'not_connected'
  | 'nothing_to_pick'
  | 'read_failed'
  | 'host_unavailable'

export type PluginPickedItemResult =
  | { ok: true; status: 'picked'; item: PluginPickedItem }
  | { ok: false; status: 'cancelled' }
  | { ok: false; status: 'refused'; reason: PluginPickedItemRefusal }

export interface PluginPickedItemNamespace {
  /** Ask the person to pick ONE meeting transcript or email thread, then read only that one. */
  pick(request: { kind: PluginPickedItemKind }): Promise<PluginPickedItemResult>
}

/** Base64 MP3 returned by `ctx.tts.synthesize()`. Play it in the webview via a data: URL. */
export interface SynthesizedSpeech {
  audioBase64: string
  mime: 'audio/mpeg'
}

/**
 * Text to speech, using whichever voice the user configured in AMC.
 * Requires the `tts` permission.
 *
 * Synthesis is metered AI spend. The host enforces its own per-plugin daily cap
 * (shared with the `ai` capability) and throws once the cap is hit, so treat a
 * rejection from `synthesize()` as an expected runtime state, not a bug.
 */
export interface PluginTts {
  /** False when the user has TTS disabled or has configured no voice provider. */
  isAvailable(): Promise<boolean>
  synthesize(text: string): Promise<SynthesizedSpeech>
}

/** A project the user granted this plugin access to. */
export interface HistoryProject {
  id: string
  name: string
}

/** A session the user granted this plugin access to, directly or via its project. */
export interface HistorySession {
  id: string
  name: string
  projectId: string
  status: SessionStatus
  lastActiveAt: string
}

/**
 * One message from `Omniscio.sessionHistory.getMessages()` — the cleanest of the
 * three message-read surfaces, and the only one with a closed role union.
 *
 * The host filters `system` rows and still-streaming rows out entirely, then
 * strips tool calls and tool output from the body. Compare
 * {@link SessionMessage} (backend, field named `text`, nothing filtered) and
 * the webview's `BridgeSessionMessage` (field named `content`, keeps `system`).
 */
export interface HistoryMessage {
  id: string
  role: 'user' | 'assistant'
  /** Plain conversation text. Tool calls, tool output and file contents are stripped by the host. */
  content: string
  timestamp: string
}

/** Outcome of a `requestAccess()` round trip. `cancelled` is true when the user dismissed the picker. */
export interface HistoryGrantResult {
  requestId: string
  cancelled?: boolean
  sessionIds?: string[]
  projectIds?: string[]
}

/**
 * Read the user's PAST AMC sessions and projects.
 * Requires the `sessions.readHistory` permission.
 *
 * Strictly opt-in and default-deny: the plugin sees nothing until the user picks
 * specific projects/sessions in the grant picker raised by `requestAccess()`.
 * `getMessages()` throws for a session that was never granted, returns text only,
 * and every read is written to an audit log the plugin cannot touch.
 */
export interface PluginSessionHistory {
  listProjects(): Promise<HistoryProject[]>
  listSessions(): Promise<HistorySession[]>
  getMessages(sessionId: string): Promise<HistoryMessage[]>
  /** Opens the user's grant picker. Resolves once they choose or cancel. */
  requestAccess(options?: { kinds?: ('session' | 'project')[] }): Promise<HistoryGrantResult>
}

/** A Firebase account the user is signed into via the Firebase CLI. */
export interface FirebaseAccount {
  email: string
  active: boolean
}

export interface FirebaseProject {
  projectId: string
  displayName: string
}

export interface FirebaseSetupStatus {
  cliInstalled: boolean
  signedIn: boolean
  accounts: { email: string }[]
  firebaseAccess: 'ok' | 'needs-tos' | 'unknown'
  billing: { checked: boolean; hasOpenAccount: boolean }
}

/**
 * Enumerate the user's Firebase accounts and projects, and start an interactive login.
 * Requires the `firebase` permission.
 *
 * Backed by the user's locally installed Firebase CLI. Every list method resolves to
 * an EMPTY array when the CLI is missing, times out, or returns an unparseable
 * payload — it never rejects — so check `setupStatus()` to tell "none" from "no CLI".
 */
export interface PluginFirebase {
  listAccounts(): Promise<FirebaseAccount[]>
  listProjects(): Promise<FirebaseProject[]>
  listProjectsForAccount(email: string): Promise<FirebaseProject[]>
  setupStatus(): Promise<FirebaseSetupStatus>
  /** Spawns a detached `firebase login`. `started` only reports that the spawn succeeded. */
  startLogin(): Promise<{ started: boolean }>
}

/** Headline totals for one spend window. All money is USD. */
export interface SpendWindow {
  /** Agent-coding shadow value — what the coding work would have cost at API rates. Not a bill. */
  codingValue: number
  /** Total metered background-feature spend, plan-covered and real combined. */
  backgroundTotal: number
  /**
   * The real out-of-pocket slice of `backgroundTotal` (billed to a real API
   * key). This is the BACKGROUND slice ONLY.
   *
   * **A window's total real money is `outOfPocket + codingOutOfPocket`.** The
   * SDK omitted the second term entirely, so anything reporting `outOfPocket`
   * as "what this cost me" UNDER-REPORTED actual spend.
   */
  outOfPocket: number
  /**
   * The real out-of-pocket slice of CODING sessions — billed to an own-key
   * metered vendor or a real Anthropic API key. Disjoint from `outOfPocket`,
   * and zero when all coding ran on a subscription. Never fold it into
   * `outOfPocket`; add it.
   */
  codingOutOfPocket: number
}

/** One engine's coding line in the yesterday drill-down. */
export interface SpendEngineLine {
  engine: string
  value: number
  sessions: number
  /** True when this engine's spend is real money (own API key) rather than
   *  subscription-covered. Drives the report's per-engine key marker. */
  outOfPocket: boolean
}

/** One background-feature line in the yesterday drill-down. */
export interface SpendFeatureLine {
  label: string
  total: number
  real: number
  count: number
}

/** One notable individual charge, deduped by (feature, model, apiKey). */
export interface SpendCharge {
  amount: number
  feature: string
  model: string
  apiKey: boolean
  count: number
  session: string | null
}

/** The full breakdown returned by `ctx.spend.getBreakdown()`. */
export interface SpendReportBreakdown {
  generatedAt: string
  windows: {
    yesterday: SpendWindow
    week: SpendWindow
    month: SpendWindow
  }
  codingEngines: SpendEngineLine[]
  backgroundFeatures: SpendFeatureLine[]
  /** Empty unless yesterday's biggest single charge was at least $0.10. */
  notableCharges: SpendCharge[]
}

/** The provider usage a plugin reports for one live voice reply it ran on the user's own key. */
export interface PluginLiveVoiceUsageReport {
  /** The live voice provider, e.g. `openai`. */
  provider: string
  /** The model the call ran on. A model the host cannot price is recorded as not reported. */
  model?: string
  /** The provider's own id for the reply, so a re-reported reply is counted once. */
  operationId?: string
  usage: {
    inAudioTokens?: number
    outAudioTokens?: number
    inSeconds?: number
    outSeconds?: number
    sessionSeconds?: number
    textItems?: number
  }
}

/**
 * AI cost and usage totals, for building spend reports, plus the one write a plugin may make.
 * `getBreakdown` requires the `spend` permission; `reportLiveVoiceUsage` requires `spend.report`.
 *
 * Returns the host's GLOBAL spend across all of the user's accounts, not a
 * plugin-scoped slice. The host resolves the time windows and timezone itself,
 * so there is nothing to pass and no window to widen.
 */
export interface PluginSpend {
  getBreakdown(): Promise<SpendReportBreakdown>
  /**
   * Report one live voice reply's provider usage so the host prices it into the central spend
   * ledger. The host, never the plugin, decides the price, clamps every number and bounds the
   * plugin's daily total.
   */
  reportLiveVoiceUsage(report: PluginLiveVoiceUsageReport): Promise<void>
}

/** One cause a reading named, in the words the person was shown. */
export interface PluginPerformanceCause {
  id: string
  label: string
  findingId: string | null
}

/** One reading in a page of past readings: its verdict, one-line summary and top cause, with no causes. */
export interface PluginPerformanceReadingSummary {
  id: string
  capturedAtMs: number
  verdict: 'fine' | 'slow' | 'critical'
  summary: string
  topCause: string | null
}

/** The newest performance reading: its verdict, one-line summary and the causes it named. */
export interface PluginPerformanceReading extends PluginPerformanceReadingSummary {
  causes: PluginPerformanceCause[]
}

/** One measurement from the newest reading, with the unit and the direction that is good. */
export interface PluginPerformanceMetric {
  key: string
  label: string
  unit: string
  betterWhen: 'higher' | 'lower'
  ops: string[]
  value: number | null
}

export interface PluginPerformanceMetricsSnapshot {
  readingId: string
  capturedAtMs: number
  metrics: PluginPerformanceMetric[]
}

export interface PluginPerformanceFinding {
  id: string
  readingId: string
  statement: string
  causeKey: string
  confidence: 'low' | 'medium' | 'high'
  foundAtMs: number
  status: string
}

export interface PluginPerformanceFix {
  id: string
  kind: string
  title: string
  status: 'proposed' | 'applied' | 'undone'
  updatedAtMs: number
}

export interface PluginPerformancePage<T> {
  items: T[]
  nextCursor: string | null
  hasMore: boolean
}

/** Every read answers with this envelope; `apiVersion` moves when a shape changes. */
export interface PluginPerformanceEnvelope<T> {
  apiVersion: 1
  data: T
}

/** A page of readings, findings or fixes, newest first (at most 200 rows each). */
export interface PluginPerformanceQuery {
  limit?: number
  before?: string
}

export interface PluginPerformanceFindingQuery extends PluginPerformanceQuery {
  status?: string
}

/**
 * Read-only performance data from this computer: the newest reading and its causes, the newest
 * measurements, and pages of past readings, findings and proposed fixes. A page of past readings
 * carries each reading's verdict, summary and top cause; only the newest reading names its causes.
 * Requires the `performance.read` permission.
 *
 * Free text is already scrubbed of file paths, user names and personal details when it arrives.
 */
export interface PluginPerformance {
  latestReading(): Promise<PluginPerformanceEnvelope<PluginPerformanceReading | null>>
  latestMetrics(): Promise<PluginPerformanceEnvelope<PluginPerformanceMetricsSnapshot | null>>
  readings(
    query?: PluginPerformanceQuery
  ): Promise<PluginPerformanceEnvelope<PluginPerformancePage<PluginPerformanceReadingSummary>>>
  findings(
    query?: PluginPerformanceFindingQuery
  ): Promise<PluginPerformanceEnvelope<PluginPerformancePage<PluginPerformanceFinding>>>
  fixes(
    query?: PluginPerformanceQuery
  ): Promise<PluginPerformanceEnvelope<PluginPerformancePage<PluginPerformanceFix>>>
}

export interface PluginCreditBalance {
  availableMicroUsd: number
}

export interface PluginCredits {
  getBalance(): Promise<PluginCreditBalance>
}

export type MarketingReportPeriod = 'current' | 'previous'

export interface MarketingReportRequest {
  report: string
  windowDays: number
  period: MarketingReportPeriod
}

export interface MarketingReportWindow {
  startDay: string
  endDay: string
}

export interface MarketingReport {
  report: string
  windowDays: number
  period: MarketingReportPeriod
  window: MarketingReportWindow | null
  comparable: boolean
  generatedAt: string
  data: unknown
}

export interface MarketingDripRequest {
  windowDays?: number
}

export interface MarketingDripToggleRequest {
  enabled: boolean
  acknowledgedReason?: string
}

export interface MarketingFlowSwitches {
  visitorNurture: boolean
  firstWin: boolean
  winBack: boolean
}

export interface MarketingDripSettings {
  enabled: boolean
  dailySendCap: number
  launchAt: string | null
  updatedAt: string | null
  disabledReason: string | null
  flows: MarketingFlowSwitches
}

export interface MarketingDripStep {
  step: number
  dayOffset: number
  key: string
}

export interface MarketingDripFlow {
  name: string
  label: string
  audience: 'user' | 'lead'
  codeEnabled: boolean
  switchKey: 'visitorNurture' | 'firstWin' | 'winBack' | null
  switchOn: boolean
  running: boolean
  steps: MarketingDripStep[]
}

export interface MarketingDripState {
  generatedAt: string
  windowDays: number
  switch: MarketingDripSettings
  flows: MarketingDripFlow[]
  report: MarketingReport
}

export interface MarketingDripToggleState {
  generatedAt: string
  switch: MarketingDripSettings
  flows: MarketingDripFlow[]
}

export interface PluginMarketing {
  getReport(request: MarketingReportRequest): Promise<MarketingReport>
  getDrip(request?: MarketingDripRequest): Promise<MarketingDripState>
  setDrip(request: MarketingDripToggleRequest): Promise<MarketingDripToggleState>
}

/** One public page, read signed out from a site this app lists. */
export interface PublicPageReadRequest {
  /** The host-owned site id, for example `meta-ad-library`. A site id the app does not list is refused. */
  site: string
  /** The page address. It must be an https URL on that site's exact origin, under its allowed path. */
  url: string
}

export interface PublicPageReadResult {
  finalUrl: string
  status: number
  html: string
}

export interface PluginPublicPage {
  read(request: PublicPageReadRequest): Promise<PublicPageReadResult>
}

export type ListingFillFieldType = 'text' | 'email' | 'url' | 'tel' | 'textarea' | 'select'

export type ListingFillRisk = 'single-field-form' | 'auto-submit'

export interface ListingFillSelectOption {
  value: string
  label: string
}

export interface ListingFillField {
  fingerprint: string
  label: string
  name: string
  id: string
  type: ListingFillFieldType
  maxLength: number | null
  required: boolean
  options: ListingFillSelectOption[]
  formKey: string
}

export interface ListingFillFieldValue {
  fingerprint: string
  value: string
}

export type ListingFillRefusalCode =
  | 'not-available'
  | 'builtin-only'
  | 'malformed-url'
  | 'not-https'
  | 'credentials-in-url'
  | 'private-host'
  | 'redirected'
  | 'load-failed'
  | 'timeout'
  | 'busy'
  | 'rate-limited'
  | 'unknown-preview'
  | 'preview-closed'
  | 'page-changed'
  | 'sign-in-page'
  | 'challenge-page'
  | 'payment-fields'
  | 'too-many-fields'
  | 'duplicate-field'
  | 'unsupported-field'
  | 'value-too-long'
  | 'value-not-allowed'
  | 'missing-field'
  | 'auto-submit-risk'
  | 'consent-required'
  | 'consent-expired'
  | 'consent-used'
  | 'consent-mismatch'
  | 'cancelled'
  | 'plugin-turned-off'

export interface ListingFillRefusal {
  ok: false
  code: ListingFillRefusalCode
  message: string
}

export interface ListingFillPreviewRequest {
  url: string
}

export interface ListingFillPreviewResult {
  ok: true
  previewId: string
  finalUrl: string
  origin: string
  path: string
  fields: ListingFillField[]
  risks: ListingFillRisk[]
}

export interface ListingFillConsentRequest {
  previewId: string
  fields: ListingFillFieldValue[]
  draftVersion: string
}

export interface ListingFillConsentResult {
  ok: true
  consent: string
  expiresAt: string
}

export interface ListingFillFillRequest {
  previewId: string
  consent: string
  fields: ListingFillFieldValue[]
}

export interface ListingFillFillResult {
  ok: true
  filled: number
}

export interface PluginListingFill {
  preview(request: ListingFillPreviewRequest): Promise<ListingFillPreviewResult | ListingFillRefusal>
  requestConsent(
    request: ListingFillConsentRequest
  ): Promise<ListingFillConsentResult | ListingFillRefusal>
  fill(request: ListingFillFillRequest): Promise<ListingFillFillResult | ListingFillRefusal>
}

/** Absolute worktree ROOT path. `null` means the main checkout. */
export type WorktreeRef = string | null

/**
 * Identifies a project, and optionally one of its worktrees, that a
 * `WorkspaceApi` call targets.
 */
export interface WorkspaceScope {
  projectId: string
  worktree: WorktreeRef
}

/**
 * A scoped, RELATIVE path into a project. `path` is deliberately relative: the
 * host joins it onto the scope's root and re-checks the result, so a forged
 * absolute or `..`-escaping path cannot reach outside the grant. `resolve()` is
 * the only door an absolute path enters by.
 */
export interface WorkspaceHandle extends WorkspaceScope {
  path: string
}

/** One filesystem entry, as returned by `glob()` and `stat()`. */
export interface WorkspaceEntry {
  path: string
  size: number
  mtimeMs: number
  isDir: boolean
}

/** The fixed names `findInstructionFiles()` looks for. */
export type InstructionFileName =
  | 'CLAUDE.md'
  | 'CLAUDE.local.md'
  | 'AGENTS.md'
  | '.claude'
  | '.claude/CLAUDE.md'

/** One instruction file or folder found by `findInstructionFiles()`. `isLink`
 *  is true for a symlink or junction, which is reported as itself. */
export interface InstructionFileEntry {
  name: InstructionFileName
  isFolder: boolean
  isLink: boolean
}

/** One folder on the chain. `readable: false` means the host could not tell
 *  whether an instruction file is there: treat it as found, never as clean. */
export interface InstructionFolder {
  /** Absolute folder path. */
  path: string
  /** True for the user's home folder, whose `.claude` is Claude's own
   *  user configuration rather than a project instruction folder. */
  isHome: boolean
  readable: boolean
  entries: InstructionFileEntry[]
}

/** One repo backing a project. `branch` is `null` when the checkout is detached. */
export interface WorkspaceCheckout {
  repoPath: string
  branch: string | null
}

/**
 * Lifecycle status of the AMC session attached to a worktree, as reported by
 * `listWorktrees()`.
 *
 * - `'cleanup'` has zero assignment sites host-side. It is carried for parity
 *   with the host's own union — never expect to observe it.
 */
export type WorktreeStatus = 'active' | 'merging' | 'merged' | 'cleanup' | 'conflict' | 'failed'

/**
 * One worktree of a project, or the main checkout, as returned by `listWorktrees()`.
 *
 * - `checkouts` has one entry for a repo-rooted project, and one entry per repo
 *   for an umbrella project.
 * - `session` is `null` when no AMC session is currently attached to this worktree.
 */
export interface WorktreeInfo {
  /** Absolute root path. For the main checkout, this is the project folder itself. */
  path: string
  /** `null` for the main checkout — the value to put in a `WorkspaceScope.worktree`. */
  ref: WorktreeRef
  isMain: boolean
  /** `'main'` for the main checkout, otherwise the worktree's basename with any
   *  trailing `-<TS>` suffix split off. */
  label: string
  /** Parsed from the worktree basename's `-<TS>` suffix when present, else
   *  `null`. Note `label` above has that suffix already split off. */
  createdAt: string | null
  checkouts: WorkspaceCheckout[]
  session: { id: string; name: string; status: WorktreeStatus } | null
  updatedAt: string | null
}

/** Options for `glob()`. */
export interface WorkspaceGlobOpts {
  /** Added to the host's default excludes (`.git`, `node_modules`, the project's
   *  own worktree roots, and `.gitignore` walked as ignore rules) — not a
   *  replacement for them. */
  exclude?: string[]
  includeIgnored?: boolean
  includeNodeModules?: boolean
  includeWorktrees?: boolean
}

/** One project this plugin currently holds a runtime grant for. */
export interface WorkspaceProjectRef {
  projectId: string
  name: string
}

/**
 * Per-handle outcome of one `writeFiles()` entry.
 *
 * A batch is NOT atomic and one bad handle does not fail the others: each entry
 * independently reports `{ ok: true }` or `{ error }`. So a resolved promise is
 * not evidence every write landed — check each element.
 */
export type WorkspaceWriteFilesResult = { handle: WorkspaceHandle } & (
  | { ok: true }
  | { error: string }
)

/**
 * The finished result of one `run()`, as returned by the host.
 *
 * NAMED FOR `run`, DESPITE THE `Exec` IN IT — this is not what
 * {@link WorkspaceApi.exec} returns (that is
 * {@link WorkspaceExecStartResult}). The name mirrors the host's own
 * `WorkspaceExecResult`, whose `workspaceExec()` function implements `run`, and
 * is kept rather than corrected so the two sides still `git diff` cleanly.
 *
 * `run` is BLOCKING and resolves once, so there is no job id and nothing to
 * poll. It also never rejects for an ordinary command failure: a non-zero exit,
 * a spawn failure and a timeout all resolve with this object, so branch on
 * `exitCode` / `timedOut` rather than reaching for `catch`.
 *
 * - `exitCode` is `null` when the command timed out or could not be spawned.
 * - `stdout` / `stderr` are each capped at 1 MiB host-side. On a timeout the
 *   host appends `\n[timed out]` to `stderr`.
 * - `silent` is true only when the command ran WITHOUT raising the user's
 *   confirm dialog — see {@link WorkspaceApi.run}.
 */
export interface WorkspaceExecResult {
  exitCode: number | null
  stdout: string
  stderr: string
  silent: boolean
  timedOut: boolean
}

/** The one argument to {@link WorkspaceApi.run}. */
export interface WorkspaceRunRequest {
  scope: WorkspaceScope
  /**
   * A bare command NAME, not a shell line — e.g. `'git'`. 1–128 characters.
   * The host resolves it against a PATH deliberately filtered to exclude the
   * project itself and any `node_modules/.bin`, so a repo cannot shadow a
   * system binary with its own.
   */
  command: string
  /** Up to 64 entries, each ≤1024 characters. Passed as argv with
   *  `shell: false` — never concatenated into a shell string. */
  args: string[]
  /**
   * Wall-clock budget. The host validates 1000–120000, then clamps the accepted
   * value to 5000–120000; omitted or invalid means 30000. On expiry the whole
   * process TREE is killed and the call resolves with `timedOut: true`.
   */
  timeoutMs?: number
}

/**
 * Lifecycle of one background job started by {@link WorkspaceApi.exec}.
 *
 * Four are terminal: `'exited'`, `'cancelled'`, `'idle-timeout'` and
 * `'failed'`. Treat everything else as still in flight.
 *
 * `'idle-timeout'` is the one worth designing for: a job dies from SILENCE,
 * never from age. The host runs an idle watchdog, not a wall clock, so a job
 * that keeps writing output can run for hours while a quiet one is reaped.
 * EVERY watchdog reason collapses onto this one state, so it also covers a job
 * that never produced a first byte — not only one that went quiet part-way.
 *
 * `'failed'` means the job never got to run: the host reaped the claim before
 * a child existed, most commonly because the user DECLINED the confirm dialog.
 * You can observe it without having made the call that raised the dialog —
 * because the job methods are not single-flight, a second `exec` for the same
 * command resolves `{ started: false }` with the first call's `jobId`, so a
 * decline on that dialog surfaces here.
 */
export type WorkspaceExecJobState =
  | 'starting'
  | 'running'
  | 'stopping'
  | 'exited'
  | 'cancelled'
  | 'idle-timeout'
  | 'failed'

/**
 * The one argument to {@link WorkspaceApi.exec}.
 *
 * Deliberately {@link WorkspaceRunRequest} MINUS `timeoutMs`. A job's lifetime
 * is governed by the idle watchdog and the host's start request has no field to
 * put a wall clock in, so a `timeoutMs` sent here is silently STRIPPED by the
 * host's zod rather than rejected. Omitting it from this type is the only place
 * an author finds that out before shipping.
 */
export interface WorkspaceExecStartRequest {
  scope: WorkspaceScope
  /** A bare command NAME — same provenance and PATH rules as
   *  {@link WorkspaceRunRequest.command}. */
  command: string
  /** Up to 64 entries, each ≤1024 characters. Exactly what the user reads in
   *  the confirm dialog and exactly what is spawned. */
  args: string[]
}

/**
 * The result of {@link WorkspaceApi.exec}.
 *
 * `started: false` is NOT an error — it means this plugin already has a live
 * job for the same command and `jobId` identifies that existing one. The host
 * raises no second dialog and does no disk work. Poll the returned id.
 */
export interface WorkspaceExecStartResult {
  started: boolean
  jobId: string
}

/**
 * A job's current state, as returned by {@link WorkspaceApi.execStatus} and
 * {@link WorkspaceApi.execCancel}.
 *
 * - `exitCode` is `null` until the child is observed to exit.
 * - `cancelling` is true once a cancel is requested but before the child has
 *   actually exited — a cancel is a request, not an instant transition.
 * - `consoleTruncated` means the host's disk cap dropped console bytes from the
 *   MIDDLE (head+tail retention), so the stream you read is not contiguous.
 */
export interface WorkspaceExecJobStatus {
  jobId: string
  state: WorkspaceExecJobState
  exitCode: number | null
  startedAt: number
  endedAt: number | null
  cancelling: boolean
  consoleBytes: number
  consoleTruncated: boolean
  resultsBytes: number
}

/** Cursors for one {@link WorkspaceApi.execResults} poll. Omit both to read
 *  from the start of each stream. */
export interface WorkspaceExecPollRequest {
  /** Byte offset into the JSONL results stream, from the previous response's
   *  `resultsCursor`. */
  resultsCursor?: number
  /** Byte offset into the console stream, from the previous response's
   *  `consoleCursor`. */
  consoleCursor?: number
  /** A courtesy ceiling, not the enforcement: the host re-clamps per stream
   *  regardless (512 KiB results, 256 KiB console), so a larger value here does
   *  not buy a larger read. */
  maxBytes?: number
}

/**
 * One cursor read of a running job's two streams.
 *
 * This is a CURSOR READ, not a whole-artifact fetch — there is no
 * `execArtifact`. Carry `resultsCursor` and `consoleCursor` forward into the
 * next poll; a job is finished when `state` leaves `'starting'`/`'running'`.
 *
 * - `records` holds WHOLE JSONL lines only, never a partial one, so it is
 *   always safe to `JSON.parse` each entry.
 * - `consoleSkippedBytes` is the bytes THIS read skipped because your cursor
 *   pointed into a discarded middle — distinct from `consoleTruncated`, which
 *   says truncation happened at all.
 */
export interface WorkspaceExecPollResponse {
  jobId: string
  state: WorkspaceExecJobState
  exitCode: number | null
  records: string[]
  resultsCursor: number
  console: string
  consoleCursor: number
  consoleTruncated: boolean
  consoleSkippedBytes: number
}

/** A session as `ctx.core` reports it: five metadata fields, no transcript. */
export interface CoreSession {
  id: string
  projectId: string
  name: string
  /** The session's status as Omniscio reports it. Typed as a plain string; do not rely on a fixed set of values. */
  status: string
  /** ISO 8601 timestamp of the session's last activity. */
  lastActiveAt: string
}

/** A project as `ctx.core` reports it. */
export interface CoreProject {
  id: string
  name: string
  /** Absolute path of the project's folder on the user's machine. */
  folderPath: string
}

/** One message of a session transcript, as text. */
export interface CoreMessage {
  id: string
  /** `'user'` for what the person typed; `'assistant'` for everything the agent sent back. */
  role: 'user' | 'assistant'
  /** The message text. */
  content: string
  /** ISO 8601 timestamp. */
  timestamp: string
}

/**
 * `ctx.core` — a read-only view of the user's sessions, projects and message
 * text. Backend only. Requires the `coreRead` permission, which is ELEVATED
 * (the consent screen's higher-risk tier). Omniscio describes it to the user as
 * "Read your sessions, projects, and the text of their messages (never their
 * secrets)".
 *
 * This is a BLANKET read across everything the user has, not a per-session
 * grant. Prefer the narrower `sessions.readHistory` grant when you need only
 * one session's history. Deleted sessions and sessions the app keeps hidden
 * (silent recipe runs) are never returned. Omniscio records each read in an
 * audit table.
 */
export interface PluginCore {
  sessions: {
    /** All visible sessions, or only one project's when `projectId` is given. */
    list(filter?: { projectId?: string }): Promise<CoreSession[]>
    /** `null` for an unknown, deleted or hidden session. */
    get(sessionId: string): Promise<CoreSession | null>
  }
  projects: {
    list(): Promise<CoreProject[]>
    /** `null` for an unknown or deleted project. */
    get(projectId: string): Promise<CoreProject | null>
  }
  messages: {
    /**
     * A session's messages as text, at most 200 (the first N in transcript order
     * when `window` is given). `window` can
     * lower that cap but never raise it; a value that is not a positive number
     * below 200 means 200. Returns `[]` for an unknown, deleted or hidden session.
     */
    list(sessionId: string, window?: number): Promise<CoreMessage[]>
  }
}

/**
 * Read, write, and run commands against the user's real project checkouts and
 * worktrees, scoped per project by a runtime grant the user makes (and can
 * revoke) independently of the install-time permission; a worktree inherits its
 * project's grant.
 *
 * **Backend only.** There is no `Omniscio.workspace`: the host routes the whole
 * namespace to plugin worker backends and its webview case throws
 * `workspace is not available through the plugin webview bridge yet`.
 *
 * Gated by three permissions, split per method GROUP below. They are NOT
 * hierarchical and none implies another — the host rejects a manifest that asks
 * for `workspace.write` or `workspace.exec` without also listing
 * `workspace.read` explicitly, rather than inferring it, so that the consent
 * card the user reads matches the permission array a plugin actually holds.
 *
 * Note the discovery methods need `workspace.read` specifically. An earlier
 * version of this comment claimed they needed only "any `workspace.*`"; the
 * host gates all four on `workspace.read` like every other read.
 *
 * Three contracts matter and none is visible in the signatures:
 *
 * - **Every negative answer looks identical.** The host collapses almost all
 *   refusals into one string, `That file is not available to this plugin.`, so
 *   a revoked grant, a path outside the scope and a genuinely missing file are
 *   deliberately indistinguishable. Do not branch on the message.
 * - **Some methods are single-flight per (plugin, method, project).** `glob`,
 *   `listWorktrees`, `readFiles`, `writeFiles` and `run` reject a second
 *   concurrent call with `workspace.<m> is already running for this plugin.`,
 *   so `Promise.all` over two globs of the same project fails. Sequence them.
 *   The four exec-JOB methods are exempt — a job you cannot poll while it runs
 *   would be useless.
 * - **A batch is not atomic.** `writeFiles` reports success per entry and one
 *   failure does not roll back or stop the rest.
 *
 * Derived from the host's own `WORKSPACE_SCHEMAS` (bridge-method-schemas.ts),
 * `plugin-permission-map.ts`, `workspace-methods.ts` and
 * `exec/exec-job-registry.ts` at `origin/master@e4f85b5edc`. That code is the
 * source of truth; an earlier revision of this interface was transcribed from
 * an unimplemented spec and invented six methods the host has never had.
 *
 * Two of those six — the binding pair — remain fiction and must stay out:
 * the host DELETED the stored-binding model in favour of the per-call native
 * confirm, so there is no `listBindings`, no `requestBinding`, no binding id,
 * template or vars. The other four (`exec`, `execStatus`, `execResults`,
 * `execCancel`) were fiction when transcribed from the spec and are real now
 * for an unrelated reason — the host shipped a job runner afterwards. Same
 * names, different provenance; these are read off the host's schemas.
 */
export interface WorkspaceApi {
  // ── discovery — workspace.read ──
  /** Projects this plugin currently holds a runtime grant for — NOT every
   *  project the user has. */
  listProjects(): Promise<WorkspaceProjectRef[]>
  /** Blocking and live — reflects the filesystem and running sessions at call
   *  time, not a cached snapshot. */
  listWorktrees(projectId: string): Promise<WorktreeInfo[]>
  /**
   * Opens the host's project-grant picker.
   *
   * Resolves with ONLY the project the user just granted (a one-element array),
   * or `[]` if they cancelled — it is not a read of the full grant set, so do
   * not treat the result as "everything I can now reach". Call
   * {@link listProjects} for that.
   *
   * `suggestedFolder` is one plain folder name (letters, digits, spaces, `.`,
   * `_`, `-`; at most 64). The host places it at `~/Omniscio/<name>` and adds a
   * single "Use Omniscio/<name>" button to the picker; the user's click creates
   * the folder (when `createIfMissing`), adds it as a project and grants it.
   * The button is left out, and the plain picker shown, when that location
   * would sit inside a folder Dropbox, OneDrive, iCloud Drive or Google Drive
   * syncs. A name that is not a plain folder name is refused.
   */
  requestAccess(options?: { suggestedFolder?: string; createIfMissing?: boolean }): Promise<WorkspaceProjectRef[]>
  /** The only door an absolute path enters by. `null` when the path falls
   *  outside every project and worktree this plugin can currently reach — and
   *  also `null`, rather than a throw, when the plugin lacks `workspace.read`. */
  resolve(absolutePath: string): Promise<WorkspaceHandle | null>

  // ── workspace.read ──
  /**
   * `patterns` must hold at least ONE pattern (and at most 32, each ≤256
   * chars); an empty array is rejected host-side. `exclude` is capped at 32
   * entries and ADDS to the host's defaults rather than replacing them.
   *
   * Results are silently truncated at the host's walker cap — a short list is
   * not reliably a complete one, and nothing in the return signals it.
   */
  glob(
    s: WorkspaceScope,
    patterns: string[],
    o?: WorkspaceGlobOpts
  ): Promise<WorkspaceEntry[]>
  /** `size` is `0` for a directory. */
  stat(h: WorkspaceHandle): Promise<WorkspaceEntry | null>
  /** Never throws — a refused or missing path is simply `false`. */
  exists(h: WorkspaceHandle): Promise<boolean>
  /**
   * Which Claude instruction files (`CLAUDE.md`, `CLAUDE.local.md`,
   * `AGENTS.md`, `.claude`, `.claude/CLAUDE.md`) exist in the scope root and in every folder above
   * it, up to the filesystem root. Names and locations only, never contents.
   * `folders[0]` is the scope root; each next entry is its parent. `home` is
   * the user's home folder, checked whether or not it is on that chain, because
   * Claude loads `~/.claude/CLAUDE.md` from any folder. Needs
   * `workspace.read` and a grant for the project; refused like any other read.
   * Rejects a root more than 128 folders deep.
   */
  findInstructionFiles(
    s: WorkspaceScope
  ): Promise<{ folders: InstructionFolder[]; home: InstructionFolder }>
  /** UTF-8 text only; the host also accepts `'utf8'` for this option but
   *  `'utf-8'` is the spelling to prefer. Rejects above a 64 MiB single-file cap. */
  readFile(h: WorkspaceHandle, o?: { encoding?: 'utf-8' }): Promise<string>
  /**
   * Batch read. There is NO transparent chunking: at most 256 handles per call
   * (rejected outright above that), 32 MiB total, and 8 MiB per file — a file
   * over its cap yields an `{ error }` entry rather than failing the batch.
   * Split larger batches yourself.
   */
  readFiles(
    hs: WorkspaceHandle[]
  ): Promise<Array<{ handle: WorkspaceHandle } & ({ content: string } | { error: string })>>

  // ── workspace.write ──
  /**
   * Overwrite (or create) one file, up to 8 MiB. Atomic: the host writes a temp
   * file in the same directory and renames.
   *
   * `expectedMtimeMs` is a REQUIRED compare-and-swap token, not an option —
   * pass the `mtimeMs` you last read from {@link stat} or {@link glob}, or
   * `null` to assert the file MUST NOT already exist. It is deliberately not
   * optional and `null` is not a bypass: the two together close torn-write and
   * lost-update, and the token is free because the enumeration call already
   * returned it.
   *
   * On a mismatch the host refuses with `That file changed since you last read
   * it. Read it again, then retry.` — one of the few refusals that is NOT
   * collapsed into the generic string, because retrying is actionable.
   *
   * The token is a float, not an integer: `mtimeMs` carries sub-millisecond
   * precision on some filesystems and rounding it will spuriously fail the CAS.
   *
   * `encoding` defaults to UTF-8 text. Pass `'base64'` and `content` is the base64 of
   * the raw bytes, which the host decodes and writes exactly (binary files). The 8 MiB
   * cap applies to the DECODED bytes, and malformed base64 (anything but `A-Z a-z 0-9
   * + /` padded with `=` to a multiple of 4 characters) is refused with nothing
   * written. {@link readFile} is still text only.
   */
  writeFile(
    h: WorkspaceHandle,
    content: string,
    expectedMtimeMs: number | null,
    o?: { encoding?: 'utf-8' | 'utf8' | 'base64' }
  ): Promise<void>
  /** Up to 64 entries, 16 MiB total. Per-entry outcomes; NOT atomic across the
   *  batch. Every entry carries its own CAS token on the same terms as
   *  {@link writeFile} — there is no batch-wide opt-out. `o.encoding` applies to
   *  EVERY entry's `content`; a malformed or over-cap base64 entry refuses the
   *  whole call before anything is written. */
  writeFiles(
    batch: Array<{ handle: WorkspaceHandle; content: string; expectedMtimeMs: number | null }>,
    o?: { encoding?: 'utf-8' | 'utf8' | 'base64' }
  ): Promise<WorkspaceWriteFilesResult[]>
  /** Creates ONE directory. Not recursive — the parent must already exist. */
  mkdir(h: WorkspaceHandle): Promise<void>
  /**
   * Delete one file. Gated on `workspace.write`; there is no separate delete
   * permission.
   *
   * `expectedMtimeMs` is required here too, but NOT nullable — unlike
   * {@link writeFile}, "must not exist" is meaningless for a delete, so the
   * host's schema omits `.nullable()` on this method alone.
   *
   * For a file the plugin did not itself create, the host raises a native
   * confirm the plugin cannot bypass; files it created delete silently.
   *
   * `encoding` is accepted and ignored — a delete has no bytes. It is here
   * because the capability reserves the option on BOTH write signatures, and
   * trimming it as dead weight would quietly break that.
   */
  deleteFile(
    h: WorkspaceHandle,
    expectedMtimeMs: number,
    o?: { encoding?: 'utf-8' }
  ): Promise<void>

  // ── workspace.exec ──
  /**
   * Run ONE bounded command in a granted project and wait for it to finish.
   *
   * Blocking and single-shot: it resolves with the whole result, so there is no
   * job id, no polling, no streamed output and no cancel. It also does not
   * reject on a failed command — a non-zero exit, a spawn failure and a timeout
   * all RESOLVE with a {@link WorkspaceExecResult}.
   *
   * **Almost every call raises a confirm dialog.** The host runs silently only
   * for an exact allow-list match — today `git status --porcelain` and
   * `git status --short` — and prompts the user with the command, args and cwd
   * for anything else. If no confirm can be shown the call is REFUSED, so this
   * can never run unattended.
   *
   * The plugin supplies `command` and `args` directly. There is no manifest
   * command-slot indirection: injection is closed instead by `shell: false`, a
   * filtered PATH, and that confirm.
   */
  run(request: WorkspaceRunRequest): Promise<WorkspaceExecResult>
  /**
   * Start a LONG-RUNNING job and return immediately with an id to poll.
   *
   * `run` and `exec` are not interchangeable and their names do not say so:
   * `run` is one-shot and bounded (30s default, 120s ceiling); `exec` starts a
   * job that can run for hours, reaped by an idle watchdog rather than a clock.
   *
   * Three differences from `run` that will catch you out:
   *
   * - **It ALWAYS confirms.** The silent `git status` allow-list never applies
   *   to a job, by design — the unattended path is the bounded one only.
   * - **The PATH points the opposite way.** `run` strips project-local bins;
   *   `exec` PREPENDS the `node_modules/.bin` chain, because running a repo's
   *   own test runner is the point.
   * - **It is exempt from single-flight**, so unlike `run` you may hold a job
   *   open and keep polling while other workspace calls proceed.
   */
  exec(request: WorkspaceExecStartRequest): Promise<WorkspaceExecStartResult>
  /** Current state of one job. Rejects with `That run is not available.` for an
   *  unknown id — including another plugin's, which is indistinguishable on
   *  purpose. */
  execStatus(jobId: string): Promise<WorkspaceExecJobStatus>
  /** Read the next slice of a job's results and console streams. Poll this;
   *  there is no push channel and no whole-artifact read. */
  execResults(
    jobId: string,
    request?: WorkspaceExecPollRequest
  ): Promise<WorkspaceExecPollResponse>
  /** Request cancellation. Returns the status as of the request — expect
   *  `cancelling: true` with the child not yet exited, and keep polling
   *  {@link execStatus} to observe the terminal state. */
  execCancel(jobId: string): Promise<WorkspaceExecJobStatus>
}

export interface PluginProcessOptions {
  env?: Record<string, string>
}

export interface PluginProcessExecOptions extends PluginProcessOptions {
  timeout?: number
  maxBuffer?: number
}

export interface PluginProcessOutput {
  processId: string
  stream: 'stdout' | 'stderr'
  text: string
}

export interface PluginProcessExit {
  processId: string
  exitCode: number
  signal?: string
}

export type PluginProcessEncoding = 'utf8' | 'base64'

export interface PluginWorkerProcessExecOptions extends PluginProcessExecOptions {
  /** How `stdout` and `stderr` come back. `'base64'` returns the program's bytes intact. Default `'utf8'`. */
  encoding?: PluginProcessEncoding
}

export interface PluginWorkerProcessSpawnOptions extends PluginProcessOptions {
  /** How output events carry the program's bytes. Default `'utf8'`. */
  encoding?: PluginProcessEncoding
  /** Open the program's standard input so {@link PluginProcess.write} and {@link PluginProcess.closeStdin} can reach it. Default `false`. */
  stdin?: boolean
}

export interface PluginWorkerProcessOutput extends PluginProcessOutput {
  /** How `text` is encoded. Absent means `'utf8'`. */
  encoding?: PluginProcessEncoding
}

export interface PluginProcessWriteOptions {
  /** How `data` is encoded. Default `'utf8'`. */
  encoding?: PluginProcessEncoding
}

export interface PluginProcess {
  exec(
    command: string,
    args: string[],
    options?: PluginWorkerProcessExecOptions
  ): Promise<{ stdout: string; stderr: string; exitCode: number }>
  spawn(
    command: string,
    args: string[],
    options?: PluginWorkerProcessSpawnOptions
  ): Promise<{ processId: string }>
  kill(processId: string): Promise<void>
  /** Write to the standard input of a program started with `spawn(..., { stdin: true })`. One write carries at most 1 MiB of bytes. */
  write(processId: string, data: string, options?: PluginProcessWriteOptions): Promise<void>
  /** Close the standard input of a program started with `spawn(..., { stdin: true })`. */
  closeStdin(processId: string): Promise<void>
  onOutput(handler: (event: PluginWorkerProcessOutput) => void): () => void
  onExit(handler: (event: PluginProcessExit) => void): () => void
}

/**
 * One person in the active workspace, as a plugin may see them. Deliberately only these five fields:
 * no email address, invite state or anything else about the person is ever included.
 */
export interface PluginMember {
  /** The person's stable id. */
  id: string
  displayName: string
  /** `null` when the person has no profile picture. */
  avatarUrl: string | null
  role: PluginMemberRole
  /** The person's IANA time zone when they have set one in their profile, otherwise `null`. */
  timeZone: string | null
}

/**
 * `ctx.members` - who is in the workspace the person is working in right now. Requires the
 * `members.read` permission. Available on the backend and, as `Omniscio.members`, on the webview.
 *
 * Optional on `PluginContext` so a context double written before the SDK typed it still compiles.
 */
export interface PluginMembers {
  /**
   * The people in the active workspace. The list follows the workspace the person has switched to.
   * Rejects when the host does not yet know which workspace is active.
   */
  list(): Promise<PluginMember[]>
}

export type PluginWriteCode =
  | 'FEATURE_OFF'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID'
  | 'CONFLICT'
  | 'bad-parent'
  | 'RATE_LIMITED'
  | 'DECLINED'
  | 'BUSY'
  | 'FAILED'

export type PluginWriteResult<T> = { ok: true; value: T } | { ok: false; code: PluginWriteCode }

export interface PluginGrantedBoard {
  id: string
  name: string
}

export interface PluginBoardGroup {
  id: string
  name: string
}

export interface PluginBoardColumn {
  id: string
  title: string
  type: string
}

export interface PluginBoardDoneRule {
  columnId: string | null
  labels: string[]
  groupId: string | null
}

export interface PluginBoardView {
  id: string
  name: string
  groups: PluginBoardGroup[]
  columns: PluginBoardColumn[]
  done: PluginBoardDoneRule | null
}

export interface PluginBoardItem {
  id: string
  name: string
  groupId: string
  values: Record<string, unknown>
}

export interface PluginBoardItemsPage {
  items: PluginBoardItem[]
  nextCursor: string | null
}

export interface PluginBoardItemsQuery {
  groupId?: string
  limit?: number
  cursor?: string
}

export interface PluginBoardItemInput {
  name: string
  groupId?: string
  values?: Record<string, unknown>
}

export interface PluginBoardItemPatch {
  name?: string
  groupId?: string
}

export interface PluginBoardCreatedItem {
  id: string
  unsavedColumnIds?: string[]
}

export interface PluginBoards {
  list(): Promise<PluginGrantedBoard[]>
  getBoard(boardId: string): Promise<PluginBoardView>
  listItems(boardId: string, query?: PluginBoardItemsQuery): Promise<PluginBoardItemsPage>
  createItem(boardId: string, input: PluginBoardItemInput): Promise<PluginWriteResult<PluginBoardCreatedItem>>
  updateItem(itemId: string, patch: PluginBoardItemPatch): Promise<PluginWriteResult<{ id: string }>>
  setValue(itemId: string, columnId: string, value: unknown): Promise<PluginWriteResult<{ id: string }>>
  comment(itemId: string, text: string): Promise<PluginWriteResult<{ id: string }>>
}

export interface PluginTaskListView {
  id: string
  name: string
}

export interface PluginTaskView {
  id: string
  listId: string | null
  text: string
  done: boolean
  dueAt: string | null
  dueIsDateOnly: boolean
  archived: boolean
  parentId: string | null
  /** Absent on an older Omniscio. */
  snoozed?: boolean
  /** How many times the person has snoozed this task, counted up to 25. Absent on an older Omniscio. */
  snoozeCount?: number
  createdAt: string
  updatedAt: string
}

export interface PluginTimeTrackerClient {
  id: string
  name: string
  email: string | null
  address: string | null
  createdAt: string
  updatedAt: string
}

export interface PluginTimeTrackerProject {
  id: string
  name: string
  clientId: string | null
  billable: boolean
  hourlyRateMicroUsd: number
  archived: boolean
}

export interface PluginTimeTrackerRate {
  projectId: string
  taskId?: string
  hourlyRateMicroUsd: number
  currency: 'USD'
}

export interface PluginTimeTrackerInvoiceLineInput {
  description: string
  quantity: number
  unitPriceMinor: number
  discountMinor?: number
  amountMinor: number
  taxLabel?: string | null
  taxRateBps?: number
  taxInclusive?: boolean
}

export interface PluginTimeTrackerInvoiceInput {
  sourceEnvelopeId: string
  sourceVersion: number
  clientId: string
  currency: string
  taxMinor?: number
  lines: PluginTimeTrackerInvoiceLineInput[]
  notes?: string | null
}

export interface PluginTimeTrackerInvoiceResult {
  invoiceId: string
  invoiceNumber: string
  status: 'draft' | 'sent' | 'paid'
  currency: string | null
  subtotalMinor: number | null
  taxMinor: number | null
  totalMinor: number | null
  created: boolean
}

export interface PluginTimeTrackerFindClientInput {
  id?: string
  name?: string
  email?: string
  address?: string | null
}

export interface PluginTimeTracker {
  listClients(): Promise<{ clients: PluginTimeTrackerClient[] }>
  listProjects(clientId: string): Promise<{ projects: PluginTimeTrackerProject[] }>
  listRates(clientId: string): Promise<{ rates: PluginTimeTrackerRate[] }>
  findOrCreateClient(
    input: PluginTimeTrackerFindClientInput
  ): Promise<{ client: PluginTimeTrackerClient; created: boolean }>
  createInvoiceFromLines(
    input: PluginTimeTrackerInvoiceInput
  ): Promise<PluginTimeTrackerInvoiceResult>
}

export interface PluginTasksQuery {
  listId?: string
  done?: boolean
  archived?: boolean
  dueBefore?: string
  limit?: number
  cursor?: string
}

export interface PluginTasksPage {
  tasks: PluginTaskView[]
  nextCursor: string | null
}

export interface PluginTaskInput {
  listId: string | null
  text: string
  dueAt?: string
  dueIsDateOnly?: boolean
  parentId?: string
}

export interface PluginTaskPatch {
  text?: string
  dueAt?: string | null
  listId?: string | null
}

export interface PluginTaskReorder {
  afterId?: string
  beforeId?: string
}

export interface PluginTaskAccessOutcome {
  cancelled: boolean
  lists: { id: string; name: string }[]
  allLists: boolean
}

export interface PluginTasks {
  listLists(): Promise<PluginTaskListView[]>
  list(query?: PluginTasksQuery): Promise<PluginTasksPage>
  get(id: string): Promise<PluginTaskView>
  create(input: PluginTaskInput): Promise<PluginWriteResult<{ id: string }>>
  update(id: string, patch: PluginTaskPatch): Promise<PluginWriteResult<{ id: string }>>
  complete(id: string, done: boolean): Promise<PluginWriteResult<{ id: string }>>
  reorder(id: string, place: PluginTaskReorder): Promise<PluginWriteResult<{ id: string }>>
  archive(id: string): Promise<PluginWriteResult<{ id: string }>>
  restore(id: string): Promise<PluginWriteResult<{ id: string }>>
  delete(id: string): Promise<PluginWriteResult<{ id: string }>>
}

export interface PluginControlledSession {
  id: string
  name: string
  projectId: string
  projectName: string | null
  status: string
  lastActiveAt: string
}

export interface PluginSessionControlAccessOutcome {
  cancelled: boolean
  sessions: { id: string; name: string }[]
  projects: { id: string; name: string }[]
}

export interface PluginSessionControl {
  list(): Promise<PluginControlledSession[]>
  message(sessionId: string, text: string): Promise<PluginWriteResult<{ id: string }>>
  pause(sessionId: string): Promise<PluginWriteResult<{ id: string }>>
  unpause(sessionId: string): Promise<PluginWriteResult<{ id: string }>>
  snooze(sessionId: string, untilIso: string): Promise<PluginWriteResult<{ id: string }>>
  archive(sessionId: string): Promise<PluginWriteResult<{ id: string }>>
  unarchive(sessionId: string): Promise<PluginWriteResult<{ id: string }>>
}

export interface PluginVaultSearchHit {
  noteId: string
  title: string
  path: string
  snippet: string
}

export interface PluginVaultNoteSummary {
  id: string
  title: string
  path: string
  updatedAt: string
}

export interface PluginVaultNotesQuery {
  folder?: string
  limit?: number
  cursor?: string
}

export interface PluginVaultNotesPage {
  notes: PluginVaultNoteSummary[]
  nextCursor: string | null
}

export interface PluginVaultNote {
  id: string
  title: string
  path: string
  body: string | null
  bodyTooLarge: boolean
  createdAt: string
  updatedAt: string
}

export interface PluginVaultNoteInput {
  folder: string
  name: string
  body: string
}

export interface PluginVaultNotePatch {
  body: string
  expectedUpdatedAt: string
}

export interface PluginVaultAccessOutcome {
  cancelled: boolean
  allNotes: boolean
  folders: string[]
}

export interface PluginVaultNotes {
  list(options?: PluginVaultNotesQuery): Promise<PluginVaultNotesPage>
  get(id: string): Promise<PluginVaultNote>
  create(input: PluginVaultNoteInput): Promise<PluginWriteResult<{ id: string; path: string; updatedAt: string }>>
  update(id: string, patch: PluginVaultNotePatch): Promise<PluginWriteResult<{ id: string; updatedAt: string }>>
  rename(id: string, name: string): Promise<PluginWriteResult<{ id: string; path: string; updatedAt: string }>>
  move(id: string, folder: string): Promise<PluginWriteResult<{ id: string; path: string; updatedAt: string }>>
  delete(id: string): Promise<PluginWriteResult<{ id: string }>>
}

export interface PluginVault {
  search(query: string, options?: { limit?: number }): Promise<{ hits: PluginVaultSearchHit[] }>
  notes: PluginVaultNotes
}

export interface PluginPersonSchedule {
  memberId: string
  name: string
  weekdays: number[]
  hoursPerDay: number
}

export interface PluginTimeOffQuery {
  from: string
  to: string
}

export type PluginTimeOffReason = 'vacation' | 'leave' | 'sick' | 'other'

export interface PluginPersonTimeOff {
  memberId: string
  name: string
  startDate: string
  endDate: string
  shareAway: 100 | 50
  reason: PluginTimeOffReason | null
}

export interface PluginPeopleSchedules {
  list(): Promise<PluginPersonSchedule[]>
}

export interface PluginPeopleTimeOff {
  list(query: PluginTimeOffQuery): Promise<PluginPersonTimeOff[]>
}

export interface PluginPeople {
  schedules: PluginPeopleSchedules
  timeOff: PluginPeopleTimeOff
}

export type PluginCalendarProvider = 'google' | 'outlook'

export interface PluginCalendarView {
  id: string
  name: string
  provider: PluginCalendarProvider
  primary: boolean
  canWrite: boolean
  readOnlyReason: string | null
}

export interface PluginCalendarPerson {
  name: string | null
  email: string
}

export interface PluginCalendarAttendee extends PluginCalendarPerson {
  response: 'accepted' | 'declined' | 'tentative' | 'needsAction'
}

export interface PluginCalendarEvent {
  id: string
  calendarId: string
  title: string
  description: string | null
  location: string | null
  start: string
  end: string
  allDay: boolean
  status: string
  organizer: PluginCalendarPerson | null
  attendees: PluginCalendarAttendee[]
  meetingLink: string | null
  recurringEventId: string | null
  link: string | null
}

export interface PluginCalendarEventsQuery {
  calendarId: string
  from: string
  to: string
}

export interface PluginCalendarEventsPage {
  events: PluginCalendarEvent[]
  truncated: boolean
}

export interface PluginCalendarFreeBusyQuery {
  calendarIds: string[]
  from: string
  to: string
}

export interface PluginCalendarFreeBusy {
  calendars: { calendarId: string; busy: { start: string; end: string }[] }[]
}

export interface PluginCalendarEventInput {
  title: string
  description?: string
  location?: string
  start: string
  end: string
  allDay?: boolean
  attendees?: { email: string; name?: string }[]
  requestId?: string
}

export type PluginCalendarEventPatch = Partial<Omit<PluginCalendarEventInput, 'requestId'>>

export interface PluginCalendarWriteOptions {
  notifyGuests?: boolean
}

export interface PluginCalendarAccessOutcome {
  cancelled: boolean
  allCalendars: boolean
  calendars: { id: string; name: string; provider: PluginCalendarProvider }[]
}

export interface PluginCalendarList {
  list(): Promise<PluginCalendarView[]>
}

export interface PluginCalendarEvents {
  list(query: PluginCalendarEventsQuery): Promise<PluginCalendarEventsPage>
  create(
    calendarId: string,
    event: PluginCalendarEventInput,
    options?: PluginCalendarWriteOptions
  ): Promise<PluginWriteResult<PluginCalendarEvent>>
  update(
    calendarId: string,
    eventId: string,
    patch: PluginCalendarEventPatch,
    options?: PluginCalendarWriteOptions
  ): Promise<PluginWriteResult<PluginCalendarEvent>>
  delete(calendarId: string, eventId: string): Promise<PluginWriteResult<{ id: string }>>
}

export interface PluginCalendar {
  calendars: PluginCalendarList
  events: PluginCalendarEvents
  freeBusy(query: PluginCalendarFreeBusyQuery): Promise<PluginCalendarFreeBusy>
}

export type PluginTeamChatChannelKind = 'channel' | 'dm'

export type PluginTeamChatPostAs = 'agent' | 'card'

export interface PluginTeamChatChannel {
  id: string
  name: string
  kind: PluginTeamChatChannelKind
}

export interface PluginTeamChatMessage {
  id: string
  authorUid: string
  authorName?: string
  text: string
  createdAt: string
  parentId?: string
  isAgent: boolean
  pluginLabel?: string
}

export interface PluginTeamChatMessagesQuery {
  before?: string
  limit?: number
}

export interface PluginTeamChatMessagesPage {
  messages: PluginTeamChatMessage[]
  nextBefore: string | null
}

export interface PluginTeamChatThreadPage {
  replies: PluginTeamChatMessage[]
  capped: boolean
}

export interface PluginTeamChatUnread {
  unreadCount: number
  lastReadAt: string | null
}

export interface PluginTeamChatSearchOptions {
  limit?: number
}

export interface PluginTeamChatSearchHit {
  messageId: string
  channelId: string
  authorUid: string
  text: string
  createdAt: string
}

export interface PluginTeamChatAccessOutcome {
  cancelled: boolean
  allChannels: boolean
  channels: PluginTeamChatChannel[]
  postAs: PluginTeamChatPostAs
}

export interface PluginTeamChatChannels {
  list(): Promise<PluginTeamChatChannel[]>
}

export interface PluginTeamChatPostOptions {
  threadId?: string
}

export interface PluginTeamChatWritten {
  id: string
}

export interface PluginTeamChatMessages {
  list(channelId: string, query?: PluginTeamChatMessagesQuery): Promise<PluginTeamChatMessagesPage>
  post(
    channelId: string,
    text: string,
    options?: PluginTeamChatPostOptions
  ): Promise<PluginWriteResult<PluginTeamChatWritten>>
  react(channelId: string, messageId: string, emoji: string): Promise<PluginWriteResult<PluginTeamChatWritten>>
  unreact(channelId: string, messageId: string, emoji: string): Promise<PluginWriteResult<PluginTeamChatWritten>>
}

export interface PluginTeamChatDirectMessages {
  send(memberUid: string, text: string): Promise<PluginWriteResult<PluginTeamChatWritten>>
}

export interface PluginTeamChatThreads {
  list(channelId: string, messageId: string): Promise<PluginTeamChatThreadPage>
}

export interface PluginTeamChat {
  channels: PluginTeamChatChannels
  messages: PluginTeamChatMessages
  threads: PluginTeamChatThreads
  dm: PluginTeamChatDirectMessages
  unread(channelId: string): Promise<PluginTeamChatUnread>
  search(query: string, options?: PluginTeamChatSearchOptions): Promise<PluginTeamChatSearchHit[]>
}

/** What `ctx.channel.connect` needs to open one outbound WebSocket. */
export interface PluginChannelConnectOptions {
  /** Only `'ws'` (an outbound WebSocket) is supported. `'webhook'` is refused by the host. */
  kind?: 'ws'
  /** A `wss://` address. Plain `ws://` and any local or private-network address is refused. */
  url: string
  /** Optional WebSocket sub-protocol name or names. */
  protocols?: string | string[]
  /** Extra request headers for the handshake. The host refuses connection-control headers. */
  headers?: Record<string, string>
}

/** One thing that happened on a channel, passed to the `onMessage` callback of `ctx.channel.connect`. */
export type PluginChannelEvent =
  | { type: 'open' }
  | { type: 'message'; data: string }
  | { type: 'close'; code: number; reason: string }
  | { type: 'error'; message: string }

/** What `PluginChannelHandle.send` resolves to. A refusal is a value, not a rejection. */
export type PluginChannelSendResult = { ok: true } | { ok: false; error: string }

/** The handle `ctx.channel.connect` returns. It is not a raw socket; Omniscio owns the connection. */
export interface PluginChannelHandle {
  /**
   * Send one text message. Resolves `{ ok: false, error }` instead of throwing when the channel is not
   * open yet, is closed, or the message is too large. Wait for the `open` event before sending.
   */
  send(data: string): Promise<PluginChannelSendResult>
  /** Close the channel for good. Safe to call more than once. */
  close(): Promise<void>
}

/**
 * `ctx.channel` - keep a long-lived outbound WebSocket to a service you choose. Requires the
 * `channel` permission (elevated consent). Backend only.
 *
 * Omniscio owns the socket: it reconnects after a drop, keeps the connection alive and bounds how many
 * channels and how much traffic a plugin may use. A channel is closed when the plugin is disabled.
 */
export interface PluginChannel {
  /**
   * Open a channel and resolve as soon as it is created, not when the socket is open: watch for the
   * `open` event. Rejects with a plain-language message when the host refuses the request (a bad
   * address, too many channels, or the connect rate limit).
   */
  connect(
    options: PluginChannelConnectOptions,
    onMessage: (event: PluginChannelEvent) => void
  ): Promise<PluginChannelHandle>
}

/** What `ctx.launch.open` should open or run. */
export interface PluginLaunchRequest {
  /**
   * `'url'` opens an http(s) link in the default browser. `'path'` opens a document or folder with the
   * system's default program (network paths and programs are refused; an unfamiliar file type asks the person to confirm). `'exe'` and `'cmd'` run a
   * program or command and always ask the person to confirm first.
   */
  kind: PluginLaunchKind
  value: string
}

/** What `ctx.launch.open` resolves to. A refusal or a cancelled confirmation is `ok: false`, never a throw. */
export interface PluginLaunchResult {
  ok: boolean
  /** A plain-language reason, present when `ok` is `false`. */
  error?: string
}

/**
 * `ctx.launch` - open a link or document, or run a program the person confirms. Requires the `launch`
 * permission (elevated consent). Backend only.
 */
export interface PluginLaunch {
  open(request: PluginLaunchRequest): Promise<PluginLaunchResult>
}

/** A system media key `ctx.media.sendKey` can press. */
export type PluginMediaKey = 'playPause' | 'next' | 'previous'

/** What `ctx.media.sendKey` resolves to. A refusal is `ok: false` with a plain-language `error`, never a throw. */
export interface PluginMediaKeyResult {
  ok: boolean
  error?: string
}

/** Whether `ctx.media.like` can toggle the song now: ready to add, liked (clicking removes it), unsure, or no session read. */
export type PluginMediaLikeState = 'ready' | 'liked' | 'unknown' | 'unavailable'

/** The media session `ctx.media.nowPlaying` read, as plain data the panel can draw. */
export interface PluginMediaSession {
  /** The app's friendly name, such as Spotify. */
  app: string
  title: string
  artist: string
  album: string
  playing: boolean
  /** Seconds into the song. */
  position: number
  /** Seconds long, or null when the player reports no end (a live stream). */
  duration: number | null
  canNext: boolean
  canPrevious: boolean
  /** A data URL for the cover art, or null when it was too large or unreadable. */
  art: string | null
}

/** What `ctx.media.nowPlaying` resolves to. `session` is null when nothing is playing. */
export interface PluginMediaNowPlaying {
  /** True on a system that supports the read; false where the remote is not supported yet. */
  supported: boolean
  session: PluginMediaSession | null
  like: PluginMediaLikeState
  /** Milliseconds since the epoch of the read, so the panel can age its progress line. */
  updatedAt: number
  error?: string
}

/** What `ctx.media.like` resolves to. A refusal is `ok: false` with a `reason`, never a throw. */
export interface PluginMediaLikeResult {
  ok: boolean
  liked?: boolean
  already?: boolean
  reason?: PluginMediaLikeState
}

/** A service the copied-link watcher recognizes. */
export type PluginCopiedLinkService =
  | 'youtube'
  | 'youtube-music'
  | 'spotify'
  | 'apple-music'
  | 'amazon-music'
  | 'deezer'
  | 'qobuz'
  | 'pandora'

/**
 * `ctx.media` - read and control the computer's media session: what is playing (app, title,
 * artist, cover art, progress) and play/pause, next and previous, sent straight to that session;
 * `like` adds the matching song to Liked Songs when it is not there and removes it when it is.
 * `sendKey` presses the system
 * media key only when no session could take the command; a command that may already have been
 * delivered (a timeout) is never followed by the blind key. `alwaysAddServices` lists the
 * services set to add every copied link automatically, and `removeAlwaysAdd` turns one of them
 * off. Requires the `mediaKeys` permission.
 * Backend only; Windows only for now (other systems answer `supported: false` and `ok: false`).
 */
export interface PluginMedia {
  sendKey(key: PluginMediaKey): Promise<PluginMediaKeyResult>
  nowPlaying(): Promise<PluginMediaNowPlaying>
  like(): Promise<PluginMediaLikeResult>
  alwaysAddServices?(): Promise<PluginCopiedLinkService[]>
  removeAlwaysAdd?(service: PluginCopiedLinkService): Promise<PluginCopiedLinkService[]>
}

export type PluginHomeServerKind = 'plex' | 'jellyfin' | 'emby' | 'navidrome'

export interface PluginHomeServer {
  id: string
  kind: PluginHomeServerKind
  label: string
  address: string
  host: string
  port: number
  pinnedIp: string
  onThisComputer: boolean
  approvedAt: string
  hasCredential: boolean
}

export type PluginHomeServerError =
  | 'not-found'
  | 'denied'
  | 'busy'
  | 'limit'
  | 'not-a-url'
  | 'not-http'
  | 'refused-address'
  | 'unresolved'
  | 'unavailable'
  | 'bad-request'
  | 'refused-redirect'
  | 'too-many-redirects'
  | 'too-large'
  | 'timeout'

export type PluginHomeServerApproveResult =
  | { ok: true; server: PluginHomeServer }
  | { ok: false; error: PluginHomeServerError; message?: string }

export type PluginHomeServerRemoveResult =
  | { ok: true }
  | { ok: false; error: PluginHomeServerError; message?: string }

export type PluginHomeServerRequestResult =
  | { ok: true; status: number; contentType: string | null; body: string }
  | { ok: false; error: PluginHomeServerError; message?: string }

export interface PluginHomeServerApproveInput {
  kind: PluginHomeServerKind
  label: string
  address: string
  username?: string
  credential?: string
}

export interface PluginHomeServerRequestInput {
  id: string
  path: string
  query?: Record<string, string>
  accept?: string
}

/**
 * `ctx.homeServers` - the home servers a person approved for the Media plugin (Plex, Jellyfin,
 * Emby or Navidrome). Approval asks the person once and pins the exact host:port and the address
 * it resolved to; only that server is reachable, every redirect hop is checked, and the stored
 * credential is attached by the host and never returned. Requires the `network` permission.
 * Backend only; Media plugin only. `request` makes one bounded GET request.
 */
export interface PluginHomeServers {
  approve(input: PluginHomeServerApproveInput): Promise<PluginHomeServerApproveResult>
  list(): Promise<{ servers: PluginHomeServer[] }>
  remove(id: string): Promise<PluginHomeServerRemoveResult>
  request(input: PluginHomeServerRequestInput): Promise<PluginHomeServerRequestResult>
}

export interface PluginMusicFolderSummary {
  id: string
  label: string
  kind: 'standard' | 'picked'
  path: string
  addedAt: number
}

export interface PluginMusicFileRow {
  fileId: string
  folderId: string
  relativePath: string
  name: string
  ext: string
  sizeBytes: number
  modifiedAt: number
  title: string
  artist: string
  album: string | null
  albumArtist: string | null
  track: number | null
  disc: number | null
  year: number | null
  genre: string | null
  isrc: string | null
  explicit: boolean | null
  durationMs: number | null
  bitrate: number | null
  sampleRate: number | null
  placeholder: boolean
  tagsRead: boolean
}

export interface PluginMusicScanSkipped {
  placeholders: number
  symlinks: number
  unreadable: number
}

export interface PluginMusicFolderError {
  ok: false
  error: 'not-found' | 'folder-missing' | 'busy' | 'stale-cursor' | 'unavailable' | 'not-a-folder'
}

export type PluginMusicFolderEnrollState = 'enrolled' | 'hidden' | 'not-found' | 'empty'

export interface PluginMusicFolder {
  enrollStandard(): Promise<
    | {
        ok: true
        state: PluginMusicFolderEnrollState
        folder: PluginMusicFolderSummary | null
        created: boolean
      }
    | PluginMusicFolderError
  >
  pick(): Promise<
    | { ok: true; state: 'picked'; folder: PluginMusicFolderSummary }
    | { ok: true; state: 'cancelled' }
    | PluginMusicFolderError
  >
  list(): Promise<{ ok: true; folders: PluginMusicFolderSummary[] } | PluginMusicFolderError>
  remove(id: string): Promise<{ ok: true; removed: boolean } | PluginMusicFolderError>
  scan(
    id: string,
    cursor?: string | null
  ): Promise<
    | {
        ok: true
        rows: PluginMusicFileRow[]
        cursor: string | null
        done: boolean
        skipped: PluginMusicScanSkipped
      }
    | PluginMusicFolderError
  >
  watch(id: string): Promise<{ ok: true; watching: boolean } | PluginMusicFolderError>
  unwatch(id: string): Promise<{ ok: true; watching: boolean } | PluginMusicFolderError>
  mediaUrl(fileId: string): Promise<{ ok: true; url: string; mime: string } | PluginMusicFolderError>
}

/** Where a YouTube key setup run is. `done` carries the key once; `failed` carries a reason. */
export type PluginYouTubeKeySetupPhase =
  | 'idle'
  | 'opening'
  | 'waiting-for-sign-in'
  | 'creating-project'
  | 'turning-on-youtube'
  | 'making-key'
  | 'done'
  | 'failed'

/** Why a YouTube key setup run stopped without a key. */
export type PluginYouTubeKeySetupFailure =
  | 'cancelled'
  | 'timed-out'
  | 'could-not-load'
  | 'page-changed'
  | 'quota'
  | 'signin-blocked'

/** What `ctx.youtube.keySetupStatus` resolves to. `key` is present once, on the first read after `done`. */
export interface PluginYouTubeKeySetupStatus {
  phase: PluginYouTubeKeySetupPhase
  reason?: PluginYouTubeKeySetupFailure
  key?: string
  projectId?: string
}

/**
 * `ctx.youtube` - opens a sealed Google sign-in window; once the person signs in, the host creates or
 * reuses a Google Cloud project, switches on the YouTube Data API and makes a key restricted to it.
 * Requires the `youtubeKeySetup` permission. Backend only. Start returns at once:
 * read `keySetupStatus` until `done` or `failed`.
 */
export interface PluginYouTube {
  startKeySetup(options?: { projectIdHint?: string | null }): Promise<{ alreadyRunning: boolean }>
  keySetupStatus(): Promise<PluginYouTubeKeySetupStatus>
  cancelKeySetup(): Promise<void>
}

/**
 * `ctx.cardService` - calls the Card Maker service by name. `fn` is `area.name` (for example `core.list`); `args`
 * is any JSON value up to 256 KB and 8 levels deep. Requires the `cardService` permission. Built-in Card Maker only.
 */
export interface PluginCardService {
  call(fn: string, args?: unknown): Promise<unknown>
}

export type PluginAgentToolState = 'ready' | 'installing' | 'needs-node' | 'failed'

export interface PluginAgentToolStatus {
  key: string
  name: string
  state: PluginAgentToolState
  reason?: string
}

export interface PluginAgentTools {
  status(): Promise<PluginAgentToolStatus[]>
  retry(): Promise<void>
}

/** One printer connected to this computer, as `ctx.print.listPrinters` reports it. */
export interface PluginPrinter {
  /** The printer's system name, which every print job names. */
  name: string
  displayName: string
  isDefault: boolean
}

/** Why a print job or printer list was not printed. `rate-limited` means the plugin printed too many jobs. */
export type PluginPrintFailureReason =
  | 'bad-request'
  | 'unknown-printer'
  | 'page-load-failed'
  | 'rejected'
  | 'no-answer'
  | 'shell-failed'
  | 'not-supported'
  | 'printer-list-failed'
  | 'spooler-failed'
  | 'partial-write'
  | 'rate-limited'
  | 'failed'

/** A refusal from `ctx.print`. `message` is plain language and safe to show the person. */
export interface PluginPrintFailure {
  ok: false
  reason: PluginPrintFailureReason
  message: string
}

/** What `ctx.print.listPrinters` resolves to. */
export type PluginPrinterList = { ok: true; printers: PluginPrinter[] } | PluginPrintFailure

/** One label image job for `ctx.print.labelImage`. */
export interface PluginLabelImageJob {
  /** The printer's system name, from `listPrinters`. */
  printer: string
  /** The label image as base64 PNG bytes, without a data-URL prefix. */
  pngBase64: string
  widthIn: number
  heightIn: number
  copies: number
}

/** One raw job for `ctx.print.raw`. */
export interface PluginRawJob {
  /** The printer's system name, from `listPrinters`. */
  printer: string
  /** The raw payload as base64 bytes, without a data-URL prefix. */
  zplBase64: string
}

/** What a print job resolves to. `status: 'spooled'` means the system accepted it for printing. */
export type PluginPrintJobResult =
  | { ok: true; status: 'spooled'; printer: string; copies: number }
  | { ok: true; status: 'spooled'; printer: string; bytes: number }
  | PluginPrintFailure

/**
 * `ctx.print` - print labels on the printers connected to this computer without a print window
 * opening, and list which printers there are. Requires the `print` permission. Backend only, on the
 * worker surface. A refusal is `ok: false` with a plain-language `message`, never a throw.
 */
export interface PluginPrint {
  listPrinters(): Promise<PluginPrinterList>
  labelImage(job: PluginLabelImageJob): Promise<PluginPrintJobResult>
  raw(job: PluginRawJob): Promise<PluginPrintJobResult>
}

/** What `ctx.oauth.authorize` needs to run one OAuth 2.0 sign-in with your own client credentials. */
export interface PluginOAuthRequest {
  /** The service's authorization page address. */
  authUrl: string
  /** The service's token endpoint address. */
  tokenUrl: string
  clientId: string
  clientSecret?: string
  /** A space-separated string or a list of scopes. */
  scopes?: string | string[]
  /** Extra query parameters for the authorization page. The host never lets these replace its own. */
  extraAuthParams?: Record<string, string>
  /** How the token request is encoded when it is sent: `'form'` (the default) or `'json'`. */
  tokenExchangeFormat?: 'form' | 'json'
}

/** The token set a successful `ctx.oauth.authorize` hands back. Store it in `ctx.secrets`. */
export interface PluginOAuthTokens {
  accessToken: string
  refreshToken?: string
  tokenType?: string
  scope?: string
  /** Seconds until the access token expires, as the service reported it. */
  expiresIn?: number
  /** When the access token expires, as epoch milliseconds. */
  expiresAt?: number
  idToken?: string
}

/** What `ctx.oauth.authorize` resolves to. Every failure is `ok: false` with a plain-language message. */
export type PluginOAuthResult =
  | { ok: true; tokens: PluginOAuthTokens }
  | { ok: false; error: string }

/**
 * `ctx.oauth` - sign in to a third-party service with your own client credentials. Requires the
 * `oauth` permission (elevated consent). Backend only.
 *
 * Omniscio opens the browser, receives the redirect on a temporary local address, applies PKCE and a
 * random state check, and exchanges the code for tokens. The tokens go to your backend only.
 */
export interface PluginOAuth {
  /** Only one sign-in per plugin can be in progress; a second call resolves `ok: false`. */
  authorize(request: PluginOAuthRequest): Promise<PluginOAuthResult>
  /**
   * Assisted sign-in: the host opens your authorization page in My Real Chrome, types the email
   * into the provider's own box, and opens the verification email's one link itself. Requires the
   * `oauth.assistedSignIn` permission and a matching `assistedSignIn` manifest block. Only the
   * finished tokens come back — the email and its links never reach your code.
   */
  authorizeAssisted(request: PluginOAuthAssistedRequest): Promise<PluginOAuthResult>
  /** Stop an assisted sign-in in progress. Resolves `true` when one was cancelled. */
  cancelAuthorize(): Promise<boolean>
}

/** What `ctx.oauth.authorizeAssisted` needs: an ordinary sign-in plus the email to sign in with. */
export interface PluginOAuthAssistedRequest extends PluginOAuthRequest {
  /** The email address to sign in with; the host types it into the provider's email box. */
  emailHint: string
}

/** Why an account add-on could not answer a credential request. */
export type PluginAccountRefusalReason =
  | 'no-account'
  | 'not-signed-in'
  | 'busy'
  | 'provider-error'
  | 'unsupported'

/**
 * The one credential an account add-on hands over for a session start. `subscription-oauth` carries
 * a token; `api-key` carries a key. Omniscio maps whichever it receives to the single credential the
 * session runs on and never accepts a second one.
 */
export type PluginAccountCredential =
  | { kind: 'subscription-oauth'; token: string }
  | { kind: 'api-key'; key: string }

/**
 * What a credential request resolves to: the chosen handle, one credential and the moment it stops
 * being usable (`expiresAt`, in epoch milliseconds, at least a minute ahead), or a plain refusal.
 */
export type PluginAccountAnswer =
  | { handle: string; credential: PluginAccountCredential; expiresAt: number }
  | { reason: PluginAccountRefusalReason }

/** The usage or authentication problem Omniscio reports about a running session. */
export type PluginAccountEventKind = 'usage-limit' | 'model-limit' | 'auth-error'

/** What the add-on tells Omniscio to do about an event: start a fresh attempt now, wait, or wait until a named instant. */
export type PluginAccountEventAnswer = 'retry-now' | 'wait' | { action: 'wait'; retryAt?: number }

/** How ready the add-on is to hand over a credential. */
export type PluginAccountReadiness = 'ready' | 'starting' | 'not-signed-in' | 'error'

/** The health of one account the add-on knows about, as it appears on a status card. */
export type PluginAccountHandleHealth = 'ok' | 'limited' | 'error'

/** One usage window on an account (for example a five-hour or seven-day bar). */
export interface PluginAccountStatusWindow {
  label: string
  utilizationPercent: number
  resetsAt?: number
}

/** One account in the add-on's status; `handle` is redacted before it reaches any display. */
export interface PluginAccountHandle {
  handle: string
  label: string
  health: PluginAccountHandleHealth
  /** An optional organization or plan name shown as a badge beside the label. */
  orgLabel?: string
  /** Optional usage windows drawn as bars on the account row. */
  windows?: PluginAccountStatusWindow[]
  /** Set when this account needs to be signed in again. */
  needsReauth?: boolean
  /** Optional models this account cannot currently serve. */
  limitedModels?: string[]
}

/** The state the add-on reports when Omniscio asks, for a status card. */
export interface PluginAccountStatus {
  readiness: PluginAccountReadiness
  activeHandle: string | null
  handles: PluginAccountHandle[]
  /** When the add-on last refreshed this status, in epoch milliseconds. */
  fetchedAt?: number
  /** Set when the add-on could not refresh and this is a previous snapshot. */
  stale?: boolean
}

/** The account and problem Omniscio reports to the add-on so it may answer for a running session. */
export interface PluginAccountEvent {
  kind: PluginAccountEventKind
  handle: string
  /** The admitted model for this session, so a model limit can be answered per model. */
  model?: string
  /** The model family the limit is scoped to, when the admitted model belongs to one. */
  modelFamily?: string
  /** The moment the vendor's window reopens, in epoch milliseconds, when the notice named one. */
  resetsAt?: number
}

/** The account the person chose to switch to, confirmed on the desktop before it reaches the add-on. */
export interface PluginAccountSwitchInput {
  targetHandle: string
}

/** Whether the add-on switched to the requested account, or why it did not. */
export type PluginAccountSwitchAnswer = { ok: true } | { ok: false; reason?: string }

/** One request from Omniscio to the add-on for the credential a new session should use. */
export interface PluginAccountCredentialRequest {
  /** Identifies this launch attempt, so a release or reconcile names the same attempt. */
  attemptId: string
  /** Set when the person pinned one account for this session: answer with that handle or refuse. */
  pinnedHandle?: string
  /** The model this session will run, so the add-on can hand over an account that can serve it. */
  model?: string
  /** The model family the model belongs to, when the vendor caps it separately. */
  modelFamily?: string
  /**
   * Advisory warm-cache hint: the account handle the same install of this add-on used for this
   * session's previous launch. Sent only when the previous launch came from this same install;
   * answer with another handle freely when that account fits better. Unlike `pinnedHandle`, a
   * different handle is never refused.
   */
  previousHandle?: string
  /** True when the session's prompt cache is likely still warm on `previousHandle`; advisory only. */
  cacheWarm?: boolean
}

export type PluginAccountCredentialProvider = (
  request: PluginAccountCredentialRequest
) => PluginAccountAnswer | Promise<PluginAccountAnswer>

export type PluginAccountReleaseHandler = (attemptId: string) => void | Promise<void>

export type PluginAccountReconcileHandler = (liveAttemptIds: string[]) => void | Promise<void>

export type PluginAccountEventHandler = (
  event: PluginAccountEvent
) => PluginAccountEventAnswer | Promise<PluginAccountEventAnswer>

export type PluginAccountStatusProvider = () => PluginAccountStatus | Promise<PluginAccountStatus>

export type PluginAccountSwitchHandler = (
  input: PluginAccountSwitchInput
) => PluginAccountSwitchAnswer | Promise<PluginAccountSwitchAnswer>

export type PluginAccountReadinessProvider = () => PluginAccountReadiness | Promise<PluginAccountReadiness>

/**
 * `ctx.accounts` - the surface an account add-on's background worker registers its handlers on. It
 * exists only in a worker started for an account add-on (a plugin whose manifest declares
 * `auth.accountAddon`), on the computer that runs it, and never on the webview. Register a handler
 * for each thing Omniscio asks: a credential per session start, the release and reconcile notices,
 * the usage and auth events, and the status and readiness questions.
 *
 * Loop guards are the host's: a `retry-now` answer starts one fresh attempt, and the host parks on a
 * repeated handle, caps attempts per session in a rolling window, cools down, and treats a missing
 * answer as `wait`. Answering `wait` never fails or restarts anything.
 */
export interface PluginAccounts {
  /** The credential a new session should run on. Omniscio asks fresh for each session start. */
  provideCredential(fn: PluginAccountCredentialProvider): void
  /** A launch attempt ended without starting; free anything held for that attempt. */
  onRelease(fn: PluginAccountReleaseHandler): void
  /** The attempts still live; free every other reservation the add-on holds. */
  onReconcile(fn: PluginAccountReconcileHandler): void
  /** A running session reported a usage limit, a model limit or an authentication error. */
  onEvent(fn: PluginAccountEventHandler): void
  /** The add-on's account status and readiness, for the status card. */
  provideStatus(fn: PluginAccountStatusProvider): void
  /** Change the sign-in the add-on supplies; the person confirms on the desktop before this is asked. */
  onSwitch(fn: PluginAccountSwitchHandler): void
  /** Whether the add-on can hand over a credential right now. */
  provideReadiness(fn: PluginAccountReadinessProvider): void
  /**
   * Tell Omniscio the add-on's account status changed, so it re-reads `provideStatus`. The host
   * coalesces rapid calls, so an add-on may call it freely on any account change.
   */
  notifyStatusChanged(): void
}

/** One entry of a feed fetched by `ctx.rss.fetchFeed`. Fields the feed did not carry are absent. */
export interface PluginRssParsedEntry {
  id: string
  title: string
  link?: string
  content?: string
  contentSnippet?: string
  /** The publication date as the feed wrote it. */
  pubDate?: string
  author?: string
  categories?: string[]
}

/** What `ctx.rss.fetchFeed` resolves to. */
export interface PluginRssFeedResult {
  title: string
  description?: string
  link?: string
  entries: PluginRssParsedEntry[]
}

/** One of the feeds the person follows in Omniscio. */
export interface PluginRssFeed {
  id: string
  url: string
  name: string
  lastFetchedAt: string | null
  lastEntryAt: string | null
  unreadCount: number
  refreshIntervalMin: number
  errorMessage: string | null
  createdAt: string
}

/** One already-collected article from the person's feeds. */
export interface PluginRssEntry {
  id: string
  feedId: string
  guid: string
  title: string
  link: string | null
  content: string | null
  author: string | null
  publishedAt: string | null
  isRead: boolean
  isArchived: boolean
  createdAt: string
  fetchedContent: string | null
  aiSummary: string | null
  wasClicked: boolean
  readDurationMs: number | null
}

/** Filters for `ctx.rss.getRecentEntries`. */
export interface PluginRssRecentOptions {
  /** How many days back to look, 1 to 90. Defaults to 7. Ignored when `feedId` is set. */
  sinceDays?: number
  /** Only entries of this one feed. */
  feedId?: string
  /** At most this many entries, 1 to 200. Only applied together with `feedId`. */
  limit?: number
}

/**
 * `ctx.rss` - read RSS and Atom feeds. Requires the `rss` permission. Read-only: a plugin cannot add,
 * change or remove the person's feeds.
 */
export interface PluginRss {
  /**
   * Fetch and parse a feed from any address. The host blocks private and internal network addresses.
   * Rejects when the address is refused, the server answers with an error, or the page is not a feed.
   */
  fetchFeed(url: string): Promise<PluginRssFeedResult>
  /** The feeds the person follows in Omniscio. */
  listFeeds(): Promise<PluginRssFeed[]>
  /** Articles Omniscio has already collected from the person's feeds. */
  getRecentEntries(options?: PluginRssRecentOptions): Promise<PluginRssEntry[]>
}

/** The options for {@link PluginNotifications.fire}. */
export interface PluginNotificationOptions {
  /** 1 to 120 characters. */
  title: string
  /** Up to 500 characters. */
  body: string
  /** 1 to 120 characters. Names the notification so `clear` can close it; scoped to your plugin. */
  tag: string
  /** Defaults to `'info'`. */
  category?: 'email' | 'task' | 'alert' | 'info'
  /** Where a click opens your own plugin's panel. `pluginId` must be your own plugin's id; a link that names any other plugin is dropped and the notification shows with no click action. */
  deepLink?: { pluginId: string; path: string }
  sound?: string
  /** Show the notification even while Focus Mode is on. */
  bypassFocusMode?: boolean
  /** Show it without a sound. */
  silent?: boolean
}

/**
 * OS notifications from your backend. Requires the `notifications` permission.
 *
 * They route through the host, so Focus Mode, silence and mute gating all apply
 * — a `fire` that resolves means the host accepted it, not that the person saw
 * a banner.
 */
export interface PluginNotifications {
  /** Show a notification. Resolves with no value. */
  fire(opts: PluginNotificationOptions): Promise<void>
  /** Close the open notification with this tag, if any. Resolves with no value. */
  clear(opts: { tag: string }): Promise<void>
}

/** One section of the person's coaching profile. */
export interface CoachingProfileSection {
  /** The stable topic key. */
  topic: string
  /** The section's heading as written. */
  title: string
  /** The section's text. */
  text: string
}

export type CoachingProfileRead =
  | { ok: true; sections: CoachingProfileSection[] }
  | { ok: false; reason: string }

/**
 * The person's own coaching profile, read on the backend. Requires the
 * `coaching-profile` permission, which the person grants at install.
 *
 * A refusal is `{ ok: false, reason }` rather than a throw.
 */
export interface PluginCoachingProfile {
  read(): Promise<CoachingProfileRead>
}

export type AppClonerRecord = Readonly<Record<string, unknown>>

export interface AppClonerStudyConfig {
  studyId: string
  startUrl: string
  allowedHosts: string[]
  workers: number
  loopbackTarget: boolean
  headless: boolean
}

export interface AppClonerActionRequest {
  worker: number
  controlRef: string
  expectFingerprint: string | null
  typeText: string | null
}

export interface AppClonerStudyStatus {
  studyId: string
  running: boolean
  signInOpen: boolean
  workers: number
  writeLockHeld: boolean
  lastError: string | null
}

export interface PluginAppCloner {
  openSignIn(studyId: string, url: string): Promise<{ ok: true }>
  finishSignIn(studyId: string): Promise<{ url: string }>
  /** Sign a study in with no window; the account is never saved or returned. Optional: absent on an Omniscio that predates it. */
  agentSignIn?(studyId: string, url: string, username: string, password: string, loginPath: string): Promise<{ url: string }>
  startStudy(config: AppClonerStudyConfig): Promise<AppClonerStudyStatus>
  stopStudy(studyId: string): Promise<AppClonerStudyStatus>
  snapshot(studyId: string, worker: number): Promise<AppClonerRecord>
  navigate(studyId: string, worker: number, url: string): Promise<AppClonerRecord>
  act(studyId: string, action: AppClonerActionRequest): Promise<AppClonerRecord>
  extractInventory(studyId: string): Promise<AppClonerRecord>
  coverage(studyId: string, seenTemplateIds: string[], seenCalls: string[]): Promise<AppClonerRecord>
  journal(studyId: string, sinceSeq: number): Promise<AppClonerRecord[]>
  undo(studyId: string, journalId: string): Promise<AppClonerRecord>
  probeErrors(studyId: string, worker: number, serverCall: string): Promise<AppClonerRecord[]>
  status(studyId: string): Promise<AppClonerStudyStatus>
  screenshot(studyId: string, captureId: string): Promise<{ dataUrl: string } | null>
  /** Delete a study and everything Omniscio holds for it. Optional: absent on an Omniscio that predates it. */
  deleteStudy?(studyId: string): Promise<void>
  runBehaviour?(studyId: string, behaviour: AppClonerRecord, login: AppClonerRecord): Promise<AppClonerRecord>
  writeKit?(studyId: string, files: AppClonerRecord[]): Promise<{ folder: string }>
}

/**
 * Seal every key this plugin keeps in `ctx.storage` into ONE encrypted backup, and put it back
 * later on another device from that backup and the person's recovery code.
 *
 * Requires the `storageBackup.read` permission. The backup travels through the person's own
 * cross-device sync, so both calls are refused until they have sync set up and a recovery code.
 * `restore` refuses a backup that does not authenticate rather than half-applying it, and it
 * installs only the keys that backup carries.
 */
export interface PluginStorageBackup {
  backup(): Promise<{ ok: true }>
  restore(input: { code: string }): Promise<{ restored: number }>
}

/** One brand the person accepted, as a studio sees it. */
export interface PluginBrandRef {
  kitId: string
  name: string
  /** The team workspace the brand is shared with, or null when it is private. */
  workspace: { kind: 'org' | 'workspace'; id: string } | null
  /** The cloud team brand id when the brand is shared with a team, else null. */
  teamBrandId: string | null
}

/** A fact the checker found in a draft, with the words that raised it. */
export interface PluginBrandFlag {
  id: string
  kind: string
  quote: string
  start: number
  end: number
  title: string
  message: string
  fieldId?: string
}

/**
 * The brands the person accepted, read through Omniscio's own Brand Service. A bundled studio
 * calls this instead of keeping its own copy of the brand. Nothing here accepts a fact: `suggest`
 * only queues a proposal for the person, and there is no accept call. `readAsset` returns one
 * logo, wordmark, font or permitted picture file that the kit answer names, as base64 `data`;
 * a `bundled:fonts/<family>/<file>` path reads a free font that ships with Omniscio.
 * `kitForChannel` answers which brand a YouTube channel address belongs to: `{ match: 'granted', kitId }`
 * or `{ match: 'none' }`; pass a channel's handle address in `url` and its `UC` id address in `alsoUrls`.
 * `create` makes a new team brand named `name` (1 to 80 characters) with an optional `website`
 * (up to 2048 characters; a bare address gets `https://` and it must be an http or https address
 * with a dotted hostname) in the signed-in team workspace, shares it with the team, and returns
 * its `kitId`, `name` and workspace `kind` and `id`.
 *
 * Eligibility comes from the calling plugin's source and id: a built-in plugin, or a first-party
 * plugin the Marketplace has classified, is treated as a bundled studio. Reads are limited to the
 * brands granted to that plugin; a caller outside that first-party set has no brand read scope.
 * `create` is limited to bundled-studio callers and also needs the person signed in to a team
 * workspace.
 */
export interface PluginBrands {
  list(): Promise<{ kits: PluginBrandRef[] }>
  create(input: { name: string; website?: string }): Promise<{
    kitId: string
    name: string
    workspace: { kind: 'org' | 'workspace'; id: string }
  }>
  get(input: { kitId: string }): Promise<{ kitId: string; kit: unknown; ready: boolean }>
  brief(input: { kitId: string; full?: boolean }): Promise<{
    kitId: string
    brandName: string
    ready: boolean
    brief: { text: string; fieldIds: string[]; capped: boolean }
  }>
  check(input: { kitId: string; text: string }): Promise<{
    kitId: string
    brandName: string
    flags: PluginBrandFlag[]
  }>
  fine(input: { kitId: string; kind: string; quote: string }): Promise<{ kitId: string; remembered: boolean }>
  link(input: { name: string }): Promise<{ kitId: string | null; name: string | null }>
  readAsset(input: { kitId: string; path: string } | { path: string }): Promise<{
    contractVersion: string
    path: string
    mime: string
    fingerprint: string
    bytes: number
    data: string
  }>
  kitForChannel(input: { url: string; alsoUrls?: string[] }): Promise<
    { contractVersion: string; match: 'granted'; kitId: string } | { contractVersion: string; match: 'none' }
  >
  suggest(input: {
    kitId: string
    fieldId: string
    value: unknown
    source?: string
  }): Promise<{ kitId: string; accepted: false }>
}

export interface PluginNetlifyStatus {
  connected: boolean
  accountId: string | null
  accountName: string | null
}

export interface PluginNetlifyHandoverResult {
  action: 'delete-secret' | 'keep-secret'
  status: PluginNetlifyStatus
}

export interface PluginNetlify {
  status(): Promise<PluginNetlifyStatus>
  json(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    payload?: unknown
  ): Promise<Record<string, unknown>>
  list(path: string): Promise<Record<string, unknown>[]>
  upload(path: string, content: string | Uint8Array): Promise<Record<string, unknown>>
  connectFromPlugin(token: string): Promise<PluginNetlifyHandoverResult>
}

/**
 * A narrow, read-only view of the Omniscio Discover ad catalog, fetched as the signed-in person
 * through Omniscio's own Global Auth. It is reserved to the bundled Ad Studio plugin: the host
 * refuses every other caller, and it never hands the plugin a bearer token or an arbitrary URL.
 * Stage 1 serves synthetic fixtures only and ingests no real third-party ads.
 */
export interface PluginAdCatalog {
  isEnabled(): Promise<boolean>
  taxonomy(): Promise<unknown>
  search(input: {
    q?: string
    platforms?: string[]
    hookTypes?: string[]
    creativeFormats?: string[]
    marketingAngles?: string[]
    offerTypes?: string[]
    industries?: string[]
    cursor?: string
    limit?: number
  }): Promise<unknown>
  detail(id: string): Promise<unknown>
  thumb(
    id: string
  ): Promise<
    { status: 'live'; contentType: string; dataBase64: string; bytes: number } | { id: string; status: 'withdrawn' }
  >
  statusBatch(input: { ids: string[] }): Promise<unknown>
}

/**
 * The shared spend ledger, called as the signed-in person through the host's first-party
 * bridge. It is reserved to the bundled Search Ads plugin: the host refuses every other caller,
 * and it never hands the plugin a bearer token or an arbitrary URL.
 */
export interface PluginAdsLedger {
  call(
    callName:
      | 'adsLedgerReserve'
      | 'adsLedgerRelease'
      | 'adsLedgerSettle'
      | 'adsLedgerCreateBrand'
      | 'adsLedgerSetLimits'
      | 'adsLedgerSetStop'
      | 'adsLedgerClearStop'
      | 'adsLedgerRecordSpend'
      | 'adsLedgerReadLimits'
      | 'adsLedgerCheckCeiling'
      | 'adsLedgerClearHolds'
      | 'adsLedgerSetChannelDisconnected',
    data: Record<string, unknown>
  ): Promise<unknown>
}

/** One record this plugin keeps in the workspace the person is signed in to. */
export interface PluginTeamCloudRecord {
  id: string
  data: Record<string, unknown>
  rev: number
  deleted: boolean
  updatedBy: string
  updatedAt: string
}

/**
 * This plugin's OWN records in the active team workspace. Every call is scoped to the plugin id by
 * the host, and `rev` must be greater than the stored revision (send the revision you read plus one)
 * or the write is refused, so two people editing the same record cannot silently overwrite each
 * other.
 *
 * Requires the `teamCloud` permission. Backend only. Optional, so a `PluginContext` double written
 * before the SDK typed it still compiles.
 */
export interface PluginTeamCloud {
  set(input: {
    area: 'shared' | 'locked'
    id: string
    data: unknown
    rev: number
  }): Promise<{ ok: true }>
  read(input: { area: 'shared' | 'locked'; id: string }): Promise<PluginTeamCloudRecord | null>
  list(input: {
    area: 'shared' | 'locked'
    limit: number
    cursor?: string | null
  }): Promise<{ records: PluginTeamCloudRecord[]; cursor: string | null }>
  follow(input: {
    area: 'shared' | 'locked'
    since?: string | null
    limit?: number
  }): Promise<{ records: PluginTeamCloudRecord[]; cursor: string | null }>
  delete(input: { area: 'shared' | 'locked'; id: string; rev: number }): Promise<{ ok: true }>
  /**
   * Permanently remove one record from the workspace copy, with no tombstone left behind. The
   * cloud allows it only to a workspace owner or admin, and only through this plugin's own area.
   * Use it to take a list down for good, never for an ordinary delete (that is `delete`, which
   * leaves a tombstone every member's computer follows).
   */
  purge(input: { area: 'shared' | 'locked'; id: string }): Promise<{ ok: true }>
  /**
   * Set or clear the workspace's stop flag on the plugin's settings document. The cloud admits
   * this write from an owner or admin only, and every member's computer reads it through
   * `access()`; setting it is the one signal that makes their computers delete the team copy.
   */
  stop(stopped: boolean): Promise<{ ok: true }>
  /**
   * `stopped` is the owner's stop flag; `present` is false when the workspace holds no settings
   * document for this plugin.
   */
  access(): Promise<{ lockedOpenToMembers: boolean; stopped: boolean; present: boolean }>
  setAccess(input: { open: boolean }): Promise<{ ok: true }>
}

/** The unit a plugin limit is counted in. */
export type PluginLimitUnit = 'count' | 'bytes' | 'seconds' | 'minutes' | 'days'

/** Which part of Omniscio counts a use of the limit. */
export type PluginLimitCountedAt = 'desktop' | 'gateway' | 'functions' | 'saas-api'

/** Why a limit name was refused: it belongs to another plugin, or to the app itself. */
export type PluginLimitRefusal = 'not-your-limit' | 'unknown-limit'

/** Which version of the limits table an answer was read from. */
export interface PluginLimitPolicyIdentity {
  registryVersion: string
  compiledDigest: string
  epoch: number
  revision: number
}

/** The figures behind a limit Omniscio knows for this plugin. */
export interface PluginLimitFields {
  name: string
  /** The cap for this account's plan, or `null` when the plan has none. */
  limit: number | null
  /** Always `null` for now: the desktop keeps no running total for a company-paid limit. */
  used: number | null
  remaining: number | null
  unit: PluginLimitUnit
  period: 'day' | 'month'
  /** Whether Omniscio enforces the limit at all. */
  enforced: boolean
  allowed: boolean
  /** `false` for company-paid work: a server counts and enforces it, whatever this answer says. */
  authoritative: boolean
  countedAt: PluginLimitCountedAt
  policyIdentity: PluginLimitPolicyIdentity | null
}

/** What {@link PluginLimits.status} answers. Never thrown: a refusal is a value. */
export type PluginLimitAnswer =
  | ({ kind: 'limit' } & PluginLimitFields)
  | { kind: 'unknown'; name: string; allowed: true; metered: false; reported: true }
  | { kind: 'refused'; name: string; reason: PluginLimitRefusal }

/** What {@link PluginLimits.count} answers. `counted` is always `false`: a server counts the use. */
export type PluginLimitCount =
  | ({ kind: 'limit'; counted: false; countedBy: PluginLimitCountedAt } & PluginLimitFields)
  | {
      kind: 'unknown'
      name: string
      allowed: true
      metered: false
      reported: true
      counted: false
      countedBy: null
    }
  | { kind: 'refused'; name: string; reason: PluginLimitRefusal; counted: false; countedBy: null }

/**
 * `ctx.limits` and `Omniscio.limits` — ask Omniscio about a limit it registered for
 * your plugin. Requires the `limits` permission.
 *
 * You pass a NAME (lowercase letters, digits and underscores, 1 to 64 characters), never a
 * figure: Omniscio reads the row for the signed-in plan itself. Today the one name is
 * `plugin_emails_sent`, the daily cap on a plugin's sends, and it answers only a plugin that
 * also holds `email.send`. A name that belongs to another plugin or to the app is refused. A
 * name Omniscio has never heard of is answered as allowed and unmetered, so a plugin built for
 * a newer Omniscio keeps working.
 *
 * The answer is ADVISORY for anything that costs the company money: the server that spends
 * counts it and has the final say, so treat a refusal from the server as the truth.
 */
export interface PluginLimits {
  /** Read the limit without counting a use. */
  status(name: string): Promise<PluginLimitAnswer>
  /** Ask the same question for a use you are about to make. Omniscio moves no counter here. */
  count(name: string): Promise<PluginLimitCount>
}

/**
 * Why a hand-off was refused. Every pairing problem reads `not-declared`, so no plugin learns what another accepts.
 * The book and flashcard kinds add their own answers: `consent-declined` (the person said no), `stale-click`
 * (the open came more than five seconds after the click), `bad-payload`, `too-many-cards` and `too-large`
 * (the pack broke its declared limits), and `target-unavailable` (the book copy could not be read).
 */
export interface PluginHandoffRefusal {
  ok: false
  code:
    | 'not-declared'
    | 'bad-shape'
    | 'busy'
    | 'not-found'
    | 'not-showing'
    | 'bad-answer'
    | 'consent-declined'
    | 'stale-click'
    | 'too-many-cards'
    | 'too-large'
    | 'bad-payload'
    | 'target-unavailable'
}

/** One trend another plugin shares, as Omniscio reshapes it. */
export interface PluginHandoffTrend {
  title: string
  lastSeenAt: string
  accountId: string
}

/** One account another plugin shares, as Omniscio reshapes it. */
export interface PluginHandoffAccount {
  accountId: string
  name: string
  handle: string
}

/** One child another plugin lists, as Omniscio reshapes it. `curriculum` may be empty. */
export interface PluginHandoffChild {
  firstName: string
  grade: string
  curriculum: string
}

/** A file another plugin passed to you, read back once with its token. */
export interface PluginHandoffFile {
  ok: true
  mime: 'image/png' | 'image/gif' | 'video/mp4'
  base64: string
}

/**
 * Plugin hand-off, the reading half (backend and panel). Requires `handoff` and a matching
 * `handoffs` block in both manifests. `read` reaches the other plugin only when it lists you
 * under `handoffs.answers`; the answer is cut to 50 trends, 20 accounts or 20 children and every
 * field outside the shape is dropped. To answer reads yourself, handle `handoff.answer` with
 * `ctx.rpc.handle`: it receives `{ from, name }` and returns an array. `readFile` reads a file
 * passed to YOU; anyone else gets `not-found`, and the file is gone 24 hours after it was passed.
 */
export interface PluginImageBox {
  x: number
  y: number
  width: number
  height: number
}

export interface PluginImage {
  decode(request: { data: string }): Promise<unknown>
  resize(request: {
    data: string
    maxWidth: number
    maxHeight: number
    format?: 'png' | 'jpeg' | 'webp'
  }): Promise<unknown>
  fingerprint(request: { data: string }): Promise<unknown>
  redact(request: {
    data: string
    crop: PluginImageBox | null
    covers: readonly PluginImageBox[]
    maxWidth: number
    maxHeight: number
  }): Promise<unknown>
}

export interface PluginOcr {
  recognize(request: { base64: string; mediaType: string }): Promise<{
    text: string | null
    reason: string | null
  }>
}

export interface PluginPresence {
  watch(request: { idleSeconds: number }): Promise<unknown>
  unwatch(): Promise<unknown>
}

export interface PluginPlugins {
  /**
   * Whether the plugin `pluginId` is installed on this computer and turned on. It answers for ONE
   * plugin id at a time, true only when that plugin is present and enabled, and false for a plugin
   * that is installed but turned off, uninstalled, or hidden from this workspace. It reads no
   * plugin's data or settings.
   */
  isInstalledAndEnabled(pluginId: string): Promise<boolean>
}

export interface PluginOverlayCards {
  pin(request: { cardId: string }): Promise<unknown>
  unpin(): Promise<unknown>
  pinned(): Promise<{ cardId: string | null }>
  offer(request: { cardId: string }): Promise<unknown>
  dismissOffer(request: { offerId: string }): Promise<unknown>
}

export interface PluginQuickClip {
  register(request: { accelerator: string }): Promise<unknown>
  unregister(): Promise<unknown>
}

export interface PluginSprintSignals {
  watch(): Promise<unknown>
  unwatch(): Promise<unknown>
}

export interface PluginHandoffRecordRow {
  rowId: string
  child: string
  date: string
  subject: string
  minutes: number
  title: string
  openMinutes?: number
  standing?: 'solid' | 'learning' | 'shaky'
  ref?: string
}

export interface PluginHandoffRecordsPayload {
  summary?: string
  rows: PluginHandoffRecordRow[]
}

export interface PluginHandoffReceipt {
  id: string
  to: string
  kind: 'records'
  status: 'queued' | 'delivered' | 'taken' | 'expired'
  queuedAt: string
  deliveredAt: string | null
  takenAt: string | null
  expiresAt: string
}

export interface PluginHandoffRecordsMessage {
  from: string
  kind: 'records'
  receiptId?: string
  summary?: string
  rows: PluginHandoffRecordRow[]
}

/**
 * Plugin hand-off, the backend half. `queue(to, 'records', payload)` sends a prepared `records`
 * bundle (optional `summary` up to 400 characters; optional per-row `openMinutes` 0 to 1,440,
 * `standing` `'solid' | 'learning' | 'shaky'`, `ref` up to 200 characters) with no click or
 * showing panel, so a background worker can call it. It needs the same declaration and permission
 * as a visible send and shares the 10-per-minute limit; a declared pair passes without a prompt.
 * The bundle waits in Omniscio's own store until the receiving panel or backend worker listens
 * with `onReceive`, for 30 days and at most 50 pending bundles per receiver. A delivered bundle
 * carries `receiptId`; only the receiving plugin can `ack(receiptId)`, which marks the receipt
 * `taken` with `takenAt` and pushes `onReceipt` to the sender. `receipt(id)` returns only the
 * calling plugin's own receipt: `status` is `queued`, `delivered`, `taken` or `expired`;
 * anything else is `not-found`.
 */
export interface PluginHandoff<TMessage = PluginHandoffRecordsMessage> {
  read(from: string, name: 'trends'): Promise<{ ok: true; items: PluginHandoffTrend[] } | PluginHandoffRefusal>
  read(from: string, name: 'accounts'): Promise<{ ok: true; items: PluginHandoffAccount[] } | PluginHandoffRefusal>
  read(from: string, name: 'children'): Promise<{ ok: true; items: PluginHandoffChild[] } | PluginHandoffRefusal>
  readFile(token: string): Promise<PluginHandoffFile | PluginHandoffRefusal>
  queue(
    to: string,
    kind: 'records',
    payload: PluginHandoffRecordsPayload
  ): Promise<{ ok: true; receiptId: string } | PluginHandoffRefusal>
  ack(receiptId: string): Promise<{ ok: true } | PluginHandoffRefusal>
  receipt(id: string): Promise<{ ok: true; receipt: PluginHandoffReceipt } | PluginHandoffRefusal>
  onReceive(handler: (message: TMessage) => void): () => void
  onReceipt(handler: (receipt: PluginHandoffReceipt) => void): () => void
}

/** What {@link PluginFloor.checkPin} answers: the PIN matched, was wrong, or the pair is locked. */
export type PluginFloorPinAnswer =
  | { ok: true }
  | { ok: false; code: 'pin-wrong' }
  | { ok: false; code: 'pin-locked'; seconds: number | null }

/** One device paired to this plugin's floor, as {@link PluginFloor.listDevices} answers it. */
export interface PluginFloorDevice {
  /** A host-minted label, steady for the life of the pairing. It is not a credential. */
  id: string
  /** The name the owner gave the device when pairing it. */
  name: string
}

/**
 * `ctx.floor` — the abilities of a plugin that declares a `floor` block in its manifest.
 * A call from any plugin without an open floor of its own answers no and changes nothing.
 * Backend only. Optional: absent on an Omniscio that predates the floor door.
 */
export interface PluginFloor {
  /** Check a staff PIN against the record this floor made for it. */
  checkPin(input: {
    deviceId: string
    callId: string
    staffId: string
    pinRecord: unknown
    pin: unknown
  }): Promise<PluginFloorPinAnswer>
  /** Send one of this floor's own events to every listener of the floor stream. */
  emit(name: string, payload: unknown): Promise<boolean>
  /** End the named staff member's floor sign-ins on this plugin. */
  endSignIns(staffId: string): void
  /**
   * List the devices paired to this plugin's own floor: ids and names, nothing else. A device the
   * owner revoked, or that Omniscio suspended or expired, is no longer listed. Optional: absent on
   * an Omniscio that predates it.
   */
  listDevices?(): Promise<PluginFloorDevice[]>
  /** Register (or replace) the handler Omniscio calls for a floor event. Handlers stay in the worker. */
  handle(method: string, handler: (...args: unknown[]) => unknown): void
}

/** Why {@link PluginPin.request} or {@link PluginPin.makeRecord} gave nothing back. */
export type PluginPinRefusal = {
  ok: false
  code: 'pin-cancelled' | 'pin-locked' | 'pin-unavailable'
}

/**
 * `ctx.pin` — the host's own Manager PIN window, for a plugin with a floor.
 * Omniscio shows the window on the host computer, checks the PIN itself and never hands it over.
 * Backend only.
 */
export interface PluginPin {
  /** Spend a single-use proof. Answers the person only when `method` is the action it was issued for. */
  redeemProof(input: {
    proof: unknown
    method: string
  }): Promise<{ ok: true; staffId: string } | { ok: false }>
  /** Ask the named person for their PIN at the host. A right PIN answers a proof good once, for `action`, for two minutes. */
  request(input: {
    staffId: string
    displayName: string
    record: string
    reason: string
    action: string
  }): Promise<{ ok: true; proof: string } | PluginPinRefusal>
  /** Ask the host to set a PIN of six digits or more for the named person, and answer the record to store. */
  makeRecord(input: {
    staffId: string
    displayName: string
  }): Promise<{ ok: true; record: string } | PluginPinRefusal>
}

/**
 * The backend half of `documents` — the picked-document namespace, on
 * `ctx.documents`. The `pageCount` / `pageSize` / `renderPage` trio requires
 * `documents.pages`, and the `upload*` methods require `documents.uploads`;
 * both work only on a Handle the person picked, never a path.
 */
export interface PluginDocuments {
  pageCount(handleId: string): Promise<PdfPageAnswer<number>>
  /** Convert a picked Word document to PDF and report what is inside it. Requires `documents.convert`. */
  wordToPdf(handleId: string): Promise<WordToPdfAnswer>
  pageSize(handleId: string, page: number): Promise<PdfPageAnswer<PdfPageSize>>
  renderPage(handleId: string, page: number, widthPx: number): Promise<PdfPageAnswer<string>>
  uploadSave(input: {
    name: string
    mime: string
    base64: string
    documentId?: string
    sourceHandleId?: string
  }): Promise<PdfPageAnswer<StoredUpload>>
  uploadOpen(ref: string): Promise<PdfPageAnswer<string>>
  uploadRemove(ref: string): Promise<PdfPageAnswer<null>>
  uploadRemoveForDocument(documentId: string): Promise<PdfPageAnswer<number>>
  /**
   * Read the next batch of book text from a source the panel opened with
   * {@link BridgeDocuments.openExtractionSource}. Worker only.
   *
   * Pass the previous reply's `nextCursor` (null on the first call) and loop
   * until `done` is true, then call {@link closeExtractionSource} in a `finally`.
   * One call spends at most twenty seconds; a spent budget answers the partial
   * batch with a non-null `nextCursor`, never a failure.
   */
  extractBook(input: {
    sourceId: string
    cursor: string | null
    password: string | null
  }): Promise<BookExtractionAnswer>
  /** Close an extraction source. Idempotent: closing twice answers success. Worker only. */
  closeExtractionSource(input: { sourceId: string }): Promise<{ ok: true }>
}

/** What the host's Word check and conversion found, and the converted PDF itself. */
export interface WordToPdfAnswer {
  readonly blocked: boolean
  readonly findings: readonly { readonly severity: string; readonly code: string; readonly detail: string }[]
  /** The converted PDF as base64; null when the document is blocked. */
  readonly pdf: string | null
}

/** One batch of extracted book text, exactly as the host freezes it. */
export type BookExtractionAnswer =
  | {
      ok: true
      batch: {
        text: string
        pages: { page: number; needsOcr: boolean }[]
        chapterHint: string | null
      }
      nextCursor: string | null
      done: boolean
      progress: { pagesRead: number; pagesTotal: number; spentMs: number }
    }
  | {
      ok: false
      code:
        | 'bad-source'
        | 'not-owner'
        | 'expired'
        | 'needs-password'
        | 'bad-password'
        | 'drm'
        | 'unsupported'
        | 'aborted'
        | 'needs-reselect'
        | 'busy'
        | 'internal'
    }

export type FrictionReviewIntervalValue = '6' | '12' | '24' | '48' | '168'

export type FrictionReviewIntervalHours = 6 | 12 | 24 | 48 | 168

export type FrictionSettingSource = 'repo' | 'default'

export interface FrictionReviewModelPair {
  provider: string
  model: string
}

export interface FrictionReviewIntervalView {
  raw: string
  effective: FrictionReviewIntervalHours
  source: FrictionSettingSource
}

export interface FrictionReviewModelView {
  raw: string
  effective: FrictionReviewModelPair | null
  source: FrictionSettingSource
  error: string | null
}

export interface FrictionProjectReviewView {
  id: string
  name: string
  folderPath: string
  turnedOn: boolean
  interval: FrictionReviewIntervalView
  reviewer: FrictionReviewModelView
  fixer: FrictionReviewModelView
}

export interface FrictionReviewPatch {
  turnedOn?: boolean
  reviewIntervalHours?: number | null
  reviewerModel?: string | null
  fixerModel?: string | null
}

export interface FrictionProject {
  id: string
  name: string
  on: boolean
}

export interface FrictionMember {
  fingerprint: string
  title: string
  plain: string | null
  reports: number
}

export interface FrictionRepoActivity {
  projectId: string
  sessions: number
}

export interface FrictionTakenBy {
  sessionId: string
  title: string
  placement: string
  startedAt: string | null
}

export interface FrictionFixer {
  sessionId: string | null
  status: string
}

export interface FrictionCause {
  rootFingerprint: string
  title: string
  diagnosis: string | null
  members: FrictionMember[]
  reports: number
  minutesLost: number
  minutesLostWeek: number
  takenBy: FrictionTakenBy | null
  fixer: FrictionFixer | null
  projectOn: boolean
}

export interface FrictionInProgress {
  sessionId: string
  title: string
  role: string
  placement: string
  costUsd: number
  status: string
  tookOn: string
}

export type FrictionOutcomeResult =
  | 'landed-holding'
  | 'came-back'
  | 'did-not-land'
  | 'wont-fix'
  | 'marked-fixed'
  | 'unreadable'

export interface FrictionOutcome {
  rootFingerprint: string
  title: string
  result: FrictionOutcomeResult
  at: string
  prUrl: string | null
  sessionId: string | null
  markedBy: string | null
}

export interface FrictionSpend {
  todayUsd: number
  capUsd: number
  fixersToday: number
  fixersCap: number
}

export interface FrictionReview {
  lastAt: string | null
  nextAt: string | null
  lastFailed: boolean
}

export interface FrictionSnapshot {
  projects: FrictionProject[]
  causes: FrictionCause[]
  inProgress: FrictionInProgress[]
  outcomes: FrictionOutcome[]
  spend: FrictionSpend
  review: FrictionReview
}

export interface FrictionHostSettings {
  costCapUsd: number
  fixerDailyCap: number
  reviewIntervalHours: FrictionReviewIntervalValue
  reviewerModel: string
  fixerModel: string
}

export interface FrictionHostPatch {
  costCapUsd?: number
  fixerDailyCap?: number
  reviewIntervalHours?: FrictionReviewIntervalValue
  reviewerModel?: string
  fixerModel?: string
}

export interface FrictionProjectPatch {
  projectId: string
  patch: FrictionReviewPatch
}

export interface FrictionSettings {
  host: FrictionHostSettings
  projects: FrictionProjectReviewView[]
}

export interface FrictionSettingsPatch {
  host?: FrictionHostPatch
  projects?: FrictionProjectPatch[]
}

export interface FrictionSettingsResult {
  ok: true
  settings: FrictionSettings
}

export type FrictionCloseResult =
  | {
      ok: true
      rootFingerprint: string
      status: 'resolved' | 'wontfix'
      closedAt: string | null
      resolvedReports: number
      clusterReports: number
    }
  | {
      ok: false
      reason: 'no-reports' | 'unclaimed' | 'claimed-by-another-session' | 'wontfix-needs-evidence'
      claimedBySessionId?: string
    }

export type FrictionReopenResult =
  | {
      ok: true
      rootFingerprint: string
      reopened: true
      reopenedReports: number
      clusterReports: number
      releasedTakes: number
      closureAt: string
    }
  | { ok: true; rootFingerprint: string; reopened: false; alreadyOpen: true }
  | { ok: false; reason: 'stale'; rootFingerprint: string; closedAt: string }
  | { ok: false; reason: 'no-reports'; rootFingerprint: string }

export type FrictionTakeResult =
  | { ok: true; rootFingerprint: string; heldBySessionId: string; alreadyHeld: boolean }
  | { ok: false; reason: 'held'; heldBySessionId: string; rootFingerprint: string }
  | { ok: false; reason: 'closed'; rootFingerprint: string }
  | { ok: false; reason: 'no-reports'; rootFingerprint: string }
  | { ok: false; reason: 'no-session'; rootFingerprint: string }
  | { ok: false; reason: 'project-off'; rootFingerprint: string }

export type FrictionReleaseResult =
  | { ok: true; rootFingerprint: string; released: boolean }
  | { ok: false; reason: 'not-holder'; heldBySessionId: string; rootFingerprint: string }
  | { ok: false; reason: 'no-session'; rootFingerprint: string }
  | { ok: false; reason: 'project-off'; rootFingerprint: string }

export interface FrictionOpenSessionResult {
  ok: true
  sessionId: string
}

export type FrictionStartFixResult =
  | {
      outcome: 'started'
      fixId: string
      status: 'placed' | 'starting'
      sessionId: string | null
      spawnId: string | null
      placement: 'box' | 'local'
      duplicate: boolean
    }
  | {
      outcome: 'at-limit'
      reason: string
      fixersUsed?: number
      fixersCap?: number
      spentUsd?: number
      capUsd?: number
    }
  | { outcome: 'held'; reason: string; holderSessionId: string | null; fixId?: string }
  | { outcome: 'no-capacity'; reason: string; mayHaveStarted?: boolean }

export type FrictionTickOutcome =
  | 'dispatch'
  | 'awaiting-approval'
  | 'no-loop-row'
  | 'skip'
  | 'budget-exceeded'
  | 'busy-backoff'
  | 'kill-switch'
  | 'off'
  | 'failed'
  | 'cant-run-here'

export type FrictionTickRoute = 'standalone' | 'overseer' | 'overseer-busy' | 'none'

export interface FrictionTickBusy {
  kind: string
  retryAfterSeconds: number
  attempts: number
}

export interface FrictionTickOverseer {
  route: FrictionTickRoute
  sessionId: string | null
  fallbackReason: string | null
}

export interface FrictionRoundDecision {
  fingerprint: string
  decision: string
  reason: string
}

export interface FrictionProjectRoundResult {
  projectId: string
  projectName: string
  outcome: FrictionTickOutcome
  decision: string | null
  clusters: number
  picked: number
  burst: boolean
  runNumber: number
  decisions: FrictionRoundDecision[]
  reviewerSessionId: string | null
  overseer: FrictionTickOverseer | null
  busy: FrictionTickBusy | null
  failure: string | null
}

export interface FrictionReviewNowResult {
  outcome: FrictionTickOutcome
  decision: string | null
  projects: number
  rounds: FrictionProjectRoundResult[]
  failure: string | null
  busy: FrictionTickBusy | null
  overseer: FrictionTickOverseer | null
}

export interface PluginFriction {
  snapshot(input: { projectId: string | null }): Promise<FrictionSnapshot>
  startFix(input: { projectId: string; fingerprint: string }): Promise<FrictionStartFixResult>
  reviewNow(input: { projectId?: string | null }): Promise<FrictionReviewNowResult>
  markFixed(input: { projectId: string; rootFingerprint: string; note?: string }): Promise<FrictionCloseResult>
  markWontFix(input: { projectId: string; rootFingerprint: string; note?: string }): Promise<FrictionCloseResult>
  undo(input: { projectId: string; rootFingerprint: string; at?: string }): Promise<FrictionReopenResult>
  reopen(input: { projectId: string; rootFingerprint: string; at?: string }): Promise<FrictionReopenResult>
  repoActivity(): Promise<FrictionRepoActivity[]>
  take(input: { projectId: string; fingerprint: string; sessionId: string }): Promise<FrictionTakeResult>
  release(input: { projectId: string; fingerprint: string; sessionId: string }): Promise<FrictionReleaseResult>
  getSettings(): Promise<FrictionSettings>
  setSettings(input: FrictionSettingsPatch): Promise<FrictionSettingsResult>
  openSession(input: { sessionId: string }): Promise<FrictionOpenSessionResult>
}

export interface PluginApprovals {
  request(request: BridgeApprovalRequest): Promise<BridgeApprovalRaiseResult>
  status(request: { requestId: string }): Promise<BridgeApprovalStatusResult>
  cancel(request: { requestId: string }): Promise<BridgeApprovalCancelResult>
  pending(): Promise<{ decisions: BridgeApprovalDecision[] }>
  ack(request: { requestId: string }): Promise<{ requestId: string; acked: boolean }>
}

export interface PluginContext {
  pluginId: string
  pluginVersion: string
  /**
   * YOUR plugin's own data directory — `<userData>/plugins/<pluginId>/data`,
   * the same root `ctx.fs` is scoped to. Every plugin gets a different string.
   *
   * It is also the ONLY directory your backend may write to: the worker runs
   * under Node's `--permission` with its filesystem allow-set rooted here (plus
   * the system temp dir), so a direct `node:fs` write anywhere else fails with
   * `ERR_ACCESS_DENIED`. AMC creates this directory before your `activate()`
   * runs, so it always exists.
   *
   * Prefer plain RELATIVE paths with `ctx.fs` — `ctx.fs.readFile('x.json')`.
   * Reach for this field when you need the absolute location, e.g. to hand a
   * path to a library that does its own I/O.
   *
   * @remarks
   * Changed — see the `ctx.dataDir` entry in CHANGELOG.md. Previously this was
   * AMC's app-wide userData ROOT: the same string for every plugin, and NOT the
   * root `ctx.fs` used, so
   * `ctx.fs.readFile(path.join(ctx.dataDir, 'x.json'))` threw
   * `Path escapes the plugin data directory`. That call now resolves. If your
   * backend wrote to `join(ctx.dataDir, …)` with raw `node:fs`, it was writing
   * to the app-wide root and will now write inside your sandbox instead; the
   * old file is NOT migrated.
   */
  dataDir: string
  storage: PluginStorage
  secrets: PluginSecrets
  db: PluginDb
  settings: PluginSettings
  log: PluginLogger
  events: PluginEvents
  sessions: PluginSessions
  ai: PluginAi
  fs: PluginFs
  /** See {@link PluginExport}. Optional because an older Omniscio has none. */
  export?: PluginExport
  crm?: PluginCrm
  http: PluginHttp
  cron: PluginCron
  cli: PluginCli
  sidebar: PluginSidebar
  /** See {@link PluginTray}. Optional because an older Omniscio has none. */
  tray?: PluginTray
  /** See {@link PluginWindow}. Optional because an older Omniscio has none. */
  window?: PluginWindow
  /**
   * Updates this plugin's widgets from the backend — see {@link PluginBackendWidget}. Optional
   * because an older Omniscio has none: check for it rather than assuming it.
   */
  widget?: PluginBackendWidget
  toast: PluginToast
  inbox: PluginInbox
  approvals?: PluginApprovals
  /** Requires `notifications`. See {@link PluginNotifications}. */
  notifications?: PluginNotifications
  auth: PluginAuth
  recording: PluginRecording
  spend: PluginSpend
  /** Requires `performance.read`. Optional because an older Omniscio has none. */
  performance?: PluginPerformance
  credits?: PluginCredits
  marketing?: PluginMarketing
  /** Requires `publicPage`. Optional because an older Omniscio has none. See {@link PluginPublicPage}. */
  publicPage?: PluginPublicPage
  /** Requires `listingFill`. Optional because an older Omniscio has none. See {@link PluginListingFill}. */
  listingFill?: PluginListingFill
  email?: PluginEmail
  /** Requires `email.outbound`. Sends only through the dedicated mailbox the person connected. */
  outboundMail?: PluginOutboundMail
  /** Requires `sms.send`. See {@link PluginSms}. Optional so an older host still compiles. */
  sms?: PluginSms
  /** Connect social accounts and publish, schedule, delete or read metrics through the host door. Requires `channels.publish`. */
  channels?: PluginChannels
  /** Requires `encryption.read`. See {@link PluginEncryption}. Optional so an older host still compiles. */
  encryption?: PluginEncryption
  pickedItem?: PluginPickedItemNamespace
  /**
   * Your panel's request channel to this backend — see {@link PluginRpc}. Optional because
   * Omniscio before v0.1.92 has none: check for it rather than assuming it.
   */
  rpc?: PluginRpc
  /**
   * Feature detection — see {@link PluginHost}. Optional, and absent on every released
   * Omniscio so far: the backend `host` namespace exists only on unreleased host builds (the
   * webview's `Omniscio.host` has existed since v0.1.89). Read it as `ctx.host?.getCapabilities()`.
   */
  host?: PluginHost
  /**
   * Backend only. Requires `coreRead`. See {@link PluginCore}. Optional, like `rpc` and `host`,
   * so a `PluginContext` double written before the SDK typed it still compiles: check for it
   * (`if (!ctx.core) …`) rather than assuming it.
   */
  core?: PluginCore
  usage?: PluginUsage
  // NOTE: `tts`, `sessionHistory` and `firebase` are deliberately ABSENT.
  //
  // All three are real capabilities, but they live on the WEBVIEW bridge only —
  // the host builds its backend context without them, so `ctx.tts` was
  // `undefined` and `await ctx.tts.isAvailable()` threw
  // `TypeError: Cannot read properties of undefined` at activation rather than
  // producing a permission error. Their permission rows exist for worker-host
  // bookkeeping; a row is not a namespace.
  //
  // Reach them from your webview through `Omniscio.tts` / `Omniscio.sessionHistory`
  // / `Omniscio.firebase` (see ./bridge.ts), and bridge to your backend with
  // `ctx.events` if the result has to cross surfaces.
  /**
   * IMPLEMENTED BY THE HOST — see {@link WorkspaceApi}. Backend only.
   *
   * What still refuses is the SDK's own MOCKS, on purpose: the capability is
   * gated by a per-project runtime grant, native confirms and single-flight
   * limits that no in-memory double reproduces, so a green test against a fake
   * would predict nothing. Inject your own double and verify against a real
   * AMC build.
   *
   * (An earlier version of this comment said the host had not implemented it,
   * six days after the host shipped it. A wrong refusal is documentation that
   * sends people to build a workaround they do not need.)
   */
  workspace: WorkspaceApi
  process: PluginProcess
  /**
   * Requires `members.read`. See {@link PluginMembers}. Optional so a `PluginContext`
   * double written before the SDK typed it still compiles.
   */
  members?: PluginMembers
  /** Requires `handoff`. See {@link PluginHandoff}. Optional for the same reason as `members`. */
  handoff?: PluginHandoff
  image?: PluginImage
  ocr?: PluginOcr
  presence?: PluginPresence
  /** Requires `plugins.read`. See {@link PluginPlugins}. Optional for the same reason as `members`: a `PluginContext` double written before the SDK typed it still compiles. */
  plugins?: PluginPlugins
  overlayCards?: PluginOverlayCards
  quickClip?: PluginQuickClip
  sprintSignals?: PluginSprintSignals
  /** Backend only. Requires `channel`. See {@link PluginChannel}. Optional for the same reason as `members`. */
  channel?: PluginChannel
  /** Backend only. Requires `launch`. See {@link PluginLaunch}. Optional for the same reason as `members`. */
  launch?: PluginLaunch
  /** Backend only. Requires `mediaKeys`. See {@link PluginMedia}. Optional for the same reason as `members`. */
  media?: PluginMedia
  /** Backend only. Requires `musicFolders`. See {@link PluginMusicFolder}. Optional for the same reason as `members`. */
  musicFolder?: PluginMusicFolder
  /** Backend only. Requires `youtubeKeySetup`. See {@link PluginYouTube}. Optional for the same reason as `members`. */
  youtube?: PluginYouTube
  /** Backend only. Requires `network`. See {@link PluginHomeServers}. Optional for the same reason as `members`. */
  homeServers?: PluginHomeServers
  /** Requires `cardService`. See {@link PluginCardService}. Optional for the same reason as `members`. */
  cardService?: PluginCardService
  agentTools?: PluginAgentTools
  /** Backend only. Requires `print`. See {@link PluginPrint}. Optional for the same reason as `members`. */
  print?: PluginPrint
  /** Backend only. Requires `oauth`. See {@link PluginOAuth}. Optional for the same reason as `members`. */
  oauth?: PluginOAuth
  /**
   * Backend only. Present only in the worker started for an account add-on (a plugin whose manifest
   * declares `auth.accountAddon`), on the computer that runs it. See {@link PluginAccounts}.
   * Optional so a `PluginContext` double written before the SDK typed it still compiles.
   */
  accounts?: PluginAccounts
  /** Both surfaces, behind the `plugin-documents-io` flag. See {@link PluginDocuments}. Optional for the same reason as `members`. */
  documents?: PluginDocuments
  /** Requires `rss`. See {@link PluginRss}. Optional for the same reason as `members`. */
  rss?: PluginRss
  boards?: PluginBoards
  tasks?: PluginTasks
  /** Backend only. Requires `timeTracker.read`, and `timeTracker.write` for the two writes. */
  timeTracker?: PluginTimeTracker
  sessionControl?: PluginSessionControl
  vault?: PluginVault
  people?: PluginPeople
  calendar?: PluginCalendar
  teamChat?: PluginTeamChat
  /**
   * Requires `coaching-profile`. See {@link PluginCoachingProfile}. Optional so
   * a `PluginContext` double written before the SDK typed it still compiles.
   */
  coachingProfile?: PluginCoachingProfile
  appCloner?: PluginAppCloner
  friction?: PluginFriction
  /** Backend only. Requires `storageBackup.read`. See {@link PluginStorageBackup}. Optional for the same reason as `members`. */
  storageBackup?: PluginStorageBackup
  /**
   * Requires `brands`, and only a bundled studio is granted it. See {@link PluginBrands}.
   * Optional so a `PluginContext` double written before the SDK typed it still compiles.
   */
  brands?: PluginBrands
  /**
   * Requires `netlify`, and only a first-party plugin is granted it. The host owns the one
   * Netlify connection and its token; no call ever returns the token. See {@link PluginNetlify}.
   * Optional so a `PluginContext` double written before the SDK typed it still compiles.
   */
  netlify?: PluginNetlify
  /**
   * Backend only, and reserved to the bundled Ad Studio plugin. See {@link PluginAdCatalog}.
   * Optional so a `PluginContext` double written before the SDK typed it still compiles.
   */
  adCatalog?: PluginAdCatalog
  /**
   * Backend only, and reserved to the bundled Search Ads plugin. See {@link PluginAdsLedger}.
   * Optional so a `PluginContext` double written before the SDK typed it still compiles.
   */
  adsLedger?: PluginAdsLedger
  /**
   * Backend only. Requires `teamCloud`. See {@link PluginTeamCloud}. Optional, so a
   * `PluginContext` double written before the SDK typed it still compiles.
   */
  teamCloud?: PluginTeamCloud
  /** Requires `limits`. See {@link PluginLimits}. Optional for the same reason as `members`. */
  limits?: PluginLimits
  /** Requires `live`. Backend twin of `Omniscio.live` — see {@link BridgeLive}. Optional for the same reason as `members`. */
  live?: BridgeLive
  /**
   * Backend only. A plugin with a `floor` block in its manifest calls these for its own
   * floor. See {@link PluginFloor}. Optional: absent on an Omniscio that predates the floor door.
   */
  floor?: PluginFloor
  /** Backend only. Redeem a single-use proof from this floor. See {@link PluginPin}. Optional for the same reason as `floor`. */
  pin?: PluginPin
}
