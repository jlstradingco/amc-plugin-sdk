export { sha256Hex } from './release-decision.mjs'

export const SDK_ROOT: string
export const HOST_EVIDENCE_SCHEMA: 'omniscio.host-sdk-evidence/1'
export const HOST_FIRST_REPORT_SCHEMA: 'omniscio.host-first-check/1'
export const HOST_EVIDENCE_DIR: 'host-release-evidence'
export const HOST_FACTS_ASSET: 'host-sdk-facts.json'
export const HOST_RELEASES_API: string
export const SEMVER_PATTERN: RegExp
export const HOST_SHA512_MIN: 64
export const SOURCE_SHA_PATTERN: RegExp
export const ARTIFACT_NAME_PATTERN: RegExp
export const SHA512_PATTERN: RegExp

export type HostChannel = 'stable' | 'experimental'

export interface HostEvidenceRelease {
  feedUrl: string
  version: string
  artifact: string
  sha512: string
  tag: string
  sourceSha: string
  feedSha256: string
  factsAsset: string
  factsSha256: string
}

export interface HostEvidenceProvenance {
  releaseId: number
  publishedAt: string
}

export interface HostEvidenceSdk {
  version: string
  factsPath: string
  packagedFacts: string
}

export interface HostEvidenceDocument {
  schema: typeof HOST_EVIDENCE_SCHEMA
  hostVersion: string
  channel: HostChannel
  release: HostEvidenceRelease
  provenance: HostEvidenceProvenance
  sdk: HostEvidenceSdk
}

export interface HostEvidenceShapeValid {
  problems: []
  release: HostEvidenceRelease
  sdk: HostEvidenceSdk
  provenance: HostEvidenceProvenance
  hostVersion: string
  channel: HostChannel
}

export interface HostEvidenceShapeInvalid {
  problems: [string, ...string[]]
  release?: unknown
  sdk?: unknown
  provenance?: unknown
  hostVersion?: unknown
  channel?: unknown
}

export type HostEvidenceShape = HostEvidenceShapeValid | HostEvidenceShapeInvalid

export interface HostEvidenceFile {
  name: string
  text: string
}

export interface HostEvidenceHostSummary {
  hostVersion: string
  sdkVersion: string
  file: string
  feedUrl?: string
}

export interface HostEligibilityMatch {
  hostVersion: string
  sdkVersion: string
  file: string
}

export interface HostEligibilityReport {
  schema: typeof HOST_FIRST_REPORT_SCHEMA
  ok: boolean
  sdkVersion: string | undefined
  evidenceDir: string | null
  hosts: HostEvidenceHostSummary[]
  matched: HostEligibilityMatch | null
  reasons: string[]
}

export interface FetchResponseLike {
  ok?: boolean
  status?: number
  text(): Promise<string>
}

export type HostFetchLike = (url: string, init?: RequestInit) => Promise<FetchResponseLike>

export type HostReadFileLike = (path: string, encoding?: string) => string | Buffer

export interface CheckHostEligibilityOptions {
  sdkVersion: string
  files?: HostEvidenceFile[]
  fetchImpl?: HostFetchLike
  evidenceDir?: string | null
}

export interface CheckHostFirstOptions {
  root?: string
  sdkVersion?: string | null
  evidenceDir?: string | null
  fetchImpl?: HostFetchLike
  read?: HostReadFileLike
  files?: HostEvidenceFile[] | null
}

export class PublishRefusedError extends Error {
  reasons: string[]
  constructor(message: string, reasons?: string[])
}

export function compareVersions(left: string, right: string): number
export function hostEvidenceFileName(hostVersion: string): string
export function hostAssetUrl(hostVersion: string, name: string): string
export function hostFeedName(hostVersion: string): 'exp.yml' | 'rc.yml' | 'latest.yml'
export function hostChannel(hostVersion: string): HostChannel
export function hostFieldText(feedText: string, key: string): string | null
export function hostFactsShapeProblems(facts: unknown): string[]
export function hostEvidenceShape(evidence: unknown): HostEvidenceShape
export function hostEvidenceFiles(dir: string, read?: HostReadFileLike): HostEvidenceFile[]
export function checkHostEligibility(options: CheckHostEligibilityOptions): Promise<HostEligibilityReport>
export function checkHostFirst(options?: CheckHostFirstOptions): Promise<HostEligibilityReport>
export function assertHostFirst(options?: CheckHostFirstOptions): Promise<HostEligibilityReport>
