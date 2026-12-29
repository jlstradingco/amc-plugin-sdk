import type { PluginCategory, PluginPermission, RequirableCapability, SidebarGroupId, SidebarWidgetKind, WidgetFaceName } from '../generated/sdk-facts.js'
import type { BridgeAppReadName } from './bridge.js'

export type { PluginCategory, PluginPermission }

export type PluginLicenseType = 'free'

/** `'dev'` is a Developer-Mode load-unpacked folder — a real host source the SDK
 *  omitted, so a consumer switching on this union hit an unhandled variant. */
export type PluginSource = 'builtin' | 'marketplace' | 'dev'

export type PluginCollectionColumnType = 'text' | 'integer' | 'real' | 'json'

export interface PluginCollectionSchema {
  columns: Record<string, PluginCollectionColumnType>
  /** Single-column, non-unique indexes. The host emits `idx_<table>_<column>` for each. */
  indexes?: string[]
  /**
   * Composite-UNIQUE tuples: each inner array is a set of columns that together
   * must be unique. The host emits `CREATE UNIQUE INDEX IF NOT EXISTS
   * uidx_<table>_<col1>_<col2>` per tuple, de-duplicating existing rows
   * (keep-latest) the first time it creates one.
   *
   * This is not decoration: `ctx.db.upsert()` performs an
   * `INSERT ... ON CONFLICT (<tuple>) DO UPDATE`, so a tuple declared here is
   * what makes that call atomic. An upsert against an undeclared tuple raises a
   * SQLite error rather than silently inserting a duplicate.
   */
  uniqueIndexes?: string[][]
  /**
   * Declared columns the control-server write routes refuse with a 403, even on an
   * `agentWritable` table, so only your own backend and panel can set them. Up to 64,
   * each one a column declared in `columns`. A table whose every column is listed is
   * append-only from outside: DELETE is refused too.
   */
  cliReadOnlyColumns?: string[]
  /**
   * How far the control-server `/plugins/:id/db/:collection` routes reach into this table:
   * `'none'` refuses every route, `'read'` allows reads only, `'read-write'` allows both. Absent
   * means `'read-write'`, which is how every manifest shipped before this key behaves, so a
   * table the control server must never touch has to say `'none'` out loud. A misspelling is
   * refused rather than read as absent. `agentWritable` and `agentReadable` still narrow it.
   */
  cliAccess?: 'none' | 'read' | 'read-write'
  /**
   * Opt this table IN to writes from Omniscio's local control server — the
   * `POST` / `PATCH` / `DELETE /plugins/:id/db/:collection` routes every AI agent
   * session on the computer can reach. Absent or `false` (the default), the host
   * refuses every such write with a 403 for every key, so an agent cannot insert,
   * edit or re-arm your rows. Your own backend and panel still write normally.
   *
   * Set it only on plain data an agent may freely edit, never on a table your
   * plugin acts on (a command queue, a job list, a rule it runs).
   *
   * Hosts that predate the plugin-table fence strip the key and keep the old open
   * door, so never rely on it for safety there — see the command channel guide.
   * Mirrors the host's `PluginCollectionSchema.agentWritable`
   * (plugin-command-trust-contract.md).
   */
  agentWritable?: boolean
  /**
   * Keep this table's rows away from the AI agents running on the person's
   * computer. `false` makes the host refuse `GET /plugins/:id/db/<table>` and the
   * single-row read with a 403 for every caller but the person's own install-wide
   * key — and, because a write answers with the row it wrote, it refuses outside
   * writes too. Absent or `true` (the default) leaves reads open, as they have
   * always been. Your own backend and panel read normally either way.
   *
   * Use it for rows that are not the person's to share with every agent: access
   * tokens, AI session ids, private notes and drafts.
   *
   * This is the one manifest key whose stripped form fails OPEN: a host that
   * predates it drops the key and serves the rows to agents anyway, so never rely
   * on it for safety on an older host. Mirrors the host's
   * `PluginCollectionSchema.agentReadable` (plugin-command-trust-contract.md).
   */
  agentReadable?: boolean
  /**
   * A written reason why this table is safe even though `amc-plugin validate`
   * flags it as a command table (an instruction column, an argument column and a
   * status column). 20 to 500 characters. The CLI's ship check and marketplace
   * review read it; the host strips it. A waiver never covers an `agentWritable`
   * table.
   */
  commandTableWaiver?: string
}

/**
 * One operation inside a declared migration.
 *
 * **These names are the host's, exactly.** `remove_column` and `remove_index`
 * were SDK-only fictions the host has never accepted — they trace to a stale
 * design plan, and the shipped host renamed `remove_index` to `drop_index` and
 * dropped `remove_column` entirely.
 *
 * See {@link PluginMigration} for the much larger caveat: none of this runs.
 */
export interface PluginMigrationOperation {
  type: 'add_column' | 'add_index' | 'drop_index'
  collection: string
  /**
   * Required for EVERY operation type, including the index ops — the host
   * schema has no `.optional()` on it, so an index operation identifies its
   * index solely by a single column. There is no `index` / `indexName` field.
   */
  column: string
  columnType?: PluginCollectionColumnType
  /** `z.union([z.string(), z.number()])` host-side — `plugin-manifest-validator.ts:193-219`. */
  default?: string | number
}

/**
 * A declared schema migration.
 *
 * > **The host never executes these.** They are parsed, type-checked, retained
 * > on the plugin's registry entry — and then read by nothing. There is no
 * > migration runner, no applied-migrations ledger, and no code path that can
 * > drop a plugin column or index.
 *
 * What actually evolves your schema is an automatic **ADD COLUMN sweep**: when
 * your plugin's version increases, the host diffs `storage.collections` against
 * the live table and adds any missing columns. So a new column appears if you
 * declare it in `storage.collections` and bump your version — whether or not
 * you write a migration here. Renames and drops are not possible through any
 * host path.
 *
 * Declaring migrations remains harmless and validates, so existing manifests
 * keep working; just do not expect them to do anything.
 */
export interface PluginMigration {
  version: string
  operations: PluginMigrationOperation[]
}

export interface PluginSuggestedPromptQuestion {
  id: string
  question: string
  default?: string
}

/** One tappable prompt under a plugin's session list. The host renders at most four. */
export interface PluginSuggestedPrompt {
  label: string
  prompt: string
  message?: string
  startLabel?: string
  ask?: PluginSuggestedPromptQuestion[]
}

/**
 * One named command slot. The plugin declares slots; the USER binds a base
 * command per (project, package); the host appends these args and spawns with
 * `shell: false`.
 *
 * `args` is deliberately **manifest-static** — there is no runtime `{args}`
 * placeholder. That is what makes every flag the plugin can ever pass visible
 * at marketplace review, and it is why command injection is closed by
 * construction: there is no plugin-supplied string to inject into.
 *
 * Placeholders are substituted host-side, single-pass, into an argv ARRAY —
 * never concatenated into a shell string. A list-valued variable expands to N
 * argv entries, or zero when the list is empty. `{reporter}` and
 * `{reporterConfig}` are host-reserved and host-minted; `{outFile}` is reserved
 * too and does NOT belong in `args` at all — the results path travels to the
 * child as an environment variable so it never appears in argv.
 *
 * The SDK does not police placeholder names: the host is the enforcement point
 * and has no such rule yet, so validating one here would invent policy.
 */
export interface PluginWorkspaceCommandSlot {
  name: string
  args: string[]
}

/**
 * How the user's command bindings are keyed.
 *
 * A single-member union on purpose — `'package'` is the only granularity the
 * capability spec defines, and the binding table is keyed
 * `(plugin_id, project_id, package_path)` to match. Adding a member later is
 * additive and non-breaking; inventing one now would not be.
 */
export interface PluginWorkspaceBinding {
  granularity: 'package'
}

export interface PluginUiAnchor {
  id: string
  label: string
  description: string
  kind:
    | 'button'
    | 'link'
    | 'input'
    | 'toggle'
    | 'tab'
    | 'menuitem'
    | 'row'
    | 'region'
    | 'composite'
    | 'dialog'
    | 'panel'
    | 'display'
    | 'select'
    | 'form'
  when?: string
}

export interface PluginDeepLinkParam {
  name: string
  description: string
  required?: boolean
}

export interface PluginDeepLink {
  id: string
  label: string
  description: string
  path: string
  params?: PluginDeepLinkParam[]
  mobile?: boolean
  example?: string
}

/**
 * Manifest declaration for the `ctx.workspace` capability.
 *
 * > **The host never reads this.** `ctx.workspace` shipped, but WITHOUT a
 * > manifest surface: there is no `workspace` key in the host's manifest schema,
 * > and `commandSlots` / `binding` appear nowhere in the host at all. Zod strips
 * > unknown keys, so this block is silently discarded at parse time.
 *
 * The host chose a different mechanism than the one these types were
 * transcribed from. `ctx.workspace.run({ scope, command, args })` takes the
 * command and argv from the plugin DIRECTLY at call time — there are no
 * manifest-static command slots to declare, and no binding table. Injection is
 * closed by `shell: false`, a filtered PATH and a native confirm instead.
 *
 * Retained only so existing manifests keep validating.
 */
export interface PluginWorkspace {
  binding?: PluginWorkspaceBinding
  commandSlots?: PluginWorkspaceCommandSlot[]
}

export interface PluginSettingOption {
  value: string
  label: string
}

export interface PluginSettingDefinition {
  key: string
  label: string
  description?: string
  type: 'toggle' | 'select' | 'text' | 'number' | 'password'
  options?: PluginSettingOption[]
  optionsSource?: 'ai-engines'
  default: unknown
  min?: number
  max?: number
  /**
   * Let a control-server write (`PATCH /plugins/:id/settings`) change this setting
   * at once. Absent or `false` (the default), such a write waits for the person's
   * approval card; a `password` setting is refused outright either way. The
   * in-app settings screen is unaffected. Hosts that predate the plugin-table
   * fence strip the key. Mirrors the host's `PluginSettingDefinition.agentWritable`.
   */
  agentWritable?: boolean
  /**
   * Keep this setting off unless the person turns it on in the plugin's own screens. A write from
   * an outside door (the control server) that would change it from off to on is refused with a
   * plain-language message; a write that leaves it off, or turns it off, still applies. A `toggle`
   * counts as on for any value other than `false`; every other type counts as on once its value
   * differs from `default`. Mirrors the host's `PluginSettingDefinition.offOnly`.
   */
  offOnly?: boolean
}

/**
 * The plugins this one hands off to, takes hand-offs from, and answers reads for. A hand-off needs
 * BOTH sides to name each other: the sender lists `{ to, kind }` under `sends` and the receiver
 * lists `{ from, kind }` under `accepts`; a read needs the provider to list `{ to, read }` under
 * `answers`. Kinds are `idea`, `file`, `book-extract`, `flashcards-pack`, `social-draft`,
 * `media-offer` and `records`; reads are `trends`, `accounts` and `children`. At most 20 rows in
 * each list, no row twice. Needs the `handoff` permission.
 */
/** Every kind one plugin may pass to another through `handoff.open`. */
export type PluginHandoffKind =
  | 'idea'
  | 'file'
  | 'book-extract'
  | 'flashcards-pack'
  | 'social-draft'
  | 'media-offer'
  | 'records'

export interface PluginHandoffs {
  sends?: Array<{ to: string; kind: PluginHandoffKind }>
  accepts?: Array<{ from: string; kind: PluginHandoffKind }>
  answers?: Array<{ to: string; read: 'trends' | 'accounts' | 'children' }>
}

export interface PluginLinkClaim {
  /** The site's domain, at least two labels (`example.com`), at most 253 characters. */
  host: string
  /**
   * The path on that site this plugin claims, always starting with `/` and carrying at least
   * one literal segment, so a claim can never cover a whole site. `{placeholder}` segments
   * stand for values the host fills in (`/mail/{threadId}`).
   */
  path: string
}

export interface PluginFloor {
  entryPoint: string
  rpcAllow: string[]
  signIn: string
  signOut: string
  openBeforeSignIn: string[]
  personalDetails?: string[]
  methodLimits?: Record<string, number>
  pictureHosts?: string[]
}

export interface PluginCliEndpoint {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  path: string
  /** Optional host-side, though worth writing — it is what a caller sees. */
  description?: string
  auth?: boolean
  /**
   * Marks a destructive endpoint the host must gate behind a human inbox
   * approval before dispatching it. The SDK had no type for this, so an author
   * could not mark an endpoint destructive even though the host honours it.
   */
  requiresConfirmation?: boolean
  safe?: boolean
  dryRunPreview?: boolean
  preview?: 'two-step' | 'card'
  previewPath?: string
  callerMayRunPath?: string
  /**
   * Keep this action's answers away from the AI agents running on the person's computer. `false`
   * makes the host refuse the call with a 403 (`PLUGIN_CLI_NOT_AGENT_READABLE`) to every caller
   * but the person's own install-wide key, so a control-server request from an agent session never
   * reaches your handler. Absent or `true` (the default) leaves the action open, as it has always
   * been. The person and your own panel reach it normally either way.
   *
   * Use it for an action that returns what a table marked `agentReadable: false` holds, or other
   * data that is not the person's to hand to every agent.
   *
   * Like the table key, this one fails OPEN on a host that predates it: the key is stripped and
   * the action is served to agents anyway. Mirrors the host's
   * `PluginCliEndpoint.agentReadable` (plugin-command-trust-contract.md).
   */
  agentReadable?: boolean
  /**
   * Names the inbox-approval class the host asks about before it dispatches this endpoint, so a
   * destructive action is confirmed in the person's own words. Mirrors the host's
   * `cli.endpoints[].askFirst` (`plugin-manifest-schema.ts`).
   */
  askFirst?: 'send' | 'publish' | 'delete' | 'book' | 'merge' | 'spend'
  /**
   * Marks this endpoint as the host's plugin intake. The host holds the secret link token and
   * forwards accepted calls here; `emailTag` also gives the person a `<handle>+<tag>` email address
   * that reaches this endpoint.
   */
  intake?: {
    emailTag?: string
  }
}

/**
 * One declared cron job.
 *
 * > **The host never reads this.** There is no `cron` key anywhere in the host's
 * > manifest schema or its `PluginManifest`, and zod strips unknown keys, so a
 * > declared `cron` block is silently discarded at parse time and reaches
 * > nothing. It validates, it packages, and then it does not exist.
 *
 * Cron is a RUNTIME capability: register jobs from your backend with
 * `ctx.cron.register(id, schedule, handler)` and declare the `cron` permission.
 * That path works. This block is retained only so existing manifests keep
 * validating.
 */
export interface PluginCronDefinition {
  id: string
  label: string
  schedule: string
  description: string
  approvalRequired: boolean
}

/**
 * Optional support/homepage links shown on the marketplace detail page's
 * Support tab. Every value must be an http:// or https:// URL — the host
 * opens them with `shell.openExternal`.
 */
export interface PluginSupportLinks {
  homepage?: string
  support?: string
  privacy?: string
  contact?: string
  repository?: string
}

/** One entry in a plugin manifest's `help` list. */
export interface PluginHelpLink {
  title: string
  url: string
}

/** The articles and videos a plugin offers in the app's Help drawer. */
export interface PluginHelp {
  articles?: PluginHelpLink[]
  videos?: PluginHelpLink[]
}

/**
 * One widget a plugin offers for the widget sidebar, declared in `ui.widgets`.
 * The user adds it from the sidebar's Add picker, under your plugin's name.
 */
export interface PluginManifestWidget {
  /** Unique in the plugin: lowercase letters, digits and hyphens, up to 32 characters. Pass it to `widget.set(spec, { widgetId })`. */
  id: string
  /** The name the picker and the widget's frame show, 1 to 60 characters. */
  title: string
  /**
   * `'tile'` draws the data you send with `widget.set`. `'panel'` shows your
   * plugin's own panel page inside the widget, with exactly your plugin's
   * permissions.
   */
  kind: SidebarWidgetKind
  /** The size it starts at, in the sidebar's own cells: `w` 1 to 6 wide, `h` 1 to 6 tall. Wins over `defaultSize`. Give this or `defaultSize`. Omniscio builds older than the one that added it refuse to install a manifest that uses it. */
  cells?: { w: number; h: number }
  /** The older size: `w` 1 to 6 counted in quarters of the sidebar's width (1, 2 and 3 are 2, 3 and 5 cells; 4 and up the full 6), `h` 1 to 40 cells tall, shown at most 6. Ignored when `cells` is given. */
  defaultSize?: { w: number; h: number }
  /** For a tile, the shapes it may send. A panel declares none. */
  faces?: WidgetFaceName[]
}

/** The states a document record moves through, fixed by the kernel. */
export type PluginBusinessCommitmentState = 'draft' | 'issued' | 'posted' | 'reversed' | 'voided'

/** How much a command is trusted: `protected` always passes the kernel's person-only seam. */
export type PluginBusinessRiskClass = 'reversible' | 'posting' | 'protected'

export type PluginBusinessSchedule = 'daily' | 'weekly' | 'monthly'

/** One record type a business module declares. A `document` declares its commitment lifecycle. */
export interface PluginBusinessCompleteReads {
  /** The command that produces this record's derived content. */
  command: string
  /** The record types whose complete rows this record is derived from. */
  types: string[]
}

/** Which records of a type are private, and which people may still read them in lists. */
export interface PluginBusinessPrivateRecords {
  /** The yes-or-no field that makes a record private. */
  flag?: string
  /** The field listing the people who may read a private record. */
  readers?: string
  /** The record whose privacy this one takes: the type, the field that names it, and whether by number or by record id. */
  follows?: { type: string; field: string; by: 'number' | 'record' }
}

export interface PluginBusinessWorkflow {
  field: string
  initial_state: string
  transitions: Record<string, string[]>
  terminal_states: string[]
  conditions?: Record<string, Record<string, unknown>>
}

export interface PluginBusinessType {
  /** The id other manifests use to reference this type, such as `sales.invoice`; defaults to `<namespace>.<key>`. A `custom.`, `biz.` or `fin.` prefix is reserved. */
  id?: string
  kind: 'master' | 'document'
  version: string
  commitment?: PluginBusinessCommitmentState[]
  /** The contracts this type implements, each `<id>@<major>` such as `sales.document@1`; a later version may add one and never drops one. */
  implements?: string[]
  /** Opt-in reads declaration for a record type derived from whole-company inputs. */
  completeReads?: PluginBusinessCompleteReads
  /** Opt-in rule that hides private records of this type from readers it does not name. */
  privateRecords?: PluginBusinessPrivateRecords
  workflow?: PluginBusinessWorkflow
  /** Opt-in declaration that only the module's own command-gated queries read this type's rows. */
  ownQueriesOnly?: boolean
  fields?: Record<string, PluginBusinessField>
}

/** Who may see a declared business field: everyone, or only callers holding the field's disclosure. */
export type PluginBusinessFieldVisibility = 'public' | 'masked'

/** How much of a declared business field a disclosure-capable caller may see: none, a summary, or the whole value. */
export type PluginBusinessDisclosureClass = 'none' | 'summary' | 'full'

export interface PluginBusinessFieldRules {
  min?: string | number
  max?: string | number
  max_length?: number
  max_items?: number
  pattern?: string
  unique?: boolean
  indexed?: true
  scan_code?: boolean
}

export interface PluginBusinessFieldOption {
  label?: string
  color?: 'gray' | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'indigo' | 'purple' | 'pink'
  done?: boolean
}

/** One field a business record type declares, with how it is shown and what may be disclosed. */
export interface PluginBusinessField {
  visibility: PluginBusinessFieldVisibility
  disclosure: PluginBusinessDisclosureClass
  kind?: string
  values?: string[]
  options?: Record<string, PluginBusinessFieldOption>
  rules?: PluginBusinessFieldRules
  target?: string
}

export type PluginBusinessParamKind =
  | 'text'
  | 'long_text'
  | 'integer'
  | 'decimal'
  | 'money'
  | 'quantity'
  | 'date'
  | 'datetime'
  | 'boolean'
  | 'enum'
  | 'reference'
  | 'text_list'
  | 'reference_list'
  | 'url'
  | 'email'
  | 'phone'
  | 'rating'
  | 'progress'
  | 'date_range'
  | 'checklist'
  | 'location'
  | 'person'
  | 'person_list'
  | 'files'
  | 'list'
  | 'object'

export type PluginBusinessParamSpec = {
  name: string
  kind: PluginBusinessParamKind
  required: boolean
  note?: string
}

/** One named command, keyed as `<type>.<verb>` in the manifest. */
export interface PluginBusinessCommand {
  version: string
  risk: PluginBusinessRiskClass
  summary?: string
  params?: PluginBusinessParamSpec[]
  from?: PluginBusinessCommitmentState
  to?: PluginBusinessCommitmentState
  schedule?: PluginBusinessSchedule
  idempotencyKey?: string
  target?: PluginBusinessCommandTarget
}

export interface PluginBusinessCommandTarget {
  param: string
  type?: string
}

/** One event the module publishes, and the version of its payload. */
export interface PluginBusinessEvent {
  version: string
  detail?: string[]
}

/** One reaction the module declares: who handles a topic, and the effect it runs. */
export interface PluginBusinessReaction {
  subscriber: string
  topic: string
  effect: string
  filter?: Record<string, unknown>
  childCommands?: string[]
}

export interface PluginBusinessScheduledReaction {
  key: string
  command: string
  intervalMinutes: number
  types?: string[]
}

export interface PluginBusinessRuleFact {
  command: string
  fact: string
  kind: 'boolean'
  read: string
  hold: true
}

/**
 * The live surface this plugin contributes, so a shared board, document or canvas of
 * yours can be opened from an invite link (`omniscio://live/<plugin id>/<room id>`).
 * `version` and `codecVersion` are both `1`. `presence` says what the surface shares:
 * `point`, `selection` or `none`. `ensureMethod` is the plugin backend method the app
 * calls to create the joined item, and `openPathTemplate` is the route it opens it on.
 */
export interface PluginLiveSurface {
  version: 1
  nounKey?: string
  defaultNoun: string
  labelKey?: string
  defaultLabel: string
  codecVersion: 1
  presence: 'point' | 'selection' | 'none'
  ensureMethod: string
  openPathTemplate: string
}

export interface PluginApprovalImpact {
  reversible: boolean
  spendsMoney: boolean
  leavesThisComputer: boolean
  riskLevel: 'low' | 'medium' | 'high'
}

export interface PluginApprovalOperation {
  id: string
  title: string
  summary: string
  targetLabel: string
  effect?: string
  declineOutcome?: string
  undoLimits?: string
  riskReason?: string
  recommendation?: string
  whyNow?: string
  impact?: PluginApprovalImpact
}

export interface PluginManifest {
  plugin: {
    id: string
    name: string
    version: string
    author: string
    description: string
    icon: string
    category: PluginCategory
    sidebarGroup?: SidebarGroupId
    license: { type: PluginLicenseType }
    minAppVersion?: string
    // Free-form discoverability keywords. Folded into the marketplace's text
    // search and rendered as chips on the plugin card. Bounded by the validator
    // (up to 10 tags, 30 chars each) so a manifest can't flood search or the UI.
    tags?: string[]
    agentLabel?: string
    /**
     * Gallery images for the marketplace detail page: up to 8 developer-hosted
     * `http:`/`https:` URLs of at most 2048 characters each. Anything else fails
     * validation. Mirrors the host validator bounds (plugin-manifest-validator.ts
     * PLUGIN_SCREENSHOTS_MAX / PLUGIN_SCREENSHOT_URL_MAX).
     */
    screenshots?: string[]
    /**
     * Support/homepage links rendered on the marketplace detail page's Support
     * tab. Every value must be an `http:`/`https:` URL — see {@link PluginSupportLinks}.
     */
    links?: PluginSupportLinks
    /**
     * Show and enable this plugin only while the signed-in user's active Omniscio
     * workspace is this organization id: letters, digits, `_` and `-`, up to 128
     * characters. A visibility gate, not a security boundary, so lock any data the
     * plugin reads on your own server.
     */
    requiresOrganization?: string
    requiresCapability?: RequirableCapability
    /**
     * Operating systems this plugin runs on. Absent means every platform; an
     * empty list fails validation. Mirrors the host validator's enum in
     * `src/shared/plugin-manifest-schema.ts`.
     */
    platforms?: Array<'win32' | 'darwin' | 'linux'>
  }
  settings: PluginSettingDefinition[]
  storage: {
    collections: Record<string, PluginCollectionSchema>
    /**
     * Opt the plugin's key-value store IN to control-server writes. Absent or `false`,
     * every outside PUT or DELETE is refused with a 403.
     */
    kv?: {
      agentWritable?: boolean
      /**
       * Keep the WHOLE key-value store away from AI agents. `false` makes the host refuse
       * `GET /plugins/:id/kv` and the single-key read with a 403
       * (`PLUGIN_KV_NOT_AGENT_READABLE`) to every caller but the person's own install-wide
       * key. Absent or `true` (the default) leaves reads open. Your own backend and panel
       * read normally either way.
       */
      agentReadable?: boolean
      /**
       * Keys (or `prefix*` entries) to keep away from AI agents when the store as a whole
       * stays readable. A hidden key is refused on the single-key read and left out of the
       * list. Up to 64 entries, each 1 to 256 characters; a trailing `*` matches a prefix.
       *
       * Use it for the keys a plugin keeps the person's credentials or drafts under.
       */
      agentHidden?: string[]
    }
    /**
     * Declare that the plugin keeps files in its own files folder — the folder its `fs` calls
     * read and write. Omniscio then includes that folder in the person's backups and puts it
     * back in a restore. Absent or `false`, the folder is not carried.
     */
    files?: boolean
    offComputerCopySetting?: string
  }
  /**
   * Kept optional here even though the host requires the block, so this SDK
   * keeps accepting the backend-only manifests it has always accepted. That is
   * a deliberate SDK-is-looser gap: it can let `amc-plugin validate` pass
   * something the host rejects, but it can never block a legal manifest.
   */
  ui?: {
    /** Optional, matching the host — a `ui` block is useful for its side effects alone. */
    entryPoint?: string
    sidebar?: {
      title: string
      /** Short name for the column's list tab (`[tabLabel | Sessions]`), 1 to 40 characters. The sidebar title stays in the rail and elsewhere. Defaults to `title`. */
      tabLabel?: string
      icon: string
      newItem?: boolean
      /**
       * `true` makes the column's gear ask your plugin to open its OWN settings screen
       * (the `openSettings` command) instead of Omniscio's settings window for it. This is
       * not `settingsPanel`, which is the screen Settings > Plugins opens.
       */
      gearOpensPluginSettings?: boolean
      /** `true` adds a search field under the header that filters the list by item title. */
      search?: boolean
      /**
       * `true` lets the person drag your rows into their own order, and move one with
       * Alt+ArrowUp / Alt+ArrowDown while it has focus. Only rows that are not `pinned` move;
       * pinned rows stay at the top. Each move sends your panel the `reorderItems` command
       * with `{ itemIds }`: the new order of every row that is not pinned.
       */
      reorderable?: boolean
      /**
       * Viewer tabs drawn under the header. The host always prepends an implicit `All` tab and
       * shows only rows whose `views` include the picked view id. Up to 8 views, each with an
       * id and label of 1 to 40 characters.
       */
      views?: Array<{ id: string; label: string }>
      /** `true` adds a Filter menu that narrows the rows by the tag each row carries. */
      filterable?: boolean
      /** `true` adds a Sort menu with Default order, Title A–Z and Title Z–A. */
      sortable?: boolean
    }
    /** A separate always-on-top window. The host opens it on enable. */
    overlay?: { entryPoint: string }
    /**
     * The plugin's own settings screen, opened from a "Settings" button on its
     * card in Settings -> Plugins. Additive: the `settings` array still renders.
     */
    settingsPanel?: { entryPoint: string }
    settingsSearch?: Array<{
      label: string
      description?: string
      keywords?: string[]
      route: string
    }>
    /**
     * Show this plugin's saved records in Ctrl+K under a tab named after the plugin. The host
     * searches only the declared collection and every named field must be a declared column.
     */
    search?: {
      collection: string
      titleField: string
      snippetField: string
      dateField: string
      sourceField: string
    }
    /**
     * The page shown in the popover that opens when the user clicks the plugin's
     * titlebar widget (a 320x256 frame). Requires the `chrome.widget` permission
     * to have any effect; without it, clicking the widget opens the plugin's own
     * sidebar panel instead. Must be a plugin-relative path — no URL, no leading
     * `/`, no drive letter, no `..` segment.
     */
    widget?: { entryPoint: string }
    /**
     * The widgets this plugin offers for the widget sidebar, 1 to 8. Without it
     * the plugin offers one tile named after the plugin. Cannot be combined
     * with `widget`. See {@link PluginManifestWidget}.
     */
    widgets?: PluginManifestWidget[]
    /**
     * Pop-out surfaces the plugin may open in their own OS window, keyed by the
     * name it passes to `window.open(key)`. At most 4; keys are lowercase
     * letters, digits and hyphens (up to 40 characters); width and height are
     * 200-10000 px. Set `alwaysOnTop` to true to open the window above other
     * windows; it defaults to false. At most one window may set `floating` to
     * true (first-party plugins only): a frameless, always-on-top page that
     * never takes focus when it opens. Omniscio asks Windows to leave it out
     * of screen captures, best effort only: Remote Desktop viewers still see
     * the window, Windows 10 before version 2004 shows it as a black box, its
     * title and what accessibility readers read are not covered, macOS screen
     * capture can still record it and Linux has no capture exclusion. Do not
     * decide to show private content because the window is floating. Omniscio
     * does not ask for the window on every macOS Space. On Windows it may
     * appear on every virtual desktop. A window opened or moved while you are
     * presenting can appear on the shared screen.
     */
    windows?: Record<string, { entryPoint: string; title?: string; width?: number; height?: number; alwaysOnTop?: boolean; floating?: boolean }>
    /**
     * A small window beside the system tray, opened by the plugin's own code with
     * `tray.openPopup()` and closed again on blur or Escape. `entryPoint` must be
     * plugin-relative; `width` and `height` are 200-900 px (360x440 by default)
     * and `title` is up to 120 characters. The host never reads what the page shows.
     */
    trayPopup?: { entryPoint: string; title?: string; width?: number; height?: number }
    /** Hide AMC's project panel while this plugin's view is open, for a plugin that owns the full width. */
    hideProjectPanel?: boolean
    /**
     * The SIBLING opt-out, for the other owner of the same column. Set it
     * ALONGSIDE `hideProjectPanel` when your plugin owns its full width:
     * declining either one alone just hands the pane to the other surface, so
     * "full width" is these two booleans together, not one flag.
     */
    hideSessionsPane?: boolean
    /**
     * Draw this plugin's main panel with a panel that ships inside the app instead of an
     * `entryPoint` page. Only a plugin that ships with the app may use it, and only for its own
     * id: the values are the ids of the plugins that ship inside the app, so an outside author
     * leaves it out. It cannot be combined with `entryPoint`.
     */
    nativePanel?: 'workspace-hub' | 'performance' | 'social-hub'
    /**
     * How the plugin opens. `'popup'` floats it over the current screen in a small
     * surface and lets users pin it to the top bar; `'full'` takes over the main
     * view. Leave it out for `'full'`, which is how plugins have always opened.
     */
    presentation?: 'popup' | 'full'
    /**
     * Set to `true` when the screen answers the host's `media-pause` command (sent through
     * `commands.onCommand`). The sidebar's what's-playing card then shows a Pause button while the
     * screen is making sound; without it the card shows only the title.
     */
    mediaControls?: boolean
    /**
     * `'canvas'` folds Omniscio's plugin column to a slim 48 px rail while your page is open, so a
     * canvas tool gets the screen; Items and Sessions stay one click away on the rail and the person
     * can expand the column again. Other plugins keep the full column.
     */
    layout?: 'canvas'
    /** Customises the session list AMC renders for this plugin's own virtual project. */
    sessions?: {
      ownSwitch?: boolean
      /**
       * Extra context appended to the host's built-in primer for every session
       * on this plugin's project. Supports single-pass `{{placeholder}}`
       * substitution — `date`, `projectName`, `sessionName`, `workDir` and
       * `pluginName` are always available.
       *
       * A whitespace-only template is treated as absent rather than rejected.
       */
      contextTemplate?: string
      /** Heading above the plugin's session list. Defaults to the plugin's name. */
      label?: string
      /** Defaults to true host-side. */
      showDivider?: boolean
      /**
       * Add this plugin's standing context to sessions in the user's REAL projects that
       * it holds a workspace grant for. The host calls the plugin's `GET context` CLI
       * action, which must be declared as a plain read or `safe`; a block over 5000
       * characters, or one slower than 1.5 seconds, is dropped.
       */
      realProjectContext?: boolean
      perContext?: boolean
      lockDown?: boolean
      chatPlacement?: 'replace' | 'beside'
      /** Show this plugin's chats in a right-hand Sessions panel it opens with `host.setSurfaceTab`. */
      sidePanel?: boolean
      placement?: 'plugin-rail'
      noContextText?: string
      suggestedPrompts?: PluginSuggestedPrompt[]
    }
  }
  keybindings?: {
    shortcut: string
    commandId: string
    label: string
  }[]
  process?: {
    allowedCommands?: string[]
    pinnedPrograms?: {
      name: string
      path: string
      sha256: string
      folder?: 'data' | 'install'
      platform?: 'win32' | 'darwin' | 'linux'
      /**
       * `'marketplace'` marks a program the marketplace installs outside the plugin folder. Its
       * `path` is then a bare file name, and `folder` must be left out.
       */
      source?: 'marketplace'
      /** Extra files the program needs beside it, each pinned by its own `sha256`. 1 to 10 entries. */
      companions?: {
        path: string
        sha256: string
      }[]
    }[]
  }
  /**
   * The Omniscio plugin-SDK contract this plugin needs — not the version of
   * this package. Write it bare (`"2.0.0"`): the host reads a bare version as a
   * minimum, "this contract or newer", while a caret range such as `"^3.0.0"`
   * is "this major only" and gets the plugin marked incompatible and hidden
   * whenever the host's contract major differs.
   *
   * Optional, matching the host — an absent `sdkVersion` is read as "a v1
   * in-process plugin", which is why four of the host's own builtins ship
   * without one. This was required here and rejected them.
   */
  sdkVersion?: string
  backend?: {
    entryPoint: string
    /**
     * When the host starts this backend's worker. `'boot'` (the default) forks it with the
     * app; `'on-demand'` starts it on the first call the plugin receives and lets it rest
     * again after a long idle period, so a plugin nothing asks for costs no process.
     */
    activation?: 'boot' | 'on-demand'
    resourceLimits?: {
      memoryMb?: number
    }
    /**
     * Deadlines, in milliseconds, for each backend hook and for one CLI dispatch. Each
     * must be a positive integer; the host clamps it to 1,000-60,000, and a key you
     * leave out keeps the host default.
     */
    timeouts?: {
      activateMs?: number
      onEnableMs?: number
      onDisableMs?: number
      onShutdownMs?: number
      onSettingsChangedMs?: number
      onAppReadyMs?: number
      cliDispatchMs?: number
    }
  }
  /**
   * Give this plugin's AI sessions (`ctx.sessions.create`, `Omniscio.session.create`) the
   * built-in tools: Read, Grep, Bash, Write, Edit, WebFetch and the rest.
   *
   * OFF unless declared: without `true`, a plugin session can only answer in text. The user
   * sees it at install as "Agent Sessions", and an update that turns it on asks them again.
   */
  sessionTools?: boolean
  /**
   * Tool servers Omniscio adds to the person's AI sessions. Between 1 and 3 servers, each
   * named by a `key` of 1 to 16 characters from `a-z`, `0-9` and `-`; the session sees it as
   * `pl-<key>`, and a tool name must fit `mcp__pl-<key>__<tool>` in 64 characters.
   *
   * A server runs outside the plugin sandbox with the person's full access to their files and
   * network, so the person approves it at install and an update that changes it asks again.
   */
  agentTools?: {
    mcpServers: {
      key: string
      description?: string
      runtime:
        | { kind: 'program'; program: string }
        | { kind: 'script'; path: string; sha256: string }
        | {
            kind: 'npm'
            package: string
            version: string
            bin?: string
            lockfile: string
            lockfileSha256: string
          }
      args?: string[]
      env?: Record<string, string>
      programsOnPath?: string[]
    }[]
  }
  /**
   * Ports on this computer the plugin may connect to (1 to 4, each 1024 or higher). Omniscio's
   * own ports are always refused. The person approves the list at install and an update that
   * changes it asks again.
   */
  localPorts?: number[]
  mobile?: boolean
  /**
   * Web URLs this plugin wants to handle, so the host can offer it to the user when they are
   * looking at one of them. Between 1 and 20 claims; each names a `host` and a `path`.
   */
  linkClaims?: PluginLinkClaim[]
  /**
   * Legacy field accepted for compatibility and ignored. Uploads are not
   * restricted to a manifest list.
   */
  uploadHosts?: string[]
  appReads?: BridgeAppReadName[]
  itemFolders?: {
    folders?: string[]
    note?: string
  }
  /**
   * The exact websites, and the one mail sender, an assisted sign-in may touch. Required with the
   * `oauth.assistedSignIn` permission and refused without it.
   */
  assistedSignIn?: {
    allowedOrigins: string[]
    verificationMail?: {
      senderDomain: string
      linkOrigin: string
    }
  }
  /** Plugin hand-off pairs. See {@link PluginHandoffs}. */
  handoffs?: PluginHandoffs
  feedbackTypes?: string[]
  floor?: PluginFloor
  /**
   * The feature actions this plugin counts with `usage.record(action)`: at most
   * 20 names of 1 to 40 characters from `a-z`, `0-9` and `-`. An action not in
   * this list is never counted.
   */
  usageActions?: string[]
  /**
   * The cost labels `ai.completeText` may name in `costLabel`: at most 16 names of 1 to 32
   * characters from `a-z`, `0-9` and `-`. A label not in this list is refused
   * `label-not-allowed`. A label only describes the charge; it never changes the plugin's cap.
   */
  aiCostLabels?: string[]
  /**
   * The controls in your plugin page that the in-app assistant may point at. At most 64.
   * Each entry names a control with an `id` (lowercase letters, digits and single hyphens,
   * up to 48 characters), a one-line `label`, a one-line `description` written for the
   * assistant, and a `kind`. Put `data-ui-anchor="<id>"` on the matching element in your
   * page. The app prefixes every id with `plugin:<your plugin id>:`, so your ids can never
   * collide with the app's. An app older than this key ignores it.
   */
  uiAnchors?: PluginUiAnchor[]
  /**
   * Anchors beyond the first 64, so a plugin can declare up to 192 in total. Same entry
   * shape as `uiAnchors`, at most 128 entries, and no id may appear in both lists. It
   * lives apart from `uiAnchors` only because an app that predates this key drops it and
   * keeps working with the first 64. Together the two lists must stay under 128 KiB of
   * UTF-8.
   */
  uiAnchorsExtra?: PluginUiAnchor[]
  /**
   * The internal routes your plugin page answers, for `omniscio://plugin/<your id>/<path>`
   * links and `GET /deep-link/routes` discovery. At most 64. Each declares an `id`
   * (lowercase kebab-case, up to 48 characters), a one-line `label`, a one-line
   * `description`, the `path` it opens (kebab-case segments with optional `:param`
   * placeholders), and optionally the `params` those placeholders take, whether the route
   * works on a phone (`mobile`), and a concrete `example` link. The app lists a root route
   * for your panel automatically. An app older than this key ignores it.
   */
  deepLinks?: PluginDeepLink[]
  /**
   * Help shown for your plugin's page in the app's Help drawer (the top-bar help button,
   * Ctrl+J). `articles` are web pages, each a `title` and an `http://` or `https://` `url`,
   * opened in the person's browser. `videos` are Omniscio Shares video links
   * (`https://shares.omniscio.com/s/<token>`), played inside the drawer; any other video
   * link is refused when the plugin loads. At most 10 of each; a title is 1 to 120
   * characters. An app older than this key ignores it.
   */
  help?: PluginHelp
  /** The live surface this plugin contributes. See {@link PluginLiveSurface}. */
  liveSurface?: PluginLiveSurface
  /**
   * What this plugin contributes to the Omniscio business suite. Declared by business
   * modules only, whose id starts with `biz-`; every other plugin is refused a business
   * block. A business module declares no plugin storage of its own, because its records
   * live in the company database and change only through the kernel's commands.
   */
  business?: PluginBusinessManifest
  approvals?: PluginApprovalOperation[]
  permissions?: PluginPermission[]
  cli?: {
    endpoints: PluginCliEndpoint[]
  }
}

/**
 * The `business` block: the contracts a business module needs and provides, the record
 * types, commands and events it declares, and the capabilities it requests. A request is
 * not a right — an administrator grants it.
 */
export interface PluginBusinessManifest {
  /** The block's own version. The kernel runs version 1. */
  schema: 1
  namespace: string
  requires?: Record<string, string>
  optionalRequires?: Record<string, string>
  provides?: Record<string, string>
  requests?: Record<string, string[]>
  types?: Record<string, PluginBusinessType>
  commands?: Record<string, PluginBusinessCommand>
  events?: Record<string, PluginBusinessEvent>
  reactions?: PluginBusinessReaction[]
  scheduledReactions?: PluginBusinessScheduledReaction[]
  servicePrincipals?: PluginBusinessServicePrincipal[]
  ruleFacts?: PluginBusinessRuleFact[]
}

export interface PluginBusinessServicePrincipal {
  key: string
  commands: string[]
  types?: string[]
}

/** Runtime state of a plugin's backend worker. */
export type PluginRuntimeStatus =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'errored'
  | 'crashed'

export interface PluginRegistryEntry {
  id: string
  manifest: PluginManifest
  source: PluginSource
  enabled: boolean
  compatible: boolean
  /** Why `compatible` is false — e.g. an sdkVersion the host cannot satisfy. */
  incompatibleReason?: string
  installedVersion: string
  basePath: string
  storageInitialized: boolean
  /** True when an update added permissions the user has not granted yet. */
  needsReconsent?: boolean
  runtimeStatus?: PluginRuntimeStatus
  /** Last backend error, when `runtimeStatus` is `'errored'` or `'crashed'`. */
  lastError?: string
  // NOTE: no `backendPath`. It was declared here and the host never populates
  // it on a registry entry — the only real occurrences are a local variable in
  // the worker host and an env var passed to the child, neither of which
  // reaches this shape. It read as `undefined` every time.
}
