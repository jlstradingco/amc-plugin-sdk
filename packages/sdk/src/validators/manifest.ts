import { z } from 'zod'
import {
  APP_READ_NAMES,
  MANIFEST_VALUE_BOUNDS,
  PLUGIN_CATEGORIES,
  PLUGIN_PERMISSIONS,
  PROCESS_INTERPRETER_DENYLIST,
  REQUIRABLE_CAPABILITIES,
  RESERVED_BUSINESS_TYPE_ID_PREFIXES,
  SHARE_HOSTING_ORIGINS,
  SIDEBAR_GROUP_IDS,
  SIDEBAR_GRID_COLUMNS,
  SIDEBAR_MAX_WIDGET_ROWS,
  SIDEBAR_MAX_WIDGET_SIZE,
  SIDEBAR_WIDGET_ID_MAX,
  SIDEBAR_WIDGET_ID_PATTERN,
  SIDEBAR_WIDGET_KINDS,
  SIDEBAR_WIDGET_TITLE_MAX,
  SIDEBAR_WIDGETS_MAX,
  WIDGET_FACE_NAMES,
} from '../generated/sdk-facts.js'
import { buildFloorSchema, floorBlockProblems } from './manifest-floor.js'
import { isReservedEmailTag } from './reserved-email-tags.js'
import { COMMAND_TABLE_WAIVER_MAX_CHARS, COMMAND_TABLE_WAIVER_MIN_CHARS } from './command-tables.js'
import { classifyPluginIcon } from './plugin-icon-kind.js'
import {
  manifestEntryPathProblems,
  MANIFEST_ENTRY_PATH_MAX,
  type ManifestEntryPathProblem,
} from './manifest-entry-path.js'

const pluginIdRegex = /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/

const pluginIcon = z
  .string()
  .min(1)
  .max(MANIFEST_VALUE_BOUNDS.pluginIconMax)
  .refine((value) => classifyPluginIcon(value) !== 'unsafe-path', {
    message:
      'icon must be a Lucide icon name or a plain relative path inside the package ' +
      '(such as "assets/icon.svg"): no "..", no leading "/", no drive letter, no URL scheme',
  })

/**
 * The host's identifier rule for anything it interpolates into SQL DDL/DML —
 * collection names, column names, index members, and the migration equivalents
 * (`plugin-manifest-validator.ts`, `sqlIdentRegex`).
 *
 * This is not decoration and it is not SDK-invented policy: the host wraps these
 * names in double quotes WITHOUT escaping an embedded `"`, so the regex is the
 * injection boundary. The SDK validated none of it, which meant a manifest
 * declaring a collection called `x"; DROP TABLE --` passed `amc-plugin validate`,
 * passed the marketplace review pipeline, and then failed to install on every
 * user's machine.
 */
const sqlIdentRegex = /^[a-z_][a-z0-9_]*$/i
const sqlIdentMessage =
  'must be a SQL identifier: a letter or underscore followed by letters, digits or underscores'
const sqlIdent = (): z.ZodString =>
  z.string().min(1).regex(sqlIdentRegex, sqlIdentMessage)

const HOST_C0_MAX = 0x1f
const HOST_DEL = 0x7f

function hasHostControlChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (code <= HOST_C0_MAX || code === HOST_DEL) return true
  }
  return false
}

const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

const listingUrl = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.listingUrlMax)
  .refine(isHttpUrl, 'must be an http:// or https:// URL')

// A path a manifest declares must name a file INSIDE the plugin's own package. The rule is the
// host's own module, copied byte-for-byte into manifest-entry-path.ts and pinned to the host by
// host-entry-path-parity.test.ts, so this schema refuses exactly the paths the host refuses.
// The messages are the host validator's, one per problem. Keyed by problem so a dimension the host
// adds fails tsc here instead of being reported with no message.
const ENTRY_PATH_MESSAGES: Record<Exclude<ManifestEntryPathProblem, 'not-a-string'>, string> = {
  blank: 'entryPoint must not be blank',
  'too-long': `entryPoint must be at most ${MANIFEST_ENTRY_PATH_MAX} characters`,
  'control-character': 'entryPoint must not contain a tab, newline or carriage return',
  scheme: 'entryPoint must be a plugin-relative path, not a URL or scheme',
  absolute: 'entryPoint must be relative to the plugin directory, not an absolute path',
  drive: 'entryPoint must be relative to the plugin directory, not a drive-qualified path',
  'parent-segment': 'entryPoint must not contain a ".." path segment',
}

const pluginRelativeEntryPath = z.string().superRefine((entryPath, ctx) => {
  for (const problem of manifestEntryPathProblems(entryPath)) {
    // `not-a-string` cannot reach here: z.string() has already refused a non-string.
    if (problem === 'not-a-string') continue
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: ENTRY_PATH_MESSAGES[problem] })
  }
})

const pluginInfoSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(MANIFEST_VALUE_BOUNDS.pluginIdMax)
    .regex(pluginIdRegex, 'Plugin ID must be lowercase alphanumeric and hyphens, and must start and end with one'),
  name: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.pluginNameMax),
  version: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.pluginVersionMax),
  author: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.pluginAuthorMax),
  description: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.pluginDescriptionMax),
  icon: pluginIcon,
  category: z.enum(PLUGIN_CATEGORIES),
  sidebarGroup: z.enum(SIDEBAR_GROUP_IDS).optional(),
  license: z.object({ type: z.enum(['free']) }),
  minAppVersion: z.string().max(MANIFEST_VALUE_BOUNDS.pluginMinAppVersionMax).optional(),
  // Discoverability keywords surfaced in marketplace search + card chips.
  // Bounded so a manifest cannot flood search/UI; the caps are the host's, generated
  // into MANIFEST_VALUE_BOUNDS.
  tags: z
    .array(z.string().min(1).max(MANIFEST_VALUE_BOUNDS.pluginTagMax))
    .max(MANIFEST_VALUE_BOUNDS.pluginTagsMax)
    .optional(),
  agentLabel: z
    .string()
    .trim()
    .min(1)
    .max(MANIFEST_VALUE_BOUNDS.pluginAgentLabelMax)
    .regex(/^[A-Za-z0-9 ,.-]+$/)
    .optional(),
  // Marketplace listing fields — the URL cap is shared with links below.
  screenshots: z.array(listingUrl).max(MANIFEST_VALUE_BOUNDS.screenshotsMax).optional(),
  links: z
    .object({
      homepage: listingUrl.optional(),
      support: listingUrl.optional(),
      privacy: listingUrl.optional(),
      contact: listingUrl.optional(),
      repository: listingUrl.optional(),
    })
    .optional(),
  requiresOrganization: z
    .string()
    .min(1)
    .max(MANIFEST_VALUE_BOUNDS.requiresOrganizationMax)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  requiresCapability: z.enum(REQUIRABLE_CAPABILITIES).optional(),
  platforms: z.array(z.enum(['win32', 'darwin', 'linux'])).min(1).optional(),
})

const settingOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
})

const settingSchema = z.object({
  key: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.settingKeyMax),
  label: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.settingLabelMax),
  description: z.string().max(MANIFEST_VALUE_BOUNDS.settingDescriptionMax).optional(),
  type: z.enum(['toggle', 'select', 'text', 'number', 'password']),
  options: z.array(settingOptionSchema).optional(),
  optionsSource: z.enum(['ai-engines']).optional(),
  default: z.unknown(),
  min: z.number().optional(),
  max: z.number().optional(),
  // Host `z.boolean().optional()` (plugin-manifest-validator.ts, settings). Without
  // it a non-boolean passed here and failed at install, and a valid one was stripped.
  agentWritable: z.boolean().optional(),
  offOnly: z.boolean().optional(),
})

/**
 * Columns the host manages itself and refuses to let a plugin declare — it
 * stamps `id`, `created_at` and `updated_at` on every row
 * (`types/plugins.ts:34-42`).
 *
 * The host enforces this in BOTH places, so this SDK does too: in a collection
 * schema (`plugin-manifest-validator.ts:167-172`) and in a migration operation
 * (`:206-212`). Rejecting them here means `amc-plugin validate` fails fast
 * instead of the plugin failing at install.
 */
const RESERVED_COLUMNS = ['id', 'created_at', 'updated_at']

const reservedColumnMessage = `column may not be one of ${RESERVED_COLUMNS.join(
  ', '
)} — the host manages these itself`

/**
 * Case-INSENSITIVE, matching the host (`isReservedPluginCollectionColumn`
 * lowercases before the lookup). SQLite column names are case-insensitive, so
 * `ID` genuinely collides with the host's own `id` and produces a
 * `duplicate column name` crash on a fresh database. A case-sensitive check here
 * let `ID`, `Created_At` and `UPDATED_AT` through `amc-plugin validate` and into
 * a failure the author only saw at install.
 */
const isReservedColumn = (name: string): boolean =>
  RESERVED_COLUMNS.includes(name.toLowerCase())

const collectionSchema = z
  .object({
    columns: z.record(sqlIdent(), z.enum(['text', 'integer', 'real', 'json'])),
    indexes: z.array(sqlIdent()).optional(),
    // Host-real and, until now, SDK-invisible: a non-strict parse silently
    // stripped this, so a packaged plugin could not rely on it. The host emits a
    // real CREATE UNIQUE INDEX per tuple, and `collectionUpsert`'s atomicity
    // depends on the tuple existing (plugin-storage.ts:511-513, :528-538).
    uniqueIndexes: z.array(z.array(sqlIdent()).min(1)).optional(),
    cliAccess: z.enum(['none', 'read', 'read-write']).optional(),
    cliReadOnlyColumns: z.array(sqlIdent()).max(MANIFEST_VALUE_BOUNDS.cliReadOnlyColumnsMax).optional(),
    // Host `z.boolean().optional()` (plugin-manifest-validator.ts, storage.collections):
    // opts the table IN to control-server writes. See PluginCollectionSchema.agentWritable.
    agentWritable: z.boolean().optional(),
    // Host `z.boolean().optional()` (plugin-manifest-schema.ts, storage.collections):
    // opts the table OUT of control-server reads. See PluginCollectionSchema.agentReadable.
    agentReadable: z.boolean().optional(),
    // SDK-only: the ship check reads it, the host strips it. Same bounds as
    // isWrittenWaiver in ./command-tables.ts, so validate and the check agree.
    commandTableWaiver: z
      .string()
      .trim()
      .min(COMMAND_TABLE_WAIVER_MIN_CHARS, `must explain in at least ${COMMAND_TABLE_WAIVER_MIN_CHARS} characters why this table is safe`)
      .max(COMMAND_TABLE_WAIVER_MAX_CHARS)
      .optional(),
  })
  .superRefine((collection, ctx) => {
    for (const column of Object.keys(collection.columns)) {
      if (isReservedColumn(column)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['columns', column],
          message: reservedColumnMessage,
        })
      }
    }
    for (const name of collection.cliReadOnlyColumns ?? []) {
      if (!Object.hasOwn(collection.columns, name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cliReadOnlyColumns'],
          message: `cliReadOnlyColumns names "${name}", which is not a declared column of this collection`,
        })
      }
    }
  })

// Mirrors the host's FIRST_PARTY_NATIVE_PANEL_IDS enum exactly (src/shared/plugin-native-panels.ts).
const NATIVE_PANEL_IDS = ['workspace-hub', 'performance', 'social-hub'] as const
const pluginWindowKeyRegex = /^[a-z0-9][a-z0-9-]*$/

const sidebarWidgetSchema = z
  .object({
    id: z.string().min(1).max(SIDEBAR_WIDGET_ID_MAX).regex(SIDEBAR_WIDGET_ID_PATTERN),
    title: z.string().trim().min(1).max(SIDEBAR_WIDGET_TITLE_MAX),
    kind: z.enum(SIDEBAR_WIDGET_KINDS),
    cells: z
      .object({
        w: z.number().int().min(1).max(SIDEBAR_GRID_COLUMNS),
        h: z.number().int().min(1).max(SIDEBAR_MAX_WIDGET_SIZE),
      })
      .strict()
      .optional(),
    defaultSize: z
      .object({
        w: z.number().int().min(1).max(SIDEBAR_GRID_COLUMNS),
        h: z.number().int().min(1).max(SIDEBAR_MAX_WIDGET_ROWS),
      })
      .strict()
      .optional(),
    faces: z.array(z.enum(WIDGET_FACE_NAMES)).min(1).max(WIDGET_FACE_NAMES.length).optional(),
  })
  .strict()
  .refine((widget) => widget.kind === 'tile' || widget.faces === undefined, {
    message: 'a panel widget draws the plugin page, so it declares no faces',
  })
  .refine((widget) => widget.cells !== undefined || widget.defaultSize !== undefined, {
    message: 'a widget states its starting size with cells (or the older defaultSize)',
  })

const sidebarWidgetsSchema = z
  .array(sidebarWidgetSchema)
  .min(1)
  .max(SIDEBAR_WIDGETS_MAX)
  .refine((widgets) => new Set(widgets.map((widget) => widget.id)).size === widgets.length, {
    message: 'each declared widget needs its own id',
  })

// Every bound below is copied from the host validator
// (plugin-manifest-validator.ts, its `ui` block) so this SDK accepts exactly what the
// host does inside a `ui` block. A stricter SDK rejects manifests that install
// fine; a looser one lets `amc-plugin validate` pass something the host refuses.
//
// `entryPoint` and `sidebar` were REQUIRED here while the host has always had
// them optional, so a `ui` block carrying only `hideProjectPanel` validated
// host-side and failed here.
//
// One deliberate remaining gap, in the SDK-is-looser direction: the host
// requires the `ui` block itself, while we keep it optional — tightening that
// would reject the backend-only manifests this SDK has always accepted.
const BUSINESS_CONTRACT_ID = /^[a-z][a-z0-9-]*$/
const BUSINESS_DEFINITION_ID = /^[a-z][a-z0-9_]*$/
const BUSINESS_VERSION = /^[1-9][0-9]*$/
const BUSINESS_COMMAND = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/
const BUSINESS_REQUEST_REFERENCE = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$/
const BUSINESS_CONTRACT_REFERENCE = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*@[1-9][0-9]{0,8}$/
const BUSINESS_COMMITMENT_STATES = ['draft', 'issued', 'posted', 'reversed', 'voided'] as const
const BUSINESS_RULE_FACT_NAME = /^[a-z][a-z0-9_]{0,62}$/
const BUSINESS_RULE_FACT_READ = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/
const BUSINESS_RULE_FACTS_MAX = 32
const BUSINESS_EVENT_DETAIL_MAX = 32
const BUSINESS_FIELD_VISIBILITIES = ['public', 'masked'] as const
const BUSINESS_DISCLOSURE_CLASSES = ['none', 'summary', 'full'] as const
const BUSINESS_FIELD_OPTION_COLORS = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
] as const
const BUSINESS_FIELD_OPTION_LABEL_MAX = 80
const BUSINESS_PLUGIN_PREFIX = 'biz-'
const BUSINESS_PARAM_KINDS = [
  'text',
  'long_text',
  'integer',
  'decimal',
  'money',
  'quantity',
  'date',
  'datetime',
  'boolean',
  'enum',
  'reference',
  'text_list',
  'reference_list',
  'url',
  'email',
  'phone',
  'rating',
  'progress',
  'date_range',
  'checklist',
  'location',
  'person',
  'person_list',
  'files',
  'list',
  'object',
] as const
const BUSINESS_ACTION_SUMMARY_MAX = 140
const BUSINESS_COMMAND_PARAMS_MAX = 50

const businessVersion = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.businessVersionMax)
  .regex(BUSINESS_VERSION, 'must be a whole version number such as "1"')

const businessContract = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
  .regex(BUSINESS_CONTRACT_ID, 'must be lowercase letters, digits or hyphens, starting with a letter')

const businessImplements = z
  .array(
    z
      .string()
      .max(MANIFEST_VALUE_BOUNDS.businessContractReferenceMax)
      .regex(
        BUSINESS_CONTRACT_REFERENCE,
        'must name a contract as "<id>@<major>", such as "sales.document@1"'
      )
  )
  .min(1)
  .max(MANIFEST_VALUE_BOUNDS.businessImplementsMax)

const businessDefinitionKey = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
  .regex(
    BUSINESS_DEFINITION_ID,
    'must be lowercase letters, digits or underscores, starting with a letter'
  )

const businessTypeId = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
  .regex(
    BUSINESS_REQUEST_REFERENCE,
    'a type id must be lowercase letters, digits, underscores, hyphens and dots, starting with a letter'
  )

const businessTargetParamName = /^[a-z][a-z0-9_]{0,63}$/

const businessCommandTargetSchema = z
  .object({
    param: z
      .string()
      .max(64)
      .regex(businessTargetParamName, 'must be a lowercase parameter name, such as "party"'),
    type: businessTypeId.optional(),
  })
  .strict()

const businessFieldRulesSchema = z
  .object({
    min: z.unknown().optional(),
    max: z.unknown().optional(),
    max_length: z.number().int().nonnegative().optional(),
    max_items: z.number().int().nonnegative().optional(),
    pattern: z.string().max(MANIFEST_VALUE_BOUNDS.businessFieldPatternMax).optional(),
    unique: z.boolean().optional(),
    indexed: z.literal(true).optional(),
    scan_code: z.boolean().optional(),
  })
  .strict()

const businessFieldOptionLabelFits = (label: string): boolean => {
  const length = label.trim().length
  return length >= 1 && length <= BUSINESS_FIELD_OPTION_LABEL_MAX
}

const businessFieldOptionSchema = z
  .object({
    label: z
      .string()
      .refine(
        businessFieldOptionLabelFits,
        `a label is 1 to ${BUSINESS_FIELD_OPTION_LABEL_MAX} characters after trimming`
      )
      .optional(),
    color: z.enum(BUSINESS_FIELD_OPTION_COLORS).optional(),
    done: z.boolean().optional(),
  })
  .strict()

const businessFieldSchema = z
  .object({
    visibility: z.enum(BUSINESS_FIELD_VISIBILITIES),
    disclosure: z.enum(BUSINESS_DISCLOSURE_CLASSES),
    kind: z.string().max(MANIFEST_VALUE_BOUNDS.businessFieldKindMax).optional(),
    values: z
      .array(z.string().max(MANIFEST_VALUE_BOUNDS.businessFieldValueMax))
      .max(MANIFEST_VALUE_BOUNDS.businessFieldValuesMax)
      .optional(),
    options: z
      .record(z.string().max(MANIFEST_VALUE_BOUNDS.businessFieldValueMax), businessFieldOptionSchema)
      .optional(),
    rules: businessFieldRulesSchema.optional(),
    target: z.string().optional(),
  })
  .strict()

const businessCompleteReadsSchema = z
  .object({
    command: z
      .string()
      .max(MANIFEST_VALUE_BOUNDS.businessCommandMax)
      .regex(
        BUSINESS_COMMAND,
        'must name a command as "<type>.<verb>", lowercase letters, digits, underscores and dots, with the verb last'
      ),
    types: z.array(businessTypeId).min(1).max(64),
  })
  .strict()

const businessPrivateRecordsSchema = z
  .object({
    flag: businessDefinitionKey.optional(),
    readers: businessDefinitionKey.optional(),
    follows: z
      .object({
        type: businessTypeId,
        field: businessDefinitionKey,
        by: z.enum(['number', 'record']),
      })
      .strict()
      .optional(),
  })
  .strict()

const businessWorkflowState = z.string().min(1).max(MANIFEST_VALUE_BOUNDS.businessFieldValueMax)

const businessWorkflowSchema = z
  .object({
    field: businessDefinitionKey,
    initial_state: businessWorkflowState,
    transitions: z.record(businessWorkflowState, z.array(businessWorkflowState)),
    terminal_states: z.array(businessWorkflowState),
    conditions: z.record(businessWorkflowState, z.record(businessWorkflowState, z.unknown())).optional(),
  })
  .strict()

const businessTypeSchema = z
  .object({
    id: businessTypeId.optional(),
    kind: z.enum(['master', 'document']),
    version: businessVersion,
    commitment: z.array(z.enum(BUSINESS_COMMITMENT_STATES)).min(2).max(5).optional(),
    implements: businessImplements.optional(),
    completeReads: businessCompleteReadsSchema.optional(),
    privateRecords: businessPrivateRecordsSchema.optional(),
    workflow: businessWorkflowSchema.optional(),
    ownQueriesOnly: z.boolean().optional(),
    fields: z.record(businessDefinitionKey, businessFieldSchema).optional(),
  })
  .strict()
  .superRefine((type, ctx) => {
    if (type.kind === 'document' && type.commitment === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['commitment'],
        message: `a document type must declare its commitment lifecycle, drawn from ${BUSINESS_COMMITMENT_STATES.join(', ')}`,
      })
    }
    if (type.kind === 'master' && type.commitment !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['commitment'],
        message: 'a master type has no commitment lifecycle: remove commitment',
      })
    }
  })

const businessParamSpecSchema = z
  .object({
    name: z.string().min(1).max(120),
    kind: z.enum(BUSINESS_PARAM_KINDS),
    required: z.boolean(),
    note: z.string().min(1).max(500).optional(),
  })
  .strict()

const businessCommandSchema = z
  .object({
    version: businessVersion,
    risk: z.enum(['reversible', 'posting', 'protected']),
    summary: z.string().min(1).max(BUSINESS_ACTION_SUMMARY_MAX).optional(),
    params: z.array(businessParamSpecSchema).max(BUSINESS_COMMAND_PARAMS_MAX).optional(),
    from: z.enum(BUSINESS_COMMITMENT_STATES).optional(),
    to: z.enum(BUSINESS_COMMITMENT_STATES).optional(),
    schedule: z.enum(['daily', 'weekly', 'monthly']).optional(),
    idempotencyKey: z.string().min(1).max(200).optional(),
    target: businessCommandTargetSchema.optional(),
  })
  .strict()
  .superRefine((command, ctx) => {
    if ((command.from === undefined) !== (command.to === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message:
          'a lifecycle command names both the state it leaves and the state it reaches: set from and to together, or neither',
      })
    }
    if (command.from !== undefined && command.from === command.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'a lifecycle command must move the record to a different state',
      })
    }
  })

const businessEventDetailKeySchema = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
  .regex(BUSINESS_DEFINITION_ID, 'an event detail key is lower case letters, digits and underscores')

const businessEventSchema = z
  .object({
    version: businessVersion,
    detail: z.array(businessEventDetailKeySchema).max(BUSINESS_EVENT_DETAIL_MAX).optional(),
  })
  .strict()

const businessReactionSchema = z
  .object({
    subscriber: z.string().min(1),
    topic: z.string().min(1),
    effect: z.string().min(1),
    filter: z.record(z.string(), z.unknown()).optional(),
    childCommands: z.array(z.string().min(1).max(120).regex(BUSINESS_COMMAND)).min(1).max(1).optional(),
  })
  .strict()

const BUSINESS_SCHEDULED_REACTION_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/
const BUSINESS_SCHEDULED_REACTIONS_MAX = 10
const BUSINESS_SCHEDULED_REACTION_MIN_MINUTES = 15
const BUSINESS_SCHEDULED_REACTION_MAX_MINUTES = 10080
const businessScheduledReactionSchema = z
  .object({
    key: z
      .string()
      .max(64)
      .regex(
        BUSINESS_SCHEDULED_REACTION_KEY,
        'must be lowercase letters, digits, underscores or hyphens, starting with a letter or digit, at most 64 characters'
      ),
    command: z
      .string()
      .max(MANIFEST_VALUE_BOUNDS.businessCommandMax)
      .regex(
        BUSINESS_COMMAND,
        'must name a command as "<type>.<verb>", lowercase letters, digits, underscores and dots, with the verb last'
      ),
    intervalMinutes: z
      .number()
      .int()
      .min(BUSINESS_SCHEDULED_REACTION_MIN_MINUTES)
      .max(BUSINESS_SCHEDULED_REACTION_MAX_MINUTES),
    types: z
      .array(
        z
          .string()
          .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
          .regex(
            BUSINESS_REQUEST_REFERENCE,
            'must be lowercase letters, digits, underscores, hyphens and dots, starting with a letter'
          )
      )
      .max(50)
      .optional(),
  })
  .strict()

const BUSINESS_SERVICE_PRINCIPALS_MAX = 10
const businessServicePrincipalSchema = z
  .object({
    key: z
      .string()
      .max(64)
      .regex(
        BUSINESS_SCHEDULED_REACTION_KEY,
        'must be lowercase letters, digits, underscores or hyphens, starting with a letter or digit, at most 64 characters'
      ),
    commands: z
      .array(
        z
          .string()
          .max(MANIFEST_VALUE_BOUNDS.businessCommandMax)
          .regex(
            BUSINESS_COMMAND,
            'must name a command as "<type>.<verb>", lowercase letters, digits, underscores and dots, with the verb last'
          )
      )
      .min(1)
      .max(50),
    types: z
      .array(
        z
          .string()
          .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
          .regex(
            BUSINESS_REQUEST_REFERENCE,
            'must be lowercase letters, digits, underscores, hyphens and dots, starting with a letter'
          )
      )
      .max(50)
      .optional(),
  })
  .strict()

const businessRuleFactSchema = z
  .object({
    command: z
      .string()
      .max(MANIFEST_VALUE_BOUNDS.businessCommandMax)
      .regex(
        BUSINESS_COMMAND,
        'must name a command as "<type>.<verb>", lowercase letters, digits, underscores and dots, with the verb last'
      ),
    fact: z
      .string()
      .max(63)
      .regex(
        BUSINESS_RULE_FACT_NAME,
        'must be a lowercase rule fact name: letters, digits or underscores, starting with a letter, at most 63 characters'
      ),
    kind: z.literal('boolean'),
    read: z
      .string()
      .max(200)
      .regex(
        BUSINESS_RULE_FACT_READ,
        'must name a declared read as dotted lowercase segments, such as "retail.hold_for_confirm"'
      ),
    hold: z.literal(true),
  })
  .strict()

const businessSchema = z
  .object({
    schema: z.literal(1),
    namespace: z
      .string()
      .max(MANIFEST_VALUE_BOUNDS.businessIdentifierMax)
      .regex(BUSINESS_CONTRACT_ID, 'must be lowercase letters, digits or hyphens, starting with a letter'),
    requires: z.record(businessContract, businessVersion).optional(),
    optionalRequires: z.record(businessContract, businessVersion).optional(),
    provides: z.record(businessContract, businessVersion).optional(),
    requests: z
      .record(
        businessContract,
        z
          .array(
            z
              .string()
              .min(1)
              .max(MANIFEST_VALUE_BOUNDS.businessRequestReferenceMax)
              .regex(
                BUSINESS_REQUEST_REFERENCE,
                'must name a contract, type or field as dotted lowercase segments, such as "party.person"'
              )
          )
          .min(1)
          .max(MANIFEST_VALUE_BOUNDS.businessRequestsPerKindMax)
      )
      .optional(),
    types: z.record(businessDefinitionKey, businessTypeSchema).optional(),
    commands: z
      .record(
        z
          .string()
          .max(MANIFEST_VALUE_BOUNDS.businessCommandMax)
          .regex(
            BUSINESS_COMMAND,
            'must name a command as "<type>.<verb>", lowercase letters, digits, underscores and dots, with the verb last'
          ),
        businessCommandSchema
      )
      .optional(),
    events: z.record(businessDefinitionKey, businessEventSchema).optional(),
    reactions: z.array(businessReactionSchema).optional(),
    scheduledReactions: z
      .array(businessScheduledReactionSchema)
      .max(BUSINESS_SCHEDULED_REACTIONS_MAX)
      .optional(),
    servicePrincipals: z
      .array(businessServicePrincipalSchema)
      .max(BUSINESS_SERVICE_PRINCIPALS_MAX)
      .optional(),
    ruleFacts: z.array(businessRuleFactSchema).max(BUSINESS_RULE_FACTS_MAX).optional(),
  })
  .strict()

const uiSchema = z.object({
  entryPoint: pluginRelativeEntryPath.optional(),
  sidebar: z
    .object({
      title: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.uiSidebarTitleMax),
      tabLabel: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.uiSidebarTabLabelMax).optional(),
      icon: pluginIcon,
      newItem: z.boolean().optional(),
      gearOpensPluginSettings: z.boolean().optional(),
      search: z.boolean().optional(),
      reorderable: z.boolean().optional(),
      views: z
        .array(
          z.object({
            id: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.uiSidebarViewIdMax),
            label: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.uiSidebarViewLabelMax),
          })
        )
        .max(MANIFEST_VALUE_BOUNDS.uiSidebarViewsMax)
        .optional(),
      filterable: z.boolean().optional(),
      sortable: z.boolean().optional(),
    })
    .optional(),
  overlay: z
    .object({
      entryPoint: pluginRelativeEntryPath,
    })
    .optional(),
  // The three host surfaces below were missing here, so zod stripped them and
  // their entry paths were never checked: `amc-plugin validate` approved a
  // `ui.widget.entryPoint` of `../other-plugin/x.html` that the host refuses.
  settingsPanel: z.object({ entryPoint: pluginRelativeEntryPath }).optional(),
  settingsSearch: z
    .array(
      z.object({
        label: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.settingsSearchLabelMax),
        description: z.string().max(MANIFEST_VALUE_BOUNDS.settingsSearchDescriptionMax).optional(),
        keywords: z
          .array(z.string().min(1).max(MANIFEST_VALUE_BOUNDS.settingsSearchKeywordMax))
          .max(MANIFEST_VALUE_BOUNDS.settingsSearchKeywordsMax)
          .optional(),
        route: z
          .string()
          .min(1)
          .max(MANIFEST_VALUE_BOUNDS.settingsSearchRouteMax)
          .refine((value) => !hasHostControlChar(value), {
            message: 'route must not contain control characters',
          })
      })
    )
    .max(MANIFEST_VALUE_BOUNDS.settingsSearchMax)
    .optional(),
  search: z
    .object({
      collection: sqlIdent(),
      titleField: sqlIdent(),
      snippetField: sqlIdent(),
      dateField: sqlIdent(),
      sourceField: sqlIdent(),
    })
    .optional(),
  widget: z.object({ entryPoint: pluginRelativeEntryPath }).optional(),
  widgets: sidebarWidgetsSchema.optional(),
  windows: z
    .record(
      z.string().min(1).max(MANIFEST_VALUE_BOUNDS.windowKeyMax).regex(pluginWindowKeyRegex),
      z.object({
        entryPoint: pluginRelativeEntryPath,
        title: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.windowTitleMax).optional(),
        width: z.number().int().min(MANIFEST_VALUE_BOUNDS.windowSizeMin).max(MANIFEST_VALUE_BOUNDS.windowSizeMax).optional(),
        height: z.number().int().min(MANIFEST_VALUE_BOUNDS.windowSizeMin).max(MANIFEST_VALUE_BOUNDS.windowSizeMax).optional(),
        alwaysOnTop: z.boolean().optional(),
        floating: z.boolean().optional(),
      })
    )
    .refine(
      (windows) => Object.keys(windows).length <= MANIFEST_VALUE_BOUNDS.windowsMax,
      `at most ${MANIFEST_VALUE_BOUNDS.windowsMax} windows may be declared`
    )
    .refine(
      (windows) => Object.values(windows).filter((window) => window.floating === true).length <= 1,
      'at most one window may be floating'
    )
    .optional(),
  trayPopup: z
    .object({
      entryPoint: pluginRelativeEntryPath,
      title: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.trayPopupTitleMax).optional(),
      width: z.number().int().min(MANIFEST_VALUE_BOUNDS.trayPopupSizeMin).max(MANIFEST_VALUE_BOUNDS.trayPopupSizeMax).optional(),
      height: z.number().int().min(MANIFEST_VALUE_BOUNDS.trayPopupSizeMin).max(MANIFEST_VALUE_BOUNDS.trayPopupSizeMax).optional(),
    })
    .optional(),
  hideProjectPanel: z.boolean().optional(),
  // The sibling opt-out. Host-real and host-validated (plugin-manifest-validator
  // ts, alongside hideProjectPanel), and it was absent here — so a full-width
  // manifest round-tripped through this non-strict schema kept hideProjectPanel
  // and SILENTLY LOST this one, un-full-widthing the plugin at package time
  // while a dev-loaded build looked right.
  hideSessionsPane: z.boolean().optional(),
  nativePanel: z.enum(NATIVE_PANEL_IDS).optional(),
  presentation: z.enum(['popup', 'full']).optional(),
  mediaControls: z.boolean().optional(),
  layout: z.enum(['canvas']).optional(),
  sessions: z
    .object({
      ownSwitch: z.boolean().optional(),
      // max(5000) but deliberately NO min(1): the host accepts an empty
      // template and treats a whitespace-only one as absent at runtime
      // (plugin-provider.ts:229).
      contextTemplate: z.string().max(MANIFEST_VALUE_BOUNDS.contextTemplateMax).optional(),
      label: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.sessionsLabelMax).optional(),
      showDivider: z.boolean().optional(),
      realProjectContext: z.boolean().optional(),
      perContext: z.boolean().optional(),
      lockDown: z.boolean().optional(),
      chatPlacement: z.enum(['replace', 'beside']).optional(),
      sidePanel: z.boolean().optional(),
      placement: z.enum(['plugin-rail']).optional(),
      noContextText: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.noContextTextMax).optional(),
      suggestedPrompts: z
        .array(
          z
            .object({
              label: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.suggestedPromptLabelMax),
              prompt: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.suggestedPromptTextMax),
              message: z.string().min(1).max(200).optional(),
              startLabel: z.string().min(1).max(24).optional(),
              ask: z
                .array(
                  z.object({
                    id: z.string().regex(/^[a-z][a-zA-Z0-9]{0,23}$/),
                    question: z.string().min(1).max(80),
                    default: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
                  })
                )
                .min(1)
                .max(2)
                .optional(),
            })
            .superRefine((tile, ctx) => {
              const placeholders = (text: string): string[] => {
                const names: string[] = []
                for (const match of text.matchAll(/(?<!\{)\{([a-z][a-zA-Z0-9]{0,23})\}(?!\})/g)) {
                  const name = match[1]
                  if (name !== undefined) names.push(name)
                }
                return names
              }
              if (tile.message === undefined) {
                if (tile.ask !== undefined) {
                  ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ask'], message: 'ask requires message' })
                }
                if (tile.startLabel !== undefined) {
                  ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['startLabel'], message: 'startLabel requires message' })
                }
                return
              }
              const askIds = new Set<string>()
              tile.ask?.forEach((ask, index) => {
                if (askIds.has(ask.id)) {
                  ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ask', index, 'id'], message: 'duplicate ask id' })
                }
                askIds.add(ask.id)
              })
              for (const name of [...placeholders(tile.prompt), ...placeholders(tile.message)]) {
                if (!askIds.has(name)) {
                  ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['prompt'], message: `placeholder "${name}" has no ask id` })
                }
              }
              const promptIds = new Set(placeholders(tile.prompt))
              tile.ask?.forEach((ask, index) => {
                if (!promptIds.has(ask.id)) {
                  ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ask', index, 'id'], message: 'ask id never appears in prompt' })
                }
              })
            })
        )
        .max(MANIFEST_VALUE_BOUNDS.suggestedPromptsMax)
        .optional(),
    })
    .optional(),
}).refine((ui) => ui.widget === undefined || ui.widgets === undefined, {
  message:
    'declare widgets in ui.widgets only: ui.widget is the older single-widget form and the two cannot both be set',
  path: ['widgets'],
})

// The `ctx.workspace` manifest block. `args` may legitimately be EMPTY — the
// spec's own `generic.run` slot declares `"args": []` — so no `.min(1)` here.
// Duplicate slot names are not rejected: the host has no such rule to mirror,
// and inventing one is how this SDK's host mirror went wrong before.
// Every field mirrors the host (`plugin-manifest-validator.ts`, cli.endpoints).
// This block had drifted in three directions at once: it rejected PATCH, which
// the host and the marketplace both accept; it REQUIRED `description` and `auth`,
// which the host makes optional, so a legal manifest failed `amc-plugin validate`;
// and it had no `requiresConfirmation` at all.
const cliEndpointSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']),
  path: z.string().min(1).max(MANIFEST_VALUE_BOUNDS.cliEndpointPathMax),
  description: z.string().max(MANIFEST_VALUE_BOUNDS.cliEndpointDescriptionMax).optional(),
  auth: z
    .boolean()
    .optional()
    .refine((value) => value !== false, {
      message:
        'cli.endpoints[].auth: false is not honoured: every plugin CLI endpoint is bearer-authenticated by the host. Omit the field or set it to true',
    }),
  /**
   * Marks a destructive endpoint the HOST must gate behind a human inbox
   * approval before dispatching it.
   *
   * This is the one flag on the whole manifest that exists purely to make an
   * AI-callable endpoint safe, and the SDK had no type for it — so an author
   * working from SDK types could not mark an endpoint destructive even though
   * the host would have honoured it.
   */
  requiresConfirmation: z.boolean().optional(),
  safe: z.boolean().optional(),
  dryRunPreview: z.boolean().optional(),
  preview: z.enum(['two-step', 'card']).optional(),
  previewPath: z.string().min(1).max(200).optional(),
  callerMayRunPath: z.string().min(1).max(200).optional(),
  // Host `z.boolean().optional()` (plugin-manifest-schema.ts, cli.endpoints):
  // opts the action OUT of control-server calls by agent credentials.
  // See PluginCliEndpoint.agentReadable (plugin-command-trust-contract.md).
  agentReadable: z.boolean().optional(),
  askFirst: z.enum(['send', 'publish', 'delete', 'book', 'merge', 'spend']).optional(),
  intake: z
    .object({
      emailTag: z
        .string()
        .regex(/^[a-z0-9-]{2,24}$/)
        .refine((value) => !isReservedEmailTag(value), {
          message: 'emailTag must not be a reserved or lookalike name',
        })
        .optional(),
    })
    .strict()
    .optional(),
})
  .refine((e) => !(e.safe === true && e.requiresConfirmation === true), {
    message: 'an endpoint cannot be both "safe" and "requiresConfirmation"',
  })
  .refine((e) => e.preview === undefined || e.requiresConfirmation === true, {
    message: 'an endpoint can only declare a "preview" together with "requiresConfirmation"',
  })
  .refine((e) => e.intake === undefined || e.method === 'POST', {
    message: 'an intake endpoint must be a POST endpoint',
  })
  .refine(
    (e) => e.intake === undefined || (e.requiresConfirmation !== true && e.askFirst === undefined),
    { message: 'an intake endpoint cannot declare "requiresConfirmation" or "askFirst"' },
  )

type CliEndpointInput = z.infer<typeof cliEndpointSchema>

function callerMayRunPathProblem(
  endpoints: readonly CliEndpointInput[],
  endpoint: CliEndpointInput,
): string | undefined {
  const checkPath = endpoint.callerMayRunPath
  if (checkPath === undefined) return undefined
  if (endpoint.requiresConfirmation !== true) {
    return 'an endpoint can only declare a "callerMayRunPath" together with "requiresConfirmation"'
  }
  if (endpoint.askFirst !== undefined) {
    return 'an endpoint that declares "askFirst" cannot also declare "callerMayRunPath"'
  }
  if (checkPath.length === 0 || checkPath.length > 200) {
    return 'the "callerMayRunPath" must be 1 to 200 characters'
  }
  if (checkPath.startsWith('/') || /\s|[?#]/.test(checkPath)) {
    return 'the "callerMayRunPath" must be a bare route path without a leading slash, query or whitespace'
  }
  if (checkPath === endpoint.path) {
    return 'the "callerMayRunPath" cannot be the same as the endpoint path'
  }
  const target = endpoints.find((e) => e.method === endpoint.method && e.path === checkPath)
  if (!target) {
    return `the "callerMayRunPath" must name another endpoint of this plugin with the same method (${endpoint.method} ${checkPath} is not declared)`
  }
  if (target.safe !== true || target.requiresConfirmation === true) {
    return 'the "callerMayRunPath" endpoint must be declared "safe": true and must not require confirmation'
  }
  if (target.askFirst !== undefined) {
    return 'the "callerMayRunPath" endpoint must not declare "askFirst"'
  }
  if (target.preview !== undefined || target.previewPath !== undefined) {
    return 'the "callerMayRunPath" endpoint must not declare a "preview"'
  }
  if (target.callerMayRunPath !== undefined) {
    return 'the "callerMayRunPath" endpoint cannot itself declare a "callerMayRunPath"'
  }
  if (
    endpoints.some(
      (e) => e.path === checkPath && (e.requiresConfirmation === true || e.askFirst !== undefined),
    )
  ) {
    return 'the "callerMayRunPath" path cannot carry a "requiresConfirmation" or "askFirst" declaration'
  }
  return undefined
}

function previewPathProblem(
  endpoints: readonly CliEndpointInput[],
  endpoint: CliEndpointInput,
): string | undefined {
  if (endpoint.preview === undefined) {
    return endpoint.previewPath === undefined
      ? undefined
      : 'an endpoint can only declare a "previewPath" together with a "preview"'
  }
  if (endpoint.previewPath === undefined) {
    return 'an endpoint that declares a "preview" must also declare a "previewPath"'
  }
  if (endpoint.previewPath === endpoint.path) {
    return 'the "previewPath" cannot be the same as the endpoint path'
  }
  const target = endpoints.find((e) => e.method === endpoint.method && e.path === endpoint.previewPath)
  if (!target) {
    return `the "previewPath" must name another endpoint of this plugin with the same method (${endpoint.method} ${endpoint.previewPath} is not declared)`
  }
  return target.safe === true && target.requiresConfirmation !== true
    ? undefined
    : 'the "previewPath" endpoint must be declared "safe": true and must not require confirmation'
}

const cliEndpointsSchema = z
  .array(cliEndpointSchema)
  .max(MANIFEST_VALUE_BOUNDS.cliEndpointsMax)
  .superRefine((endpoints, ctx) => {
    let intakeSeen = false
    endpoints.forEach((endpoint, index) => {
      const previewMessage = previewPathProblem(endpoints, endpoint)
      if (previewMessage) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'previewPath'], message: previewMessage })
      }
      const callerMessage = callerMayRunPathProblem(endpoints, endpoint)
      if (callerMessage) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'callerMayRunPath'], message: callerMessage })
      }
      if (endpoint.intake !== undefined) {
        if (intakeSeen) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'intake'],
            message: 'a manifest may declare at most one intake endpoint',
          })
        }
        const conflicting = endpoints.some(
          (other, otherIndex) =>
            otherIndex !== index &&
            other.path === endpoint.path &&
            (other.requiresConfirmation === true || other.askFirst !== undefined),
        )
        if (conflicting) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'intake'],
            message:
              'an intake endpoint cannot share its path with an endpoint that declares "requiresConfirmation" or "askFirst"',
          })
        }
        intakeSeen = true
      }
    })
  })

const keybindingSchema = z.object({
  shortcut: z.string().min(1).max(100),
  commandId: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9-]+$/),
  label: z.string().min(1).max(200),
})

const SAFE_COMMAND_NAME = /^[a-zA-Z0-9._+-]+$/
const SAFE_COMMAND_MESSAGE =
  'allowedCommands entries must be a bare command name (letters, digits, . _ + -) with no path separators, wildcards, whitespace, or shell characters'

const interpreterDenylist: ReadonlySet<string> = new Set(PROCESS_INTERPRETER_DENYLIST)

const normalizeCommandName = (raw: string): string =>
  (raw.split(/[\\/]/).pop() ?? raw).toLowerCase().replace(/\.exe$/i, '').replace(/\.cmd$/i, '')

const allowedCommandSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(SAFE_COMMAND_NAME, SAFE_COMMAND_MESSAGE)
  .superRefine((entry, ctx) => {
    const name = normalizeCommandName(entry)
    if (!interpreterDenylist.has(name)) return
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `process.allowedCommands may not include the general-purpose interpreter "${name}" — it would let the plugin run arbitrary code`,
    })
  })

const PROGRAM_FORBIDDEN_CHARS = [String.fromCharCode(92), "/", ":", "*", "?", String.fromCharCode(34), "<", ">", "|"]
const PROGRAM_NAME_MAX = 120
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

const marketplaceProgramPath = z
  .string()
  .min(1)
  .max(PROGRAM_NAME_MAX)
  .refine((value) => ![...value].some((ch) => ch.charCodeAt(0) < 0x20), {
    message: 'a marketplace program path may not contain control characters',
  })
  .refine(
    (value) => ![...value].some((ch) => PROGRAM_FORBIDDEN_CHARS.includes(ch)),
    { message: 'a marketplace program path is a bare file name: no folders or reserved characters' },
  )
  .refine((value) => !WINDOWS_RESERVED_NAME.test(value), {
    message: 'a marketplace program path may not be a reserved Windows device name',
  })
  .refine((value) => value === value.trim() && !/[. ]$/.test(value), {
    message: 'a marketplace program path may not end with a dot or a space',
  })

const PINNED_PROGRAM_COMPANIONS_MAX = 10

const pinnedProgramCompanionSchema = z
  .object({
    path: pluginRelativeEntryPath,
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/, "sha256 must be the file's SHA-256 written as 64 lowercase hex characters"),
  })
  .strict()

const pinnedProgramSchema = z
  .object({
    name: allowedCommandSchema,
    path: pluginRelativeEntryPath,
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/, "sha256 must be the file's SHA-256 written as 64 lowercase hex characters"),
    folder: z.enum(['data', 'install']).optional(),
    platform: z.enum(['win32', 'darwin', 'linux']).optional(),
    source: z.enum(['marketplace']).optional(),
    companions: z.array(pinnedProgramCompanionSchema).min(1).max(PINNED_PROGRAM_COMPANIONS_MAX).optional(),
  })
  .strict()
  .superRefine((program, ctx) => {
    if (program.source !== 'marketplace') return
    if (program.folder !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['folder'],
        message: 'a marketplace program is not in a plugin folder, so remove its folder field',
      })
    }
    const bare = marketplaceProgramPath.safeParse(program.path)
    if (!bare.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['path'],
        message: bare.error.issues[0]?.message ?? 'a marketplace program path must be a bare file name',
      })
    }
  })

const processSchema = z
  .object({
    allowedCommands: z.array(allowedCommandSchema).min(1).max(20).optional(),
    pinnedPrograms: z.array(pinnedProgramSchema).min(1).max(10).optional(),
  })
  .superRefine((block, ctx) => {
    const allowed = new Set((block.allowedCommands ?? []).map(normalizeCommandName))
    const pinned = block.pinnedPrograms ?? []
    if (allowed.size === 0 && pinned.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'process must list allowedCommands, pinnedPrograms, or both' })
    }
    const seen = new Set<string>()
    pinned.forEach((program, index) => {
      const name = normalizeCommandName(program.name)
      const path = ['pinnedPrograms', index, 'name']
      if (allowed.has(name)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: `"${program.name}" is both an allowed command and a pinned program — list it in one place only` })
      }
      const key = `${name}|${program.platform ?? '*'}`
      if (seen.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: `"${program.name}" is pinned twice for the same platform` })
      }
      seen.add(key)
    })
  })

const AGENT_TOOL_SERVERS_MAX = 3
const AGENT_TOOL_KEY = /^[a-z0-9](?:[a-z0-9-]{0,14}[a-z0-9])?$/
const AGENT_TOOL_DESCRIPTION_MAX = 200
const AGENT_TOOL_ARGS_MAX = 20
const AGENT_TOOL_ARG_MAX = 500
const AGENT_TOOL_ENV_MAX = 20
const AGENT_TOOL_ENV_VALUE_MAX = 500
const AGENT_TOOL_ENV_NAME = /^[A-Z_][A-Z0-9_]*$/
const AGENT_TOOL_SECRET_ENV_NAME = /TOKEN|KEY|SECRET|PASSWORD|CREDENTIAL/i
const AGENT_TOOL_PROGRAM_NAME_MAX = 100
const AGENT_TOOL_PATH_PROGRAMS_MAX = 3
const NPM_PACKAGE_NAME_MAX = 214
const NPM_PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/
const NPM_BIN_NAME = /^[A-Za-z0-9._-]{1,100}$/
const EXACT_SEMVER =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const SHA256_HEX = /^[a-f0-9]{64}$/
const LOCAL_PORTS_MAX = 4
const LOCAL_PORT_MIN = 1024
const LOCAL_PORT_MAX = 65535

const agentToolEnvSchema = z
  .record(
    z
      .string()
      .regex(AGENT_TOOL_ENV_NAME, 'agentTools env names must be uppercase letters, digits and underscores, and may not start with a digit')
      .refine((name) => !AGENT_TOOL_SECRET_ENV_NAME.test(name), {
        message:
          'agentTools env names may not look like a secret (TOKEN, KEY, SECRET, PASSWORD, CREDENTIAL): a plugin cannot hand its own secrets to a program this way',
      }),
    z.string().max(AGENT_TOOL_ENV_VALUE_MAX),
  )
  .refine((env) => Object.keys(env).length <= AGENT_TOOL_ENV_MAX, {
    message: `agentTools env may list at most ${AGENT_TOOL_ENV_MAX} variables`,
  })

const agentToolRuntimeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('program'), program: z.string().min(1).max(AGENT_TOOL_PROGRAM_NAME_MAX) }).strict(),
  z.object({ kind: z.literal('script'), path: pluginRelativeEntryPath, sha256: z.string().regex(SHA256_HEX) }).strict(),
  z
    .object({
      kind: z.literal('npm'),
      package: z.string().max(NPM_PACKAGE_NAME_MAX).regex(NPM_PACKAGE_NAME),
      version: z.string().regex(EXACT_SEMVER),
      bin: z.string().regex(NPM_BIN_NAME).optional(),
      lockfile: pluginRelativeEntryPath,
      lockfileSha256: z.string().regex(SHA256_HEX),
    })
    .strict(),
])

const agentToolServerSchema = z
  .object({
    key: z
      .string()
      .regex(
        AGENT_TOOL_KEY,
        'agentTools server keys must be 1-16 lowercase letters, digits or hyphens, starting and ending with a letter or digit',
      ),
    description: z.string().max(AGENT_TOOL_DESCRIPTION_MAX).optional(),
    runtime: agentToolRuntimeSchema,
    args: z.array(z.string().max(AGENT_TOOL_ARG_MAX)).max(AGENT_TOOL_ARGS_MAX).optional(),
    env: agentToolEnvSchema.optional(),
    programsOnPath: z
      .array(z.string().min(1).max(AGENT_TOOL_PROGRAM_NAME_MAX))
      .min(1)
      .max(AGENT_TOOL_PATH_PROGRAMS_MAX)
      .refine((names) => new Set(names).size === names.length, {
        message: 'agentTools programsOnPath may not name the same program twice',
      })
      .optional(),
  })
  .strict()

const agentToolsSchema = z
  .object({
    mcpServers: z
      .array(agentToolServerSchema)
      .min(1)
      .max(AGENT_TOOL_SERVERS_MAX)
      .refine((servers) => new Set(servers.map((server) => server.key)).size === servers.length, {
        message: 'agentTools server keys must be unique within the plugin',
      }),
  })
  .strict()

const localPortsSchema = z
  .array(z.number().int().min(LOCAL_PORT_MIN).max(LOCAL_PORT_MAX))
  .min(1)
  .max(LOCAL_PORTS_MAX)
  .refine((ports) => new Set(ports).size === ports.length, {
    message: 'localPorts may not list the same port twice',
  })

interface AgentToolsHolder {
  agentTools?: { mcpServers: { runtime: { kind: string; program?: string }; programsOnPath?: string[] }[] }
  process?: { pinnedPrograms?: { name: string }[] }
}

function undeclaredPathPrograms(manifest: AgentToolsHolder): [number, number][] {
  const pinned = new Set((manifest.process?.pinnedPrograms ?? []).map((program) => program.name))
  return (manifest.agentTools?.mcpServers ?? []).flatMap(({ programsOnPath }, index) =>
    (programsOnPath ?? []).flatMap((name, entry): [number, number][] => (pinned.has(name) ? [] : [[index, entry]])),
  )
}

function undeclaredProgramRuntimes(manifest: AgentToolsHolder): number[] {
  const pinned = new Set((manifest.process?.pinnedPrograms ?? []).map((program) => program.name))
  return (manifest.agentTools?.mcpServers ?? []).flatMap(({ runtime }, index) =>
    runtime.kind === 'program' && !pinned.has(runtime.program ?? '') ? [index] : [],
  )
}

// No upper bound: the host has none, so the SDK's old `.max(512)` was invented
// policy that rejected a host-legal `memoryMb: 1024`.
const resourceLimitsSchema = z.object({
  memoryMb: z.number().int().positive().optional(),
})

const backendTimeoutMs = z.number().int().positive().optional()

const backendTimeoutsSchema = z.object({
  activateMs: backendTimeoutMs,
  onEnableMs: backendTimeoutMs,
  onDisableMs: backendTimeoutMs,
  onShutdownMs: backendTimeoutMs,
  onSettingsChangedMs: backendTimeoutMs,
  onAppReadyMs: backendTimeoutMs,
  cliDispatchMs: backendTimeoutMs,
})

export { PLUGIN_PERMISSIONS } from '../generated/sdk-facts.js'

/** @deprecated Inert 3.5.0 compatibility data: nothing enforces these pairs or changes consent. */
export const REQUIRED_PERMISSION_PARTNERS: readonly [readonly ["workspace.write", "workspace.read"], readonly ["workspace.exec", "workspace.read"], readonly ["chrome.widget", "chrome"], readonly ["sessions.images", "sessions"], readonly ["email.fromName", "email.send"], readonly ["boards.link", "boards.read"]] = [
  ["workspace.write", "workspace.read"],
  ["workspace.exec", "workspace.read"],
  ["chrome.widget", "chrome"],
  ["sessions.images", "sessions"],
  ["email.fromName", "email.send"],
  ["boards.link", "boards.read"],
]

const permissionSchema = z.enum(PLUGIN_PERMISSIONS)

const EXACT_HOST_NAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/

const isExactHostName = (host: string): boolean => EXACT_HOST_NAME.test(host) && !host.endsWith('.localhost')

const UPLOAD_HOST_MESSAGE =
  'uploadHosts entries must be one exact lowercase website name such as upload.example.com, with no scheme, port, path, wildcard or IP address'

const uploadHostSchema = z.string().max(253).refine(isExactHostName, { message: UPLOAD_HOST_MESSAGE })

const APP_READ_NAME_MESSAGE = 'appReads entries must be names from the app read catalog'
const APP_READ_NAME_SET: ReadonlySet<string> = new Set(APP_READ_NAMES)
const appReadsSchema = z
  .array(
    z.string().refine((value) => APP_READ_NAME_SET.has(value), { message: APP_READ_NAME_MESSAGE }),
  )
  .min(1)
  .max(APP_READ_NAMES.length)

const ITEM_FOLDERS_FOLDERS_MAX = 50
const ITEM_FOLDERS_NOTE_MAX = 200
const ITEM_FOLDERS_NOTE_MESSAGE =
  `itemFolders.note must be plain text of at most ${ITEM_FOLDERS_NOTE_MAX} characters once trimmed, with no line breaks, control or invisible characters`
const itemFoldersNoteFits = (note: string): boolean => {
  const trimmed = note.trim()
  return trimmed.length <= ITEM_FOLDERS_NOTE_MAX && !/[\p{Cc}\p{Cf}]/u.test(trimmed)
}
const itemFoldersSchema = z
  .object({
    folders: z.array(z.string()).max(ITEM_FOLDERS_FOLDERS_MAX).optional(),
    note: z.string().refine(itemFoldersNoteFits, { message: ITEM_FOLDERS_NOTE_MESSAGE }).optional(),
  })
  .strict()

const ASSISTED_ORIGINS_MAX = 4
const ASSISTED_ORIGIN_MESSAGE =
  'assistedSignIn origins must be one exact https website address such as https://signin.example.com, with no path, query, wildcard, port, IP address, loopback or private host'
const ASSISTED_SENDER_MESSAGE =
  'assistedSignIn.verificationMail.senderDomain must be one exact sender hostname such as mail.example.com'

function isPublicHttpsOrigin(text: string): boolean {
  if (text.includes('*')) return false
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch (err) {
    if (err instanceof TypeError) return false
    throw err
  }
  if (parsed.protocol !== 'https:' || parsed.origin !== text) return false
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (host === '' || host.startsWith('[')) return false
  if (host === 'localhost' || host.endsWith('.localhost')) return false
  if (host.endsWith('.local') || host.endsWith('.internal')) return false
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false
  return host.includes('.')
}

const assistedOriginSchema = z
  .string()
  .max(2048)
  .refine(isPublicHttpsOrigin, { message: ASSISTED_ORIGIN_MESSAGE })

const assistedSignInSchema = z
  .object({
    allowedOrigins: z.array(assistedOriginSchema).min(1).max(ASSISTED_ORIGINS_MAX),
    verificationMail: z
      .object({
        senderDomain: z.string().max(253).refine(isExactHostName, { message: ASSISTED_SENDER_MESSAGE }),
        linkOrigin: assistedOriginSchema,
      })
      .strict()
      .optional(),
  })
  .strict()

const USAGE_ACTION_MESSAGE = 'each usageActions entry must be 1-40 lowercase letters, digits or hyphens'

const usageActionsSchema = z
  .array(z.string().regex(/^[a-z0-9-]{1,40}$/, USAGE_ACTION_MESSAGE))
  .max(20)
  .refine((list) => new Set(list).size === list.length, {
    message: 'usageActions may not list the same action twice',
  })

const aiCostLabelsSchema = z
  .array(z.string().regex(/^[a-z0-9-]{1,32}$/, 'each aiCostLabels entry must be 1-32 lowercase letters, digits or hyphens'))
  .max(16)

const FEEDBACK_TYPES_MAX = 20
const FEEDBACK_TYPE_MAX_CHARS = 64

const feedbackTypesSchema = z
  .array(z.string().min(1).max(FEEDBACK_TYPE_MAX_CHARS))
  .min(1)
  .max(FEEDBACK_TYPES_MAX)
  .refine((list) => new Set(list).size === list.length, {
    message: 'feedbackTypes may not list the same type twice',
  })

const HANDOFF_ROWS_MAX = 20
const HANDOFF_KINDS = ['idea', 'file', 'book-extract', 'flashcards-pack', 'social-draft', 'media-offer', 'records'] as const
const HANDOFF_READS = ['trends', 'accounts', 'children'] as const
const handoffPluginId = z
  .string()
  .max(MANIFEST_VALUE_BOUNDS.pluginIdMax)
  .regex(pluginIdRegex, 'handoffs must name plugins by their id')

function handoffRows<T extends z.ZodRawShape>(shape: T, key: (row: Record<string, string>) => string) {
  return z
    .array(z.object(shape).strict())
    .max(HANDOFF_ROWS_MAX)
    .refine((rows) => new Set(rows.map((row) => key(row as Record<string, string>))).size === rows.length, {
      message: 'handoffs may not list the same row twice',
    })
    .optional()
}

const handoffsSchema = z
  .object({
    sends: handoffRows({ to: handoffPluginId, kind: z.enum(HANDOFF_KINDS) }, (row) => `${row.to}:${row.kind}`),
    accepts: handoffRows({ from: handoffPluginId, kind: z.enum(HANDOFF_KINDS) }, (row) => `${row.from}:${row.kind}`),
    answers: handoffRows({ to: handoffPluginId, read: z.enum(HANDOFF_READS) }, (row) => `${row.to}:${row.read}`),
  })
  .strict()

const UI_ANCHORS_MAX = 64
const UI_ANCHORS_EXTRA_MAX = 128
const UI_ANCHORS_TOTAL_MAX = UI_ANCHORS_MAX + UI_ANCHORS_EXTRA_MAX
const UI_ANCHORS_BYTES_MAX = 128 * 1024
const UI_ANCHOR_NAME_MAX = 120
const UI_ANCHOR_KINDS = [
  'button',
  'link',
  'input',
  'toggle',
  'tab',
  'menuitem',
  'row',
  'region',
  'composite',
  'dialog',
  'panel',
  'display',
  'select',
  'form',
] as const

function hasControlCharacter(text: string): boolean {
  return [...text].some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127
  })
}

function plainLine(maxLength: number) {
  return z
    .string()
    .min(1)
    .max(maxLength)
    .refine((text) => !hasControlCharacter(text), { message: 'must be one line of plain text' })
}

const uiAnchorSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(48)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be lowercase letters, digits and single hyphens'),
    label: plainLine(80),
    description: plainLine(300),
    kind: z.enum(UI_ANCHOR_KINDS),
    when: plainLine(120).optional(),
  })
  .strict()

const uiAnchorsSchema = z
  .array(uiAnchorSchema)
  .max(UI_ANCHORS_MAX)
  .refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length, {
    message: 'uiAnchors may not list the same id twice',
  })

const uiAnchorsExtraSchema = z
  .array(uiAnchorSchema)
  .max(UI_ANCHORS_EXTRA_MAX)
  .refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length, {
    message: 'uiAnchorsExtra may not list the same id twice',
  })

const ANCHOR_BYTES_ENCODER = new TextEncoder()

function anchorDeclarationsBytes(
  primary: readonly unknown[],
  extra: readonly unknown[],
): number {
  return ANCHOR_BYTES_ENCODER.encode(
    JSON.stringify({ uiAnchors: primary, uiAnchorsExtra: extra }),
  ).length
}

const DEEP_LINKS_MAX = 64
const DEEP_LINK_ID_MAX = 48
const DEEP_LINK_LABEL_MAX = 80
const DEEP_LINK_DESCRIPTION_MAX = 300
const DEEP_LINK_PATH_MAX = 200
const DEEP_LINK_EXAMPLE_MAX = 300
const DEEP_LINK_PARAM_NAME_MAX = 48
const DEEP_LINK_PARAMS_MAX = 16
const DEEP_LINK_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DEEP_LINK_PATH_RE =
  /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|:[A-Za-z][A-Za-z0-9]*)(?:\/(?:[a-z0-9]+(?:-[a-z0-9]+)*|:[A-Za-z][A-Za-z0-9]*))*$/
const DEEP_LINK_PARAM_NAME_RE = /^[A-Za-z][A-Za-z0-9]*$/

function deepLinkPathParams(path: string): string[] {
  return path
    .split('/')
    .filter((segment) => segment.startsWith(':'))
    .map((segment) => segment.slice(1))
}

const deepLinkParamSchema = z
  .object({
    name: z
      .string()
      .min(1)
      .max(DEEP_LINK_PARAM_NAME_MAX)
      .regex(DEEP_LINK_PARAM_NAME_RE, 'must be a letters-and-digits name that starts with a letter, such as personId'),
    description: plainLine(DEEP_LINK_DESCRIPTION_MAX),
    required: z.boolean().optional(),
  })
  .strict()

const deepLinkEntrySchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(DEEP_LINK_ID_MAX)
      .regex(DEEP_LINK_ID_RE, 'must be lowercase letters, digits and single hyphens'),
    label: plainLine(DEEP_LINK_LABEL_MAX),
    description: plainLine(DEEP_LINK_DESCRIPTION_MAX),
    path: z
      .string()
      .min(1)
      .max(DEEP_LINK_PATH_MAX)
      .regex(DEEP_LINK_PATH_RE, 'must be a path of kebab-case segments or :param placeholders, such as person/:personId'),
    params: z.array(deepLinkParamSchema).max(DEEP_LINK_PARAMS_MAX).optional(),
    mobile: z.boolean().optional(),
    example: plainLine(DEEP_LINK_EXAMPLE_MAX).optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    const inPath = new Set(deepLinkPathParams(entry.path))
    const declared = new Set((entry.params ?? []).map((param) => param.name))
    for (const name of declared) {
      if (!inPath.has(name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['params'],
          message: `"${name}" is declared in params but does not appear in path`,
        })
      }
    }
    for (const name of inPath) {
      if (!declared.has(name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['path'],
          message: `path uses ":${name}" but params does not declare it`,
        })
      }
    }
  })

const deepLinksSchema = z
  .array(deepLinkEntrySchema)
  .max(DEEP_LINKS_MAX)
  .refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length, {
    message: 'deepLinks may not list the same id twice',
  })

const LINK_CLAIMS_MAX = 20
const LINK_CLAIM_HOST_MAX = 253
const LINK_CLAIM_PATH_MAX = 200
const LINK_CLAIM_HOST_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const LINK_CLAIM_HOST_RE = new RegExp(`^${LINK_CLAIM_HOST_LABEL}(?:\\.${LINK_CLAIM_HOST_LABEL})+$`)
const LINK_CLAIM_LITERAL_SEGMENT_RE = /^[A-Za-z0-9._~-]+$/
const LINK_CLAIM_PLACEHOLDER_SEGMENT_RE = /^\{[a-z][A-Za-z0-9]*\}$/

function linkClaimPathProblem(path: string): string | null {
  if (!path.startsWith('/')) return 'path must start with "/"'
  const segments = path.slice(1).split('/')
  const bad = segments.find(
    (s) => !LINK_CLAIM_LITERAL_SEGMENT_RE.test(s) && !LINK_CLAIM_PLACEHOLDER_SEGMENT_RE.test(s),
  )
  if (bad !== undefined) return `path segment "${bad}" must be a literal or a {placeholder}`
  if (!segments.some((s) => LINK_CLAIM_LITERAL_SEGMENT_RE.test(s))) {
    return 'path needs at least one literal segment, so a claim can never cover a whole site'
  }
  return null
}

function linkClaimProblem(claim: { host: string; path: string }): string | null {
  if (claim.host.length > LINK_CLAIM_HOST_MAX || !LINK_CLAIM_HOST_RE.test(claim.host)) {
    return 'host must be an exact lowercase domain name, with no wildcard, port or user name'
  }
  if (claim.path.length > LINK_CLAIM_PATH_MAX) return 'path is too long'
  return linkClaimPathProblem(claim.path)
}

const linkClaimSchema = z
  .object({ host: z.string(), path: z.string() })
  .strict()
  .superRefine((claim, ctx) => {
    const problem = linkClaimProblem(claim)
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `linkClaims: ${problem}` })
  })

const HELP_ENTRIES_MAX = 10
const HELP_TITLE_MAX = 120
const shareHostingOrigins: ReadonlySet<string> = new Set(SHARE_HOSTING_ORIGINS)

const isSharesVideoUrl = (value: string): boolean => {
  try {
    const url = new URL(value)
    const parts = url.pathname.split('/').filter(Boolean)
    return shareHostingOrigins.has(url.origin.toLowerCase()) && parts[0] === 's' && !!parts[1]
  } catch {
    return false
  }
}

const helpTitle = z.string().trim().min(1).max(HELP_TITLE_MAX)

const liveSurfaceSchema = z
  .object({
    version: z.literal(1),
    nounKey: z.string().min(1).max(120).optional(),
    defaultNoun: z.string().min(1).max(64),
    labelKey: z.string().min(1).max(120).optional(),
    defaultLabel: z.string().min(1).max(64),
    codecVersion: z.literal(1),
    presence: z.enum(['point', 'selection', 'none']),
    ensureMethod: z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/),
    openPathTemplate: z.string().regex(/^\/[a-zA-Z0-9_/:.-]{1,128}$/),
  })
  .strict()

const helpSchema = z.object({
  articles: z.array(z.object({ title: helpTitle, url: listingUrl })).max(HELP_ENTRIES_MAX).optional(),
  videos: z
    .array(
      z.object({
        title: helpTitle,
        url: z
          .string()
          .max(MANIFEST_VALUE_BOUNDS.listingUrlMax)
          .refine(isSharesVideoUrl, 'help videos must be Omniscio Shares video links (https://shares.omniscio.com/s/<token>)'),
      }),
    )
    .max(HELP_ENTRIES_MAX)
    .optional(),
})

/**
 * Four keys below (`settings`, `storage`, `migrations`, `sdkVersion`) were
 * REQUIRED here while the host defaults or omits every one of them. That is the
 * worst direction for a validator to drift in: it rejects manifests the host
 * installs happily. Measured against the host's own bundled plugins, SIX of its
 * twelve builtins failed `amc-plugin validate` — `writer` for `storage`,
 * `virtual-pets` for `storage` and `migrations`, and four more for `sdkVersion`
 * alone (the host reads an absent `sdkVersion` as "a v1 in-process plugin").
 *
 * They now match the host: defaulted where the host defaults, optional where the
 * host is optional, so the defaulted output shape an author gets back is
 * unchanged.
 */
const PLUGIN_APPROVAL_OPERATION_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/
const PLUGIN_APPROVAL_OPERATIONS_MAX = 20
const controlCharacter = /[\p{Cc}\p{Cf}]/u

function noControlChars(value: string): boolean {
  return !controlCharacter.test(value)
}

const pluginApprovalImpactSchema = z
  .object({
    reversible: z.boolean(),
    spendsMoney: z.boolean(),
    leavesThisComputer: z.boolean(),
    riskLevel: z.enum(['low', 'medium', 'high']),
  })
  .strict()

const pluginApprovalOperationSchema = z
  .object({
    id: z.string().min(2).max(64).regex(PLUGIN_APPROVAL_OPERATION_ID_PATTERN),
    title: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine(noControlChars, { message: 'approval title must not contain control characters' }),
    summary: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(noControlChars, { message: 'approval summary must not contain control characters' }),
    targetLabel: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine(noControlChars, { message: 'approval targetLabel must not contain control characters' }),
    effect: z.string().trim().min(1).max(300).optional(),
    declineOutcome: z.string().trim().min(1).max(250).optional(),
    undoLimits: z.string().trim().min(1).max(250).optional(),
    riskReason: z.string().trim().min(1).max(250).optional(),
    recommendation: z.string().trim().min(1).max(250).optional(),
    whyNow: z.string().trim().min(1).max(250).optional(),
    impact: pluginApprovalImpactSchema.optional(),
  })
  .strict()

const pluginApprovalsSchema = z
  .array(pluginApprovalOperationSchema)
  .min(1)
  .max(PLUGIN_APPROVAL_OPERATIONS_MAX)
  .refine((operations) => new Set(operations.map((operation) => operation.id)).size === operations.length, {
    message: 'approvals may not declare the same operation id twice',
  })

export const manifestSchema = z.object({
  plugin: pluginInfoSchema,
  settings: z.array(settingSchema).default([]),
  storage: z
    .object({
      collections: z.record(sqlIdent(), collectionSchema),
      kv: z
        .object({
          agentWritable: z.boolean().optional(),
          // Host `z.boolean().optional()` (plugin-manifest-schema.ts, storage.kv).
          agentReadable: z.boolean().optional(),
          // Host `z.array(z.string().min(1).max(256)).max(64)` (plugin-manifest-schema.ts,
          // storage.kv). A trailing `*` matches a key prefix.
          agentHidden: z.array(z.string().min(1).max(256)).max(64).optional(),
        })
        .optional(),
      // Host `z.boolean().optional()` (plugin-manifest-schema.ts, storage.files).
      files: z.boolean().optional(),
      offComputerCopySetting: z.string().min(1).max(100).optional(),
    })
    .default({ collections: {} }),
  migrations: z.unknown().optional(),
  ui: uiSchema.optional(),
  keybindings: z.array(keybindingSchema).max(20).optional(),
  process: processSchema.optional(),
  agentTools: agentToolsSchema.optional(),
  localPorts: localPortsSchema.optional(),
  sdkVersion: z.string().min(1).max(50).optional(),
  backend: z.object({
    entryPoint: pluginRelativeEntryPath,
    activation: z.enum(['boot', 'on-demand']).optional(),
    resourceLimits: resourceLimitsSchema.optional(),
    timeouts: backendTimeoutsSchema.optional(),
  }).optional(),
  permissions: z.array(permissionSchema).max(PLUGIN_PERMISSIONS.length).optional(),
  cli: z.object({ endpoints: cliEndpointsSchema }).optional(),
  approvals: pluginApprovalsSchema.optional(),
  cron: z.unknown().optional(),
  // Host-real (plugin-manifest-schema.ts): without it zod strips the one switch that gives a
  // plugin's sessions their built-in tools.
  sessionTools: z.boolean().optional(),
  mobile: z.boolean().optional(),
  workspace: z.unknown().optional(),
  linkClaims: z.array(linkClaimSchema).min(1).max(LINK_CLAIMS_MAX).optional(),
  uploadHosts: z.array(uploadHostSchema).min(1).max(10).optional(),
  appReads: appReadsSchema.optional(),
  itemFolders: itemFoldersSchema.optional(),
  assistedSignIn: assistedSignInSchema.optional(),
  handoffs: handoffsSchema.optional(),
  feedbackTypes: feedbackTypesSchema.optional(),
  floor: buildFloorSchema(pluginRelativeEntryPath).optional(),
  usageActions: usageActionsSchema.optional(),
  aiCostLabels: aiCostLabelsSchema.optional(),
  uiAnchors: uiAnchorsSchema.optional(),
  uiAnchorsExtra: uiAnchorsExtraSchema.optional(),
  deepLinks: deepLinksSchema.optional(),
  help: helpSchema.optional(),
  liveSurface: liveSurfaceSchema.optional(),
  business: businessSchema.optional(),
})
  .superRefine((manifest, ctx) => {
    for (const index of undeclaredProgramRuntimes(manifest)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agentTools', 'mcpServers', index, 'runtime', 'program'],
        message: 'an agentTools server that runs a program must name a program declared in process.pinnedPrograms',
      })
    }
    for (const [index, entry] of undeclaredPathPrograms(manifest)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agentTools', 'mcpServers', index, 'programsOnPath', entry],
        message: 'every program an agentTools server puts on its path must be declared in process.pinnedPrograms',
      })
    }
    const nativePanel = manifest.ui?.nativePanel
    if (nativePanel !== undefined && nativePanel !== manifest.plugin.id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ui', 'nativePanel'],
        message: "ui.nativePanel must name this plugin's own id",
      })
    }
    if (nativePanel !== undefined && manifest.ui?.entryPoint !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ui', 'nativePanel'],
        message: 'ui.nativePanel and ui.entryPoint cannot both be set: a plugin draws one main panel',
      })
    }
    const primaryAnchors = manifest.uiAnchors ?? []
    const extraAnchors = manifest.uiAnchorsExtra ?? []
    for (const [field, list] of [
      ['uiAnchors', primaryAnchors],
      ['uiAnchorsExtra', extraAnchors],
    ] as const) {
      list.forEach((anchor, index) => {
        if (`plugin:${manifest.plugin.id}:${anchor.id}`.length > UI_ANCHOR_NAME_MAX) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field, index, 'id'],
            message: 'the full anchor name (plugin id plus this id) is too long: shorten this id',
          })
        }
      })
    }
    const extraIds = new Set(extraAnchors.map((anchor) => anchor.id))
    primaryAnchors.forEach((anchor, index) => {
      if (extraIds.has(anchor.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['uiAnchors', index, 'id'],
          message: `"${anchor.id}" is declared in both uiAnchors and uiAnchorsExtra: list an anchor id once`,
        })
      }
    })
    const anchorCount = primaryAnchors.length + extraAnchors.length
    if (anchorCount > UI_ANCHORS_TOTAL_MAX) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['uiAnchorsExtra'],
        message: `uiAnchors and uiAnchorsExtra together declare ${anchorCount} anchors; the limit is ${UI_ANCHORS_TOTAL_MAX}`,
      })
    }
    const anchorBytes = anchorDeclarationsBytes(primaryAnchors, extraAnchors)
    if (anchorBytes > UI_ANCHORS_BYTES_MAX) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['uiAnchorsExtra'],
        message: `uiAnchors and uiAnchorsExtra use ${anchorBytes} bytes of UTF-8; the limit is ${UI_ANCHORS_BYTES_MAX}`,
      })
    }
    if (manifest.floor !== undefined) {
      for (const problem of floorBlockProblems(manifest.floor, manifest.backend?.entryPoint)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['floor', ...problem.path],
          message: problem.message,
        })
      }
    }
    const assistedSignIn = manifest.assistedSignIn
    if (
      assistedSignIn?.verificationMail !== undefined &&
      !assistedSignIn.allowedOrigins.includes(assistedSignIn.verificationMail.linkOrigin)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['assistedSignIn', 'verificationMail', 'linkOrigin'],
        message: 'assistedSignIn.verificationMail.linkOrigin must be one of assistedSignIn.allowedOrigins',
      })
    }
    if (manifest.ui?.search !== undefined) {
      const search = manifest.ui.search
      const collection = manifest.storage.collections[search.collection]
      if (collection === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ui', 'search', 'collection'],
          message: `ui.search.collection names "${search.collection}", which is not a declared collection of this plugin`,
        })
      } else {
        for (const field of ['titleField', 'snippetField', 'dateField', 'sourceField'] as const) {
          if (!Object.prototype.hasOwnProperty.call(collection.columns, search[field])) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['ui', 'search', field],
              message: `ui.search.${field} names "${search[field]}", which is not a declared column of collection "${search.collection}"`,
            })
          }
        }
      }
    }
    if (manifest.business !== undefined) {
      for (const message of businessBlockProblems(manifest)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['business'], message })
      }
    }
  })

function businessCommandTypeKey(namespace: string, typeId: string): string {
  const qualified = `${namespace}.`
  return typeId.startsWith(qualified) ? typeId.slice(qualified.length) : typeId
}

interface BusinessPrivateRecordsType {
  id?: string
  privateRecords?: { flag?: string; readers?: string; follows?: { type: string; field: string } }
  fields?: Readonly<Record<string, unknown>>
}

function businessPrivateRecordsProblems(business: {
  namespace: string
  types?: Record<string, BusinessPrivateRecordsType>
}): string[] {
  const types = Object.entries(business.types ?? {})
  const idOf = (key: string, type: BusinessPrivateRecordsType): string =>
    type.id ?? `${business.namespace}.${key}`
  const declaring = new Set(
    types.filter(([, type]) => type.privateRecords !== undefined).map(([key, type]) => idOf(key, type))
  )
  return types.flatMap(([key, type]) => {
    const rule = type.privateRecords
    if (rule === undefined) return []
    const where = `type "${idOf(key, type)}" privateRecords`
    const problems = [rule.flag, rule.readers, rule.follows?.field]
      .filter((field): field is string => field !== undefined)
      .filter((field) => !Object.prototype.hasOwnProperty.call(type.fields ?? {}, field))
      .map((field) => `${where} names field "${field}", which the type does not declare`)
    if (rule.follows === undefined && (rule.flag === undefined || rule.readers === undefined)) {
      problems.push(`${where} needs both flag and readers, or a record to follow`)
    }
    if (rule.follows !== undefined && !declaring.has(rule.follows.type)) {
      problems.push(
        `${where} follows "${rule.follows.type}", which is not a type of this module with privateRecords`
      )
    }
    return problems
  })
}

function businessCompleteReadsProblems(business: {
  namespace: string
  requires?: Record<string, string>
  optionalRequires?: Record<string, string>
  requests?: Readonly<Record<string, readonly string[]>>
  types?: Record<
    string,
    {
      id?: string
      completeReads?: { command: string; types: readonly string[] }
    }
  >
  commands?: Record<string, unknown>
}): string[] {
  const problems: string[] = []
  const declared = new Set<string>()
  for (const [key, type] of Object.entries(business.types ?? {})) {
    declared.add(key)
    declared.add(type.id ?? `${business.namespace}.${key}`)
  }
  const requested = new Set(Object.values(business.requests ?? {}).flat())
  const roots = new Set([
    business.namespace,
    ...Object.keys(business.requires ?? {}),
    ...Object.keys(business.optionalRequires ?? {}),
  ])
  const commands = business.commands ?? {}
  for (const [key, type] of Object.entries(business.types ?? {})) {
    const rule = type.completeReads
    if (rule === undefined) continue
    const typeId = type.id ?? `${business.namespace}.${key}`
    if (!Object.prototype.hasOwnProperty.call(commands, rule.command)) {
      problems.push(
        `type "${typeId}" completeReads names command "${rule.command}", which the manifest does not declare`
      )
    }
    for (const reference of rule.types) {
      const root = reference.split('.')[0] ?? reference
      if (!declared.has(reference) && !requested.has(reference) && !roots.has(root)) {
        problems.push(
          `type "${typeId}" completeReads names "${reference}", which is neither a declared type, a requested type nor a required contract`
        )
      }
    }
  }
  return problems
}

interface BusinessWorkflowType {
  id?: string
  workflow?: {
    field: string
    initial_state: string
    transitions: Readonly<Record<string, readonly string[]>>
    terminal_states: readonly string[]
    conditions?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  }
  fields?: Readonly<Record<string, unknown>>
}

function businessWorkflowProblems(business: {
  namespace: string
  types?: Record<string, BusinessWorkflowType>
}): string[] {
  const problems: string[] = []
  for (const [key, type] of Object.entries(business.types ?? {})) {
    const workflow = type.workflow
    if (workflow === undefined) continue
    const typeId = type.id ?? `${business.namespace}.${key}`
    const where = `type "${typeId}" workflow`
    const fields = type.fields ?? {}
    if (!Object.prototype.hasOwnProperty.call(fields, workflow.field)) {
      problems.push(`${where} names field "${workflow.field}", which the type does not declare`)
      continue
    }
    const rawField = fields[workflow.field]
    const declared =
      typeof rawField === 'object' && rawField !== null && !Array.isArray(rawField)
        ? (rawField as Record<string, unknown>)
        : {}
    if (declared.kind !== 'enum') {
      problems.push(`${where} field "${workflow.field}" must be an enum field`)
      continue
    }
    const states = Array.isArray(declared.values)
      ? declared.values.filter((entry): entry is string => typeof entry === 'string')
      : []
    if (states.length === 0) {
      problems.push(`${where} field "${workflow.field}" must list the states its enum allows`)
      continue
    }
    const known = new Set(states)
    if (!known.has(workflow.initial_state)) {
      problems.push(`${where} must name one of the declared states`)
      continue
    }
    let refusal: string | null = null
    for (const [from, targets] of Object.entries(workflow.transitions)) {
      if (!known.has(from)) {
        refusal = 'must name a declared state'
        break
      }
      const unknown = targets.find((target) => !known.has(target))
      if (unknown !== undefined) {
        refusal = `must hold only declared states, not ${unknown}`
        break
      }
    }
    if (refusal === null) {
      for (const terminal of workflow.terminal_states) {
        if (!known.has(terminal)) {
          refusal = 'must hold only declared states'
          break
        }
      }
    }
    if (refusal === null) {
      for (const terminal of workflow.terminal_states) {
        if ((workflow.transitions[terminal] ?? []).length > 0) {
          refusal = 'a terminal state has no outgoing transitions'
          break
        }
      }
    }
    if (refusal === null) {
      for (const [from, edges] of Object.entries(workflow.conditions ?? {})) {
        for (const to of Object.keys(edges)) {
          if (!(workflow.transitions[from] ?? []).includes(to)) {
            refusal = 'must name a target state of that transition'
            break
          }
        }
        if (refusal !== null) break
      }
    }
    if (refusal !== null) problems.push(`${where} ${refusal}`)
  }
  return problems
}

function businessBlockProblems(manifest: {
  plugin: { id: string }
  storage: { collections: Record<string, unknown>; kv?: unknown }
  business?: {
    namespace: string
    requires?: Record<string, string>
    optionalRequires?: Record<string, string>
    provides?: Record<string, string>
    requests?: Readonly<Record<string, readonly string[]>>
    types?: Record<
      string,
      {
        id?: string
        commitment?: readonly string[]
        completeReads?: { command: string; types: readonly string[] }
        privateRecords?: BusinessPrivateRecordsType['privateRecords']
        workflow?: BusinessWorkflowType['workflow']
        fields?: Readonly<Record<string, unknown>>
      }
    >
    commands?: Record<string, { risk?: string; from?: string; to?: string }>
    scheduledReactions?: ReadonlyArray<{
      key: string
      command: string
      intervalMinutes: number
      types?: readonly string[]
    }>
  }
}): string[] {
  const business = manifest.business!
  const problems: string[] = []
  if (!manifest.plugin.id.startsWith(BUSINESS_PLUGIN_PREFIX) || manifest.plugin.id === BUSINESS_PLUGIN_PREFIX) {
    problems.push(
      `a business block belongs to a business module, so it is accepted only on a plugin whose id starts with "${BUSINESS_PLUGIN_PREFIX}" — rename the plugin to ${BUSINESS_PLUGIN_PREFIX}<id>, or remove the business block`
    )
  }
  const collections = Object.keys(manifest.storage.collections)
  if (collections.length > 0) {
    problems.push(
      `a business module keeps no storage of its own, because its records live in the company database and change only through core commands — remove storage.collections (declared: ${collections.join(', ')})`
    )
  }
  if (manifest.storage.kv !== undefined) {
    problems.push(
      'a business module keeps no storage of its own, so it declares no storage.kv — records live in the company database and change only through core commands'
    )
  }
  const seenTypeIds = new Map<string, string>()
  for (const [key, type] of Object.entries(business.types ?? {})) {
    const stated = type.id
    if (stated !== undefined) {
      const reserved = RESERVED_BUSINESS_TYPE_ID_PREFIXES.find((prefix) => stated.startsWith(prefix))
      if (reserved !== undefined) {
        problems.push(
          `type "${key}" states the id "${stated}", which is reserved: a manifest type may not name an id under "${reserved}"`
        )
      }
    }
    const typeId = stated ?? `${business.namespace}.${key}`
    const twin = seenTypeIds.get(typeId)
    if (twin === undefined) {
      seenTypeIds.set(typeId, key)
    } else {
      problems.push(`types "${twin}" and "${key}" both name the id "${typeId}"`)
    }
  }
  const provided = Object.keys(business.provides ?? {})
  for (const contract of Object.keys(business.requires ?? {})) {
    if (provided.includes(contract)) {
      problems.push(
        `the business block both needs and provides the contract "${contract}": a module provides the contracts it owns and needs the ones it does not`
      )
    }
  }
  for (const contract of Object.keys(business.optionalRequires ?? {})) {
    if (Object.hasOwn(business.requires ?? {}, contract)) {
      problems.push(
        `the business block both needs and optionally needs the contract "${contract}": a contract is either required or optionally required, never both`
      )
    }
    if (provided.includes(contract)) {
      problems.push(
        `the business block both optionally needs and provides the contract "${contract}": a module provides the contracts it owns and needs the ones it does not`
      )
    }
  }
  for (const [name, command] of Object.entries(business.commands ?? {})) {
    if (command.from === undefined && command.to === undefined) continue
    const typeId = name.slice(0, name.lastIndexOf('.'))
    const type = business.types?.[businessCommandTypeKey(business.namespace, typeId)]
    if (type === undefined) {
      problems.push(
        `command "${name}" moves a record between commitment states, so "${typeId}" must name one of this module's types`
      )
      continue
    }
    const states = type.commitment ?? []
    for (const [field, state] of [
      ['from', command.from],
      ['to', command.to],
    ] as const) {
      if (state !== undefined && !states.includes(state)) {
        problems.push(
          `command "${name}" names ${field} "${state}", which is not a commitment state of "${typeId}" (${states.join(', ') || 'none declared'})`
        )
      }
    }
  }
  const seenScheduledKeys = new Set<string>()
  for (const reaction of business.scheduledReactions ?? []) {
    if (seenScheduledKeys.has(reaction.key)) {
      problems.push(`scheduled reaction "${reaction.key}" is declared twice`)
    }
    seenScheduledKeys.add(reaction.key)
    const command = business.commands?.[reaction.command]
    if (command === undefined) {
      problems.push(
        `scheduled reaction "${reaction.key}" runs "${reaction.command}", which this module does not declare as its own command`
      )
      continue
    }
    if (command.risk === 'protected') {
      problems.push(
        `scheduled reaction "${reaction.key}" runs "${reaction.command}", whose risk is protected: a service principal has no person decider`
      )
    }
  }
  problems.push(...businessCompleteReadsProblems(business))
  problems.push(...businessPrivateRecordsProblems(business))
  problems.push(...businessWorkflowProblems(business))
  return problems
}

export interface ManifestValidationResult {
  valid: boolean
  errors: string[]
  manifest?: z.infer<typeof manifestSchema>
}

// The host's authorManifestProblems (shared/plugin-manifest-schema.ts). The host still LOADS such a
// manifest — its backend just never starts — so the rule belongs to authoring doors like this one,
// not to the schema.
const SDK_VERSION_REQUIRED_PROBLEM =
  'sdkVersion: Required - it selects the host worker loader, the only backend there is, so a manifest without it declares a backend that can never start'

function isNearMissBackupStorageKey(key: string): boolean {
  const lower = key.toLowerCase()
  return (
    lower.includes('backup') ||
    lower.includes('offcomputercopy') ||
    lower.includes('off_computer_copy')
  )
}

function nearMissBackupStorageKeyProblems(input: unknown): string[] {
  if (typeof input !== 'object' || input === null || !('storage' in input)) return []
  const storage = input.storage
  if (typeof storage !== 'object' || storage === null || Array.isArray(storage)) return []
  return Object.keys(storage)
    .filter((key) => key !== 'offComputerCopySetting' && isNearMissBackupStorageKey(key))
    .map(
      (key) => `storage.${key}: unknown storage key - use storage.offComputerCopySetting`
    )
}

function authorManifestProblems(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return []
  const manifest = input as Record<string, unknown>
  const sdkProblem =
    manifest.backend && !manifest.sdkVersion ? [SDK_VERSION_REQUIRED_PROBLEM] : []
  return [...sdkProblem, ...nearMissBackupStorageKeyProblems(input)]
}

export function validateManifest(input: unknown): ManifestValidationResult {
  const result = manifestSchema.safeParse(input)
  const authorProblems = authorManifestProblems(input)
  if (result.success && authorProblems.length === 0) {
    return { valid: true, errors: [], manifest: result.data }
  }
  const schemaErrors = result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
  return { valid: false, errors: [...schemaErrors, ...authorProblems] }
}
