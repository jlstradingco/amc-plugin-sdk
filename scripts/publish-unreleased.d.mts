import type { HostFetchLike } from './host-evidence.mjs'

export {
  HOST_EVIDENCE_DIR,
  HOST_EVIDENCE_SCHEMA,
  HOST_FIRST_REPORT_SCHEMA,
  PublishRefusedError,
  SDK_ROOT,
  assertHostFirst,
  checkHostFirst,
  compareVersions,
  hostEvidenceFiles
} from './host-evidence.mjs'

export const PACKAGE_DIRS: readonly ['packages/sdk', 'packages/dev-shell', 'packages/cli']
export const SDK_PACKAGE_NAMES: readonly ['@omniscio/plugin-sdk', '@omniscio/plugin-dev-shell', '@omniscio/plugin-cli']
export const VERSION_PACKAGE_FILES: Readonly<Record<string, string>>
export const DIGEST_MANIFEST_NAME: 'artifact-digests.json'
export const PACKED_MANIFEST_SCHEMA: 'omniscio.sdk-packed-artifacts/1'
export const REGISTRY_LAG_ATTEMPTS: 6
export const REGISTRY_LAG_DELAY_MS: 10_000
export const PUBLISH_SETTLE_ATTEMPTS: number
export const PUBLISH_SETTLE_DELAY_MS: number
export const RELEASE_RETRY_SCHEMA: 'omniscio.sdk-release-retry/1'
export const RELEASE_RETRY_DIR: 'release-retries'
export const RELEASE_RETRY_MAX_ATTEMPTS: 3
export const CONSUMER_EVIDENCE_DIR: 'release-data/consumer-evidence'

export interface PackageInfo {
  dir: string
  name: string
  version: string
}

export interface ToolRunResult {
  status: number | null
  stdout?: string | null
  stderr?: string | null
  error?: unknown
}

export type ToolRunner = (command: string, args: string[], cwd: string) => ToolRunResult
export type ReadFileFn = (file: string) => Buffer

export interface PackedManifest {
  name?: unknown
  version?: unknown
  dependencies?: Record<string, unknown>
  peerDependencies?: Record<string, unknown>
  optionalDependencies?: Record<string, unknown>
  devDependencies?: Record<string, unknown>
  [key: string]: unknown
}

export interface WorkspaceManifestLike {
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  [key: string]: unknown
}

export interface IntegrityEntry {
  name: string
  version: string
  integrity: string
}

export interface ReleaseRetryRecordInput {
  targetVersion: string
  candidate: ReadonlyArray<IntegrityEntry>
  baseline: ReadonlyArray<IntegrityEntry>
  decisionDigest?: string | null
  attempt: number
  previousDigest?: string | null
}

export interface ReleaseRetryRecord {
  schema: typeof RELEASE_RETRY_SCHEMA
  targetVersion: string
  candidateKey: string
  candidate: IntegrityEntry[]
  baseline: IntegrityEntry[]
  decisionDigest: string | null
  attempt: number
  previousDigest: string | null
  recordDigest: string
}

export interface ValidateReleaseRetryExpected {
  targetVersion: string
  candidate: ReadonlyArray<IntegrityEntry>
  baseline: ReadonlyArray<IntegrityEntry>
  decisionDigest: string | null
}

export interface ValidateReleaseRetryResult {
  ok: boolean
  reasons: string[]
}

export interface CompatibilityFinding {
  id?: string
  package?: string
  kind?: string
  path?: string
  detail?: string
  severity?: string
  needsEvidence?: boolean
  evidence?: unknown
  [key: string]: unknown
}

export interface CompatibilityReport {
  schema?: string
  classifierVersion?: string
  baseline?: unknown
  candidate?: unknown
  hostGates?: unknown
  findings?: CompatibilityFinding[]
  severity?: string
  reportDigest?: string
  [key: string]: unknown
}

export interface RegistryView {
  versions: string[]
  tarball: (version: string) => Promise<Buffer | null> | Buffer | null
}

export type RegistryReader = (name: string) => Promise<RegistryView> | RegistryView

export interface PublishUnreleasedOptions {
  root?: string
  dryRun?: boolean
  fromArtifacts?: string | null
  decisionPath?: string | null
  migrationPath?: string | null
  run?: ToolRunner
  read?: ReadFileFn
  log?: (line: string) => void
  outDir?: string
  registryTarball?: ((pkg: Pick<PackageInfo, 'name' | 'version'> & { dir?: string }) => Buffer) | null
  sleep?: (ms: number) => void
  settleAttempts?: number
  settleDelayMs?: number
  stagingTag?: (version: string) => string
}

export interface PublishOutcome {
  missing: string[]
  packed: string[]
  handled: string[]
}

export interface PublishVerifiedOptions {
  root?: string
  fromArtifacts?: string | null
  decisionPath?: string | null
  migrationPath?: string | null
  dryRun?: boolean
  run?: ToolRunner
  read?: ReadFileFn
  log?: (line: string) => void
  readRegistry?: RegistryReader | null
  sleep?: (ms: number) => void | Promise<void>
  toolDigest?: string | (() => string)
  stagingTag?: (version: string) => string
  requireHostFirst?: boolean
  hostEvidenceDir?: string | null
  fetchImpl?: HostFetchLike
}

export interface PublishVerifiedOutcome {
  published: string[]
  resumed: string[]
  promoted: string[]
  skipped: string[]
}

export function consumerEvidenceFile(root: string, targetVersion: string): string
export function releaseRetryKey(targetVersion: string, candidate: ReadonlyArray<IntegrityEntry>): string
export function buildReleaseRetryRecord(input: ReleaseRetryRecordInput): ReleaseRetryRecord
export function validateReleaseRetryRecord(record: unknown, expected: ValidateReleaseRetryExpected): ValidateReleaseRetryResult
export function readPackage(root: string, dir: string): PackageInfo
export function isPublished(result: ToolRunResult, pkg: PackageInfo): boolean
export function tarballName(pkg: Pick<PackageInfo, 'name' | 'version'> & { dir?: string }): string
export function packedManifest(tarball: Uint8Array): PackedManifest
export function workspaceRanges(manifest: WorkspaceManifestLike): string[]
export function assertPackedTarball(pkg: Pick<PackageInfo, 'name' | 'version'> & { dir?: string }, tarball: Uint8Array): PackedManifest
export function publishedVersions(
  pkg: PackageInfo,
  options?: { root?: string; run?: ToolRunner }
): string[]
export function runTool(command: string, args: string[], cwd: string): ToolRunResult
export function packAndCheck(
  pkg: PackageInfo,
  options: { root: string; run: ToolRunner; outDir: string; read: ReadFileFn }
): string
export function sha512Integrity(bytes: Uint8Array): string
export function compatibilityProblems(report: CompatibilityReport | null | undefined): string[]
export function publishUnreleased(options?: PublishUnreleasedOptions): PublishOutcome
export function defaultReadRegistry(options: {
  root?: string
  run: ToolRunner
  read: ReadFileFn
}): RegistryReader
export function publishVerified(options?: PublishVerifiedOptions): Promise<PublishVerifiedOutcome>

export const DEFAULT_MIGRATIONS_DIR: string
