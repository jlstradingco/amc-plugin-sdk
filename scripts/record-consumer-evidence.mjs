// @script what="Builds the public-safe consumer evidence record for the SDK release comparator from executed consumer rehearsal results and the packed candidate tarballs." kind="entrypoint" owner="plugin-sdk"
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CLASSIFIER_VERSION,
  canonicalPackageDigest,
  loadPackedSet,
  versionedPackageDigest
} from './compare-release-surface.mjs'
import { canonicalJson, sha256Hex } from './release-decision.mjs'
import {
  CONSUMER_EVIDENCE_SCHEMA,
  CONSUMER_EVIDENCE_SPEC_RE,
  CONSUMER_FINDING_ID_RE,
  CONSUMER_RESULTS_SCHEMA
} from './release-evidence-schema.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
export { CONSUMER_EVIDENCE_SCHEMA, CONSUMER_RESULTS_SCHEMA }

function compareStrings(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

function validateResultEntry(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('consumer result case must be an object')
  if (typeof entry.case !== 'string' || entry.case === '') {
    throw new Error('consumer result case needs a name')
  }
  if (entry.result !== 'pass' && entry.result !== 'fail') {
    throw new Error(`consumer result case ${entry.case} needs result pass or fail`)
  }
  if (!Array.isArray(entry.findingIds)) {
    throw new Error(`consumer result case ${entry.case} needs findingIds`)
  }
}

function collectCaseFindings(entry, spec, records, seen) {
  for (const findingId of entry.findingIds) {
    if (typeof findingId !== 'string' || !CONSUMER_FINDING_ID_RE.test(findingId)) {
      throw new Error(`consumer result case ${entry.case} has an invalid finding id`)
    }
    if (entry.result !== 'pass') continue
    const key = `${findingId}\0${spec}\0${entry.case}`
    if (seen.has(key)) continue
    seen.add(key)
    records.push({ findingId, spec, case: entry.case })
  }
}

function collectResults(results, records, seen) {
  if (!results || typeof results !== 'object' || Array.isArray(results)) {
    throw new Error('consumer results must be an object')
  }
  if (results.schema !== CONSUMER_RESULTS_SCHEMA) {
    throw new Error(`consumer results schema must be ${CONSUMER_RESULTS_SCHEMA}`)
  }
  if (typeof results.spec !== 'string' || !CONSUMER_EVIDENCE_SPEC_RE.test(results.spec)) {
    throw new Error('consumer results need a repo-relative executed spec')
  }
  if (!Array.isArray(results.cases)) throw new Error('consumer results cases must be an array')
  for (const entry of results.cases) {
    validateResultEntry(entry)
    collectCaseFindings(entry, results.spec, records, seen)
  }
}

function normalizeResults(resultsInput) {
  const list = Array.isArray(resultsInput) ? resultsInput : [resultsInput]
  if (list.length === 0) throw new Error('consumer results are missing')
  const records = []
  const seen = new Set()
  for (const results of list) collectResults(results, records, seen)
  records.sort((left, right) => {
    return compareStrings(left.findingId, right.findingId) || compareStrings(left.spec, right.spec) ||
      compareStrings(left.case, right.case)
  })
  return records
}

function sortedCandidatePackages(packages) {
  const sorted = [...packages].sort((left, right) => compareStrings(left.name, right.name))
  const seen = new Set()
  for (const entry of sorted) {
    if (!entry || typeof entry.name !== 'string' || entry.name === '' ||
      typeof entry.version !== 'string' || entry.version === '' || !entry.tarball) {
      throw new Error('packed candidate package is incomplete')
    }
    if (seen.has(entry.name)) throw new Error(`duplicate candidate package ${entry.name}`)
    seen.add(entry.name)
  }
  if (sorted.length === 0) throw new Error('packed candidate set is empty')
  return sorted
}

function integrityFor(packages) {
  return sortedCandidatePackages(packages).map((entry) => ({
    name: entry.name,
    version: entry.version,
    integrity: canonicalPackageDigest(entry.tarball)
  }))
}

export function buildEmptyConsumerEvidence(candidatePackages, targetVersion) {
  if (typeof targetVersion !== 'string' || targetVersion === '') {
    throw new Error('empty consumer evidence needs a target version')
  }
  const candidate = sortedCandidatePackages(candidatePackages).map((entry) => ({
    name: entry.name,
    version: targetVersion,
    integrity: versionedPackageDigest(entry.tarball, entry.version, targetVersion)
  }))
  const body = {
    schema: CONSUMER_EVIDENCE_SCHEMA,
    classifierVersion: CLASSIFIER_VERSION,
    candidate,
    records: []
  }
  return { ...body, evidenceDigest: sha256Hex(canonicalJson(body)) }
}

export function buildConsumerEvidence(results, candidatePackages) {
  const records = normalizeResults(results)
  const body = {
    schema: CONSUMER_EVIDENCE_SCHEMA,
    classifierVersion: CLASSIFIER_VERSION,
    candidate: integrityFor(candidatePackages),
    records
  }
  return { ...body, evidenceDigest: sha256Hex(canonicalJson(body)) }
}

export async function buildConsumerEvidenceFromPack(resultsInput, candidateDir) {
  const list = Array.isArray(resultsInput) ? resultsInput : [resultsInput]
  const results = list.map((item) => typeof item === 'string' ? JSON.parse(readFileSync(item, 'utf8')) : item)
  const candidatePackages = await loadPackedSet(candidateDir)
  return buildConsumerEvidence(results, candidatePackages)
}

export function writeConsumerEvidence(outFile, record) {
  mkdirSync(path.dirname(outFile), { recursive: true })
  writeFileSync(outFile, `${JSON.stringify(record, null, 2)}\n`)
  return record
}

const USAGE = 'usage: record-consumer-evidence.mjs --results <file> [--results <file> ...] --candidate <packed dir> --out <file>'

function parseCliArgs(argv) {
  const results = []
  let candidate = ''
  let out = ''
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--results') {
      const value = argv[index + 1] ?? ''
      if (!value || value.startsWith('--')) throw new Error('--results needs a file path')
      results.push(value)
      index += 1
    } else if (arg === '--candidate') {
      candidate = argv[index + 1] ?? ''
      index += 1
    } else if (arg === '--out') {
      out = argv[index + 1] ?? ''
      index += 1
    } else if (arg === '--help' || arg === '-h') {
      return { help: true, results, candidate, out }
    } else {
      throw new Error(`unknown argument ${arg}`)
    }
  }
  if (results.length === 0 || !candidate || !out) throw new Error(USAGE)
  return { help: false, results, candidate, out }
}

async function runCli() {
  try {
    const options = parseCliArgs(process.argv.slice(2))
    if (options.help) {
      console.log(USAGE)
      return
    }
    const record = await buildConsumerEvidenceFromPack(options.results, options.candidate)
    writeConsumerEvidence(options.out, record)
    console.log(`recorded ${record.records.length} consumer evidence records for ${record.candidate.length} packages`)
  } catch (error) {
    console.error(`[record-consumer-evidence] ${error.message}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(THIS_FILE)) await runCli()
