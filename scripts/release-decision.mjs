import { createHash } from 'node:crypto'

export const DECISION_SCHEMA = 'omniscio.sdk-release-decision/1'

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
