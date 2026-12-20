import { canonicalJson, sha256Hex } from './release-decision.mjs'

export const CONSUMER_RESULTS_SCHEMA = 'omniscio.sdk-consumer-results/1'
export const CONSUMER_EVIDENCE_SCHEMA = 'omniscio.sdk-consumer-evidence/1'
export const CONSUMER_EVIDENCE_SPEC_RE =
  /^(?:tests|plugin-sdk)\/(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._@/-]+\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/
export const CONSUMER_FINDING_ID_RE = /^[0-9a-f]{16}$/
export const CONSUMER_DIGEST_RE = /^[0-9a-f]{64}$/

function compareStrings(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

export function validateConsumerEvidenceRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, reason: 'consumer evidence record must be an object' }
  }
  if (typeof record.findingId !== 'string' || !CONSUMER_FINDING_ID_RE.test(record.findingId)) {
    return { ok: false, reason: 'consumer evidence record has an invalid findingId' }
  }
  if (typeof record.spec !== 'string' || !CONSUMER_EVIDENCE_SPEC_RE.test(record.spec)) {
    return { ok: false, reason: 'consumer evidence record spec must be a repo-relative executed spec' }
  }
  if (typeof record.case !== 'string' || record.case === '') {
    return { ok: false, reason: 'consumer evidence record needs a case' }
  }
  return { ok: true, record: { findingId: record.findingId, spec: record.spec, case: record.case } }
}

function parseEvidenceCandidate(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { ok: false, reason: 'consumer evidence candidate must be a non-empty array' }
  }
  const candidate = []
  const names = new Set()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, reason: 'consumer evidence candidate entry must be an object' }
    }
    if (
      typeof entry.name !== 'string' || entry.name === '' ||
      typeof entry.version !== 'string' || entry.version === '' ||
      typeof entry.integrity !== 'string' || entry.integrity === ''
    ) {
      return { ok: false, reason: 'consumer evidence candidate entries need name, version and integrity' }
    }
    if (names.has(entry.name)) {
      return { ok: false, reason: `consumer evidence candidate lists ${entry.name} more than once` }
    }
    names.add(entry.name)
    candidate.push({ name: entry.name, version: entry.version, integrity: entry.integrity })
  }
  candidate.sort((left, right) => compareStrings(left.name, right.name))
  return { ok: true, candidate }
}

function parseEvidenceRecords(evidence) {
  if (!Array.isArray(evidence.records)) {
    return { ok: false, reason: 'consumer evidence records must be an array' }
  }
  if (typeof evidence.evidenceDigest !== 'string' || !CONSUMER_DIGEST_RE.test(evidence.evidenceDigest)) {
    return { ok: false, reason: 'consumer evidence evidenceDigest is malformed' }
  }
  const unsigned = { ...evidence }
  delete unsigned.evidenceDigest
  if (sha256Hex(canonicalJson(unsigned)) !== evidence.evidenceDigest) {
    return { ok: false, reason: 'consumer evidence digest mismatch' }
  }
  const records = []
  for (const record of evidence.records) {
    const parsed = validateConsumerEvidenceRecord(record)
    if (!parsed.ok) return parsed
    records.push(parsed.record)
  }
  return { ok: true, records }
}

export function parseConsumerEvidenceDocument(evidence, classifierVersion) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return { ok: false, reason: 'consumer evidence must be a JSON object' }
  }
  if (evidence.schema !== CONSUMER_EVIDENCE_SCHEMA) {
    return { ok: false, reason: `consumer evidence schema must be ${CONSUMER_EVIDENCE_SCHEMA}` }
  }
  if (evidence.classifierVersion !== classifierVersion) {
    return { ok: false, reason: `consumer evidence classifierVersion must be ${classifierVersion}` }
  }
  const candidate = parseEvidenceCandidate(evidence.candidate)
  if (!candidate.ok) return candidate
  const records = parseEvidenceRecords(evidence)
  if (!records.ok) return records
  return { ok: true, candidate: candidate.candidate, records: records.records }
}
