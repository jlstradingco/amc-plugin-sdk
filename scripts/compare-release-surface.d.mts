export const CLASSIFIER_VERSION: 'sdk-compat/1'
export const SEVERITIES: Array<'none' | 'patch' | 'minor' | 'major' | 'hold'>

export type ReleaseSeverity = 'none' | 'patch' | 'minor' | 'major' | 'hold'

export interface PackedPackage {
  name: string
  version: string
  tarball: Uint8Array
}

export interface ReleaseFinding {
  id: string
  package: string
  kind: string
  path: string
  detail: string
  severity: ReleaseSeverity
  needsEvidence: boolean
  evidence?: { spec: string; case: string }
  [key: string]: unknown
}

export interface GateEvidenceSummary {
  status: string
  version?: string
  digest?: string
}

export interface HostGatesEvidence {
  baseline: GateEvidenceSummary
  candidate: GateEvidenceSummary
}

export interface ReleaseReport {
  schema: 'omniscio.sdk-release-report/1'
  classifierVersion: typeof CLASSIFIER_VERSION
  baseline: Array<{ name: string; version: string; integrity: string }>
  candidate: Array<{ name: string; version: string; integrity: string }>
  hostGates: HostGatesEvidence
  findings: ReleaseFinding[]
  severity: ReleaseSeverity
  reportDigest: string
  [key: string]: unknown
}

export interface CompareReleaseSurfaceInput {
  baseline: ReadonlyArray<PackedPackage>
  candidate: ReadonlyArray<PackedPackage>
  baselineGates?: unknown
  candidateGates?: unknown
  evidence?: unknown
}

export interface ConsumerCandidateEntry {
  name: string
  version: string
  integrity: string
}

export interface BumpReportLike {
  findings?: ReadonlyArray<{ severity?: string }>
  severity?: string
}

export function canonicalJson(value: unknown): string
export function canonicalPackageDigest(tarball: Uint8Array): string
export function versionedPackageDigest(tarball: Uint8Array, fromVersion: string, toVersion: string): string
export function consumerEvidenceCandidate(evidence: unknown): ConsumerCandidateEntry[] | null
export function compareReleaseSurface(input: CompareReleaseSurfaceInput): ReleaseReport
export function requiredBump(report: BumpReportLike | null | undefined): ReleaseSeverity
export function nextVersion(baselineVersion: string, report: BumpReportLike | null | undefined): string | null
export function loadPackedSet(dir: string): Promise<PackedPackage[]>
