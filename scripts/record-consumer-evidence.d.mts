export const CONSUMER_RESULTS_SCHEMA: 'omniscio.sdk-consumer-results/1'
export const CONSUMER_EVIDENCE_SCHEMA: 'omniscio.sdk-consumer-evidence/1'

export interface ConsumerResultCase {
  case: string
  result: 'pass' | 'fail'
  findingIds: string[]
}

export interface ConsumerResults {
  schema: string
  spec: string
  cases: ConsumerResultCase[]
}

export interface ConsumerFindingRecord {
  findingId: string
  spec: string
  case: string
}

export interface ConsumerCandidateEntry {
  name: string
  version: string
  integrity: string
}

export interface ConsumerEvidence {
  schema: typeof CONSUMER_EVIDENCE_SCHEMA
  classifierVersion: string
  candidate: ConsumerCandidateEntry[]
  records: ConsumerFindingRecord[]
  evidenceDigest: string
  [key: string]: unknown
}

export interface PackedCandidatePackage {
  name: string
  version: string
  tarball: Uint8Array
}

export function buildEmptyConsumerEvidence(
  candidatePackages: ReadonlyArray<PackedCandidatePackage>,
  targetVersion: string
): ConsumerEvidence
export function buildConsumerEvidence(
  results: ConsumerResults | ReadonlyArray<ConsumerResults>,
  candidatePackages: ReadonlyArray<PackedCandidatePackage>
): ConsumerEvidence
export function buildConsumerEvidenceFromPack(
  resultsInput: string | ConsumerResults | ReadonlyArray<string | ConsumerResults>,
  candidateDir: string
): Promise<ConsumerEvidence>
export function writeConsumerEvidence<T extends ConsumerEvidence>(outFile: string, record: T): T
