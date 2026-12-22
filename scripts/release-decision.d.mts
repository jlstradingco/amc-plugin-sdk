export const DECISION_SCHEMA: 'omniscio.sdk-release-decision/1'

export interface IntegrityEntry {
  name: string
  version: string
  integrity: string
}

export interface DecisionReport {
  classifierVersion: string
  reportDigest: string
  baseline?: IntegrityEntry[]
  candidate?: IntegrityEntry[]
  findings?: Array<{ id: string } & Record<string, unknown>>
  schema?: string
  severity?: string
  [key: string]: unknown
}

export interface DecisionInput {
  report: DecisionReport
  targetVersion: string
  migrationId: string
  migrationDigest: string
  toolDigest: string
  approvedBy: string
}

export interface ReleaseDecision {
  schema: typeof DECISION_SCHEMA
  classifierVersion: string
  targetVersion: string
  baseline: IntegrityEntry[]
  candidate: IntegrityEntry[]
  toolDigest: string
  migrationId: string
  migrationDigest: string
  reportDigest: string
  findingIds: string[]
  approvedBy: string
  decisionDigest: string
  [key: string]: unknown
}

export interface VerifyDecisionOptions {
  report?: DecisionReport
  targetVersion?: string
  toolDigest?: string
}

export interface VerifyDecisionResult {
  ok: boolean
  reasons: string[]
}

export type ToolDigestFileEntry =
  | string
  | Uint8Array
  | {
      path?: string
      name?: string
      bytes?: string | Uint8Array
      content?: string | Uint8Array
      data?: string | Uint8Array
    }

export type ToolDigestInput =
  | Map<string, string | Uint8Array>
  | ReadonlyArray<ToolDigestFileEntry>
  | Record<string, string | Uint8Array>

export function canonicalJson(value: unknown): string
export function sha256Hex(textOrBuffer: string | Uint8Array): string
export function toolDigest(files: ToolDigestInput): string
export function buildDecision(input: DecisionInput): ReleaseDecision
export function compareSemver(a: ReadonlyArray<number>, b: ReadonlyArray<number>): -1 | 0 | 1
export function parseSemverExact(version: string): [number, number, number] | null
export function compareSemverStrings(left: string, right: string): number
export function verifyDecision(decision: unknown, options?: VerifyDecisionOptions): VerifyDecisionResult

export const MIGRATION_SCHEMA: 'omniscio.sdk-release-migration/1'

export interface MigrationFindingRecord {
  findingId: string
  reason: string
  migration: string
  [key: string]: unknown
}

export interface MigrationRecord {
  schema: string
  targetVersion: string
  migrationId: string
  notes: string
  findings: MigrationFindingRecord[]
  [key: string]: unknown
}

export interface ParsedMigrationRecord {
  ok: boolean
  reasons: string[]
  record: MigrationRecord | null
  digest: string | null
}

export function decisionToolDigests(input: {
  compareModule: string
  decisionModule: string
  read?: (path: string) => string | Uint8Array
}): string[]
export function migrationDigestOf(record: unknown): string
export function parseMigrationRecord(input: unknown, options?: { targetVersion?: string }): ParsedMigrationRecord
export function verifyMajorAcceptance(input?: {
  report?: unknown
  targetVersion?: unknown
  decision?: unknown
  migration?: unknown
  bump?: unknown
}): { ok: boolean; reasons: string[] }
