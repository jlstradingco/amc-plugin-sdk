import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const DECISION_SCHEMA = 'omniscio.sdk-release-decision/1'
export const MIGRATION_SCHEMA = 'omniscio.sdk-release-migration/1'
const MIGRATION_TEXT_MAX = 4000
const MIGRATION_NOTES_MAX = 12000
const MIGRATION_ID_MAX = 200
const MIGRATION_KEYS = ['schema', 'targetVersion', 'migrationId', 'notes', 'findings']
const MIGRATION_FINDING_KEYS = ['findingId', 'reason', 'migration']

function canonicalValue(value) {
  if (value === undefined) return null
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalValue(value[key])
    }
    return out
  }
  return value
}

export function canonicalJson(value) {
  return JSON.stringify(canonicalValue(value))
}

export function sha256Hex(textOrBuffer) {
  return createHash('sha256').update(textOrBuffer).digest('hex')
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (typeof value === 'string') return Buffer.from(value, 'utf8')
  throw new Error('toolDigest files must contain Buffers, Uint8Arrays or strings')
}

function fileEntries(files) {
  if (files instanceof Map) {
    return [...files.entries()].map(([key, value]) => ({ path: String(key), bytes: toBuffer(value) }))
  }
  if (Array.isArray(files)) {
    return files.map((item) => {
      if (Buffer.isBuffer(item) || item instanceof Uint8Array || typeof item === 'string') {
        return { path: '', bytes: toBuffer(item) }
      }
      if (item && typeof item === 'object') {
        const content = item.bytes ?? item.content ?? item.data ?? ''
        return { path: String(item.path ?? item.name ?? ''), bytes: toBuffer(content) }
      }
      throw new Error('toolDigest files entry must be bytes or an object with path and bytes')
    })
  }
  if (files && typeof files === 'object') {
    return Object.keys(files).sort().map((key) => ({ path: key, bytes: toBuffer(files[key]) }))
  }
  throw new Error('toolDigest needs a Map, array or object of files')
}

export function toolDigest(files) {
  const entries = fileEntries(files)
  if (entries.every((entry) => entry.path !== '')) {
    entries.sort((a, b) => compareStrings(a.path, b.path))
  }
  const hash = createHash('sha256')
  for (const entry of entries) {
    hash.update(entry.path)
    hash.update('\0')
    hash.update(String(entry.bytes.length))
    hash.update('\0')
    hash.update(entry.bytes)
  }
  return hash.digest('hex')
}

function pickIntegrity(entries) {
  if (!Array.isArray(entries)) return []
  return entries
    .map((entry) => ({ name: entry.name, version: entry.version, integrity: entry.integrity }))
    .sort((a, b) => compareStrings(String(a.name), String(b.name)))
}

export function decisionToolDigests({ compareModule, decisionModule, read = readFileSync }) {
  const compareBytes = read(compareModule)
  const decisionBytes = read(decisionModule)
  return [...new Set([
    toolDigest([compareModule, decisionModule]),
    toolDigest([compareBytes, decisionBytes]),
    toolDigest(new Map([[compareModule, compareBytes], [decisionModule, decisionBytes]])),
    toolDigest({ 'compare-release-surface.mjs': compareBytes, 'release-decision.mjs': decisionBytes })
  ])]
}

export function buildDecision({ report, targetVersion, migrationId, migrationDigest, toolDigest: toolDigestValue, approvedBy }) {
  if (!report || typeof report !== 'object') throw new Error('buildDecision needs a report')
  const findingIds = Array.isArray(report.findings) ? report.findings.map((finding) => finding.id).sort() : []
  const record = {
    schema: DECISION_SCHEMA,
    classifierVersion: report.classifierVersion,
    targetVersion,
    baseline: pickIntegrity(report.baseline),
    candidate: pickIntegrity(report.candidate),
    toolDigest: toolDigestValue,
    migrationId,
    migrationDigest,
    reportDigest: report.reportDigest,
    findingIds,
    approvedBy
  }
  return { ...record, decisionDigest: sha256Hex(canonicalJson(record)) }
}

function sameIntegrity(left, right) {
  return canonicalJson(pickIntegrity(left)) === canonicalJson(pickIntegrity(right))
}

function sameStrings(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return false
  const a = [...left].map(String).sort()
  const b = [...right].map(String).sort()
  if (a.length !== b.length) return false
  return a.every((value, index) => value === b[index])
}

function semverParts(version) {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? ''))
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function compareSemver(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] < b[index] ? -1 : 1
  }
  return 0
}

export function parseSemverExact(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? '').trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function compareSemverStrings(left, right) {
  const a = parseSemverExact(left)
  const b = parseSemverExact(right)
  if (!a || !b) return String(left).localeCompare(String(right))
  return compareSemver(a, b)
}

function lowerThanAnyBaseline(targetVersion, baselineEntries) {
  const target = semverParts(targetVersion)
  if (!target || !Array.isArray(baselineEntries)) return false
  for (const entry of baselineEntries) {
    const base = semverParts(entry?.version)
    if (base && compareSemver(target, base) < 0) return true
  }
  return false
}

function hasOnlyKeys(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return canonicalJson(Object.keys(value).sort()) === canonicalJson([...expected].sort())
}

function nonEmptyText(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function migrationRecordProblems(record, targetVersion) {
  const reasons = []
  if (!hasOnlyKeys(record, MIGRATION_KEYS)) {
    reasons.push(`migration record keys must be ${MIGRATION_KEYS.join(', ')}`)
    return reasons
  }
  if (record.schema !== MIGRATION_SCHEMA) reasons.push(`migration record schema must be ${MIGRATION_SCHEMA}`)
  if (parseSemverExact(record.targetVersion) === null) reasons.push('migration record targetVersion must be a semver version')
  if (targetVersion !== undefined && record.targetVersion !== targetVersion) {
    reasons.push(`migration record targetVersion ${String(record.targetVersion)} does not match ${targetVersion}`)
  }
  if (!nonEmptyText(record.migrationId, MIGRATION_ID_MAX)) reasons.push('migration record migrationId must be a non-empty string')
  if (!nonEmptyText(record.notes, MIGRATION_NOTES_MAX)) reasons.push('migration record notes must be a non-empty string')
  if (!Array.isArray(record.findings) || record.findings.length === 0) {
    reasons.push('migration record findings must be a non-empty array')
    return reasons
  }
  const seen = new Set()
  record.findings.forEach((entry, index) => {
    const label = `migration record findings[${index}]`
    if (!hasOnlyKeys(entry, MIGRATION_FINDING_KEYS)) {
      reasons.push(`${label} keys must be ${MIGRATION_FINDING_KEYS.join(', ')}`)
      return
    }
    if (!nonEmptyText(entry.findingId, MIGRATION_ID_MAX)) reasons.push(`${label}.findingId must be a non-empty string`)
    else if (seen.has(entry.findingId)) reasons.push(`${label}.findingId ${entry.findingId} is duplicated`)
    else seen.add(entry.findingId)
    if (!nonEmptyText(entry.reason, MIGRATION_TEXT_MAX)) reasons.push(`${label}.reason must be a non-empty string`)
    if (!nonEmptyText(entry.migration, MIGRATION_TEXT_MAX)) reasons.push(`${label}.migration must be a non-empty string`)
  })
  return reasons
}

export function migrationDigestOf(record) {
  return sha256Hex(canonicalJson(record))
}

export function parseMigrationRecord(input, { targetVersion } = {}) {
  let record = input
  if (typeof input === 'string') {
    try {
      record = JSON.parse(input)
    } catch (error) {
      return { ok: false, reasons: [`migration record is not valid JSON: ${error.message}`], record: null, digest: null }
    }
  }
  const reasons = migrationRecordProblems(record, targetVersion)
  if (reasons.length > 0) return { ok: false, reasons, record: null, digest: null }
  return { ok: true, reasons: [], record, digest: migrationDigestOf(record) }
}

export function verifyMajorAcceptance({ report, targetVersion, decision, migration, bump } = {}) {
  const reasons = []
  if (!report || typeof report !== 'object') return { ok: false, reasons: ['comparator report is missing'] }
  if (typeof targetVersion !== 'string' || targetVersion === '') reasons.push('target version is missing')
  const resolvedBump = typeof bump === 'string' ? bump : 'unknown'
  if (resolvedBump !== 'major') reasons.push(`report requires a ${resolvedBump} bump, not an intended major`)
  if (report.severity !== 'major') reasons.push(`report severity is ${String(report.severity)}, not major`)
  const findings = Array.isArray(report.findings) ? report.findings : []
  for (const finding of findings) {
    const label = finding?.id ?? finding?.path ?? 'unknown finding'
    if (finding?.severity === 'hold' || finding?.severity === 'unknown') {
      reasons.push(`${label} is ${finding.severity}, not a confirmed major`)
    }
    if (finding?.needsEvidence === true && finding?.severity !== 'major') {
      reasons.push(`${label} needs executed consumer evidence`)
    }
  }
  const target = parseSemverExact(targetVersion)
  const baseline = Array.isArray(report.baseline) ? report.baseline : []
  const baselineVersions = baseline.map((entry) => entry?.version).filter((version) => typeof version === 'string')
  if (target === null) reasons.push(`target version ${String(targetVersion)} is not a semver version`)
  else if (baseline.length === 0) reasons.push('report has no baseline packages')
  else {
    const baselineParts = baseline.map((entry) => parseSemverExact(entry?.version))
    if (baselineParts.some((parts) => parts === null)) reasons.push('baseline package version is not a semver version')
    else if (!baselineParts.every((parts) => target[0] > parts[0])) {
      reasons.push(`target ${targetVersion} is not a new major over baseline ${[...new Set(baselineVersions)].join(', ')}`)
    }
  }
  const candidate = Array.isArray(report.candidate) ? report.candidate : []
  if (candidate.length > 0 && candidate.some((entry) => entry?.version !== targetVersion)) {
    reasons.push(`candidate package versions do not all equal ${String(targetVersion)}`)
  }
  if (!decision || typeof decision !== 'object') reasons.push('decision is missing for an intended major')
  if (!migration || typeof migration !== 'object') {
    reasons.push(`migration record is missing for ${String(targetVersion)}`)
    return { ok: false, reasons: [...new Set(reasons)] }
  }
  const migrationProblems = migrationRecordProblems(migration, targetVersion)
  if (migrationProblems.length > 0) reasons.push(...migrationProblems)
  if (decision && typeof decision === 'object') {
    if (typeof decision.migrationId !== 'string' || decision.migrationId !== migration.migrationId) {
      reasons.push('decision migrationId does not match the migration record')
    }
    if (migrationProblems.length === 0 && decision.migrationDigest !== migrationDigestOf(migration)) {
      reasons.push('decision migrationDigest does not match the migration record digest')
    }
  }
  const majorIds = findings.filter((finding) => finding?.severity === 'major').map((finding) => String(finding.id)).sort()
  if (majorIds.length === 0) reasons.push('report has no major findings for an intended major')
  const decisionIds = Array.isArray(decision?.findingIds) ? decision.findingIds.map(String) : []
  const unlisted = majorIds.filter((id) => !decisionIds.includes(id))
  if (unlisted.length > 0) reasons.push(`decision does not list major findings: ${unlisted.join(', ')}`)
  if (migrationProblems.length === 0) {
    const covered = migration.findings.map((entry) => entry.findingId).sort()
    const missing = majorIds.filter((id) => !covered.includes(id))
    const extra = covered.filter((id) => !majorIds.includes(id))
    if (missing.length > 0) reasons.push(`migration record does not cover major findings: ${missing.join(', ')}`)
    if (extra.length > 0) reasons.push(`migration record lists findings that are not major in the report: ${extra.join(', ')}`)
  }
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] }
}

export function verifyDecision(decision, { report, targetVersion, toolDigest: expectedToolDigest } = {}) {
  const reasons = []
  if (!decision || typeof decision !== 'object') return { ok: false, reasons: ['decision is not an object'] }
  if (decision.schema !== DECISION_SCHEMA) reasons.push(`wrong schema: ${String(decision.schema)}`)
  const unsigned = { ...decision }
  delete unsigned.decisionDigest
  if (typeof decision.decisionDigest !== 'string' || decision.decisionDigest !== sha256Hex(canonicalJson(unsigned))) {
    reasons.push('decisionDigest mismatch')
  }
  if (!report || typeof report !== 'object') {
    reasons.push('report is missing')
    return { ok: false, reasons }
  }
  if (decision.classifierVersion !== report.classifierVersion) reasons.push('classifierVersion mismatch')
  if (decision.reportDigest !== report.reportDigest) reasons.push('report digest mismatch')
  if (!sameIntegrity(decision.baseline, report.baseline)) reasons.push('baseline integrity mismatch')
  if (!sameIntegrity(decision.candidate, report.candidate)) reasons.push('candidate integrity mismatch')
  const findingIds = Array.isArray(report.findings) ? report.findings.map((finding) => finding.id) : []
  if (!sameStrings(decision.findingIds, findingIds)) reasons.push('finding set mismatch')
  if (targetVersion !== undefined && decision.targetVersion !== targetVersion) reasons.push('targetVersion mismatch')
  if (lowerThanAnyBaseline(decision.targetVersion, report.baseline)) reasons.push('targetVersion below baseline')
  if (expectedToolDigest !== undefined && decision.toolDigest !== expectedToolDigest) reasons.push('toolDigest mismatch')
  return { ok: reasons.length === 0, reasons }
}
