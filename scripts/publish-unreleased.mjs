// @script what="Publishes each Omniscio SDK package whose version npm does not have yet, in dependency order, from verified packed tarballs after a full preflight of the registry state and release decision; --dry-run rehearses every publish without changing npm; --from-artifacts publishes the exact verified tarballs without rebuilding." kind="entrypoint" owner="plugin-sdk"
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { canonicalPackageDigest, compareReleaseSurface, requiredBump } from './compare-release-surface.mjs'
import { HOST_GATES_CURRENT_PATH, HOST_GATES_DATA_DIR } from './host-gates.mjs'
import { toolLaunchPlan } from './node-tool-entry.mjs'
import {
  canonicalJson,
  decisionToolDigests,
  parseMigrationRecord,
  sha256Hex,
  toolDigest,
  verifyDecision,
  verifyMajorAcceptance
} from './release-decision.mjs'
import { PACKAGE_DIRS, SDK_PACKAGE_NAMES, VERSION_PACKAGE_FILES } from './release-packages.mjs'
export { PACKAGE_DIRS, SDK_PACKAGE_NAMES, VERSION_PACKAGE_FILES }
import {
  PublishRefusedError,
  SDK_ROOT,
  assertHostFirst,
  checkHostFirst,
  compareVersions
} from './host-evidence.mjs'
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

const THIS_FILE = fileURLToPath(import.meta.url)
const COMPARE_MODULE = fileURLToPath(new URL('./compare-release-surface.mjs', import.meta.url))
const DECISION_MODULE = fileURLToPath(new URL('./release-decision.mjs', import.meta.url))
export const DIGEST_MANIFEST_NAME = 'artifact-digests.json'
export const PACKED_MANIFEST_SCHEMA = 'omniscio.sdk-packed-artifacts/1'
export const REGISTRY_LAG_ATTEMPTS = 6
export const REGISTRY_LAG_DELAY_MS = 10_000
export const PUBLISH_SETTLE_ATTEMPTS = REGISTRY_LAG_ATTEMPTS
export const PUBLISH_SETTLE_DELAY_MS = REGISTRY_LAG_DELAY_MS
export const RELEASE_RETRY_SCHEMA = 'omniscio.sdk-release-retry/1'
export const RELEASE_RETRY_DIR = 'release-retries'
export const RELEASE_RETRY_MAX_ATTEMPTS = 3

const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies']
const TAR_BLOCK = 512
const TAR_NAME_END = 100
const TAR_SIZE_START = 124
const TAR_SIZE_END = 136
const PACKED_MANIFEST = 'package/package.json'
const NPM_NOT_FOUND = 'E404'
const DEFAULT_DIST_TAG = 'latest'
const DEFAULT_DECISIONS_DIR = 'release-decisions'
export const DEFAULT_MIGRATIONS_DIR = 'release-migrations'
export const CONSUMER_EVIDENCE_DIR = 'release-data/consumer-evidence'
const AMBIGUOUS_PUBLISH = /E409|EPUBLISHCONFLICT|ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET|EAI_AGAIN|timeout/i
const TRANSIENT_LOOKUP = /ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET|EAI_AGAIN/
const DECISION_REQUIRED_BUMPS = new Set(['major', 'hold'])
const INCOMPATIBLE_REPORTS = new Set(['major', 'hold', 'unknown'])

export function consumerEvidenceFile(root, targetVersion) {
  return path.join(root, CONSUMER_EVIDENCE_DIR, `${targetVersion}.json`)
}

function consumerEvidenceOption(root, targetVersion) {
  const file = consumerEvidenceFile(root, targetVersion)
  return existsSync(file) ? file : undefined
}

const RETRY_INTEGRITY_RE = /^[0-9a-f]{64}$/
const RETRY_RECORD_KEYS = ['attempt', 'baseline', 'candidate', 'candidateKey', 'decisionDigest', 'previousDigest', 'recordDigest', 'schema', 'targetVersion']

function sortedIntegrityEntries(entries) {
  return (Array.isArray(entries) ? entries : [])
    .map((entry) => ({ name: entry?.name, version: entry?.version, integrity: entry?.integrity }))
    .sort((left, right) => String(left.name).localeCompare(String(right.name)))
}

function integrityEntryProblems(entries, label) {
  if (!Array.isArray(entries) || entries.length === 0) return [`${label} must be a non-empty array`]
  const names = new Set()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') return [`${label} entry must be an object`]
    if (typeof entry.name !== 'string' || entry.name === '' || typeof entry.version !== 'string' || entry.version === '') {
      return [`${label} entries need name and version`]
    }
    if (typeof entry.integrity !== 'string' || !RETRY_INTEGRITY_RE.test(entry.integrity)) {
      return [`${label} entry ${entry.name} needs a canonical integrity digest`]
    }
    if (names.has(entry.name)) return [`${label} lists ${entry.name} more than once`]
    names.add(entry.name)
  }
  return []
}

export function releaseRetryKey(targetVersion, candidate) {
  return sha256Hex(canonicalJson({ targetVersion, candidate: sortedIntegrityEntries(candidate) }))
}

export function buildReleaseRetryRecord({
  targetVersion, candidate, baseline, decisionDigest = null, attempt, previousDigest = null
}) {
  const body = {
    schema: RELEASE_RETRY_SCHEMA,
    targetVersion,
    candidateKey: releaseRetryKey(targetVersion, candidate),
    candidate: sortedIntegrityEntries(candidate),
    baseline: sortedIntegrityEntries(baseline),
    decisionDigest,
    attempt,
    previousDigest
  }
  return { ...body, recordDigest: sha256Hex(canonicalJson(body)) }
}

function retryRecordShapeProblems(record, expected) {
  const reasons = []
  if (!record || typeof record !== 'object' || Array.isArray(record)) return ['record is not an object']
  const keys = Object.keys(record).sort()
  if (canonicalJson(keys) !== canonicalJson(RETRY_RECORD_KEYS)) reasons.push('record keys do not match the schema')
  if (record.schema !== RELEASE_RETRY_SCHEMA) reasons.push(`schema must be ${RELEASE_RETRY_SCHEMA}`)
  if (record.targetVersion !== expected.targetVersion) reasons.push('targetVersion mismatch')
  if (!Number.isInteger(record.attempt) || record.attempt < 1 || record.attempt > RELEASE_RETRY_MAX_ATTEMPTS) {
    reasons.push(`attempt must be between 1 and ${RELEASE_RETRY_MAX_ATTEMPTS}`)
  }
  if (record.attempt === 1 && record.previousDigest !== null) reasons.push('first attempt must not carry previousDigest')
  if (record.attempt > 1 && (typeof record.previousDigest !== 'string' || !RETRY_INTEGRITY_RE.test(record.previousDigest))) {
    reasons.push('later attempts must carry previousDigest')
  }
  if (record.decisionDigest !== expected.decisionDigest) reasons.push('decisionDigest mismatch')
  if (typeof record.recordDigest !== 'string' || !RETRY_INTEGRITY_RE.test(record.recordDigest)) reasons.push('recordDigest is malformed')
  return reasons
}

function retryRecordContentProblems(record, expected) {
  const reasons = []
  const { recordDigest, ...unsigned } = record
  if (recordDigest !== sha256Hex(canonicalJson(unsigned))) reasons.push('recordDigest mismatch')
  const candidateProblems = integrityEntryProblems(record.candidate, 'candidate')
  const baselineProblems = integrityEntryProblems(record.baseline, 'baseline')
  reasons.push(...candidateProblems, ...baselineProblems)
  if (candidateProblems.length === 0) {
    if (canonicalJson(sortedIntegrityEntries(record.candidate)) !== canonicalJson(sortedIntegrityEntries(expected.candidate))) {
      reasons.push('candidate integrity mismatch')
    }
    if (record.candidateKey !== releaseRetryKey(expected.targetVersion, record.candidate)) reasons.push('candidateKey mismatch')
  }
  if (baselineProblems.length === 0 && canonicalJson(sortedIntegrityEntries(record.baseline)) !== canonicalJson(sortedIntegrityEntries(expected.baseline))) {
    reasons.push('baseline integrity mismatch')
  }
  return reasons
}

export function validateReleaseRetryRecord(record, expected) {
  const shape = retryRecordShapeProblems(record, expected)
  if (shape.length > 0) return { ok: false, reasons: shape }
  const content = retryRecordContentProblems(record, expected)
  return { ok: content.length === 0, reasons: content }
}

function readReleaseRetryRecords(root) {
  const dir = path.join(root, RELEASE_RETRY_DIR)
  if (!existsSync(dir)) return []
  const records = []
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort()) {
    let record
    try {
      record = JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
    } catch (error) {
      refuse(`retry record ${name} is not valid JSON: ${error.message}`)
    }
    records.push({ name, record })
  }
  return records
}

function expectedBaselineDigests(baseline) {
  return sortedIntegrityEntries((baseline ?? []).map((entry) => ({
    name: entry.name, version: entry.version, integrity: canonicalPackageDigest(entry.tarball)
  })))
}

function verifyReleaseRetryRecord({ root, targetVersion, entries, baseline, decisionDigest }) {
  const loaded = readReleaseRetryRecords(root)
  if (loaded.length === 0) return null
  const forTarget = loaded.filter((item) => item.record?.targetVersion === targetVersion)
  if (forTarget.length > 1) refuse(`multiple retry records apply to ${targetVersion}`)
  if (forTarget.length === 0) return null
  const { name, record } = forTarget[0]
  if (record?.schema !== RELEASE_RETRY_SCHEMA) refuse(`retry record ${name} has an unsupported schema`)
  const candidate = entries.map((entry) => ({ name: entry.pkg.name, version: entry.pkg.version, integrity: entry.digest }))
  const expected = { targetVersion, candidate, baseline: expectedBaselineDigests(baseline), decisionDigest }
  const result = validateReleaseRetryRecord(record, expected)
  if (!result.ok) refuse(`retry record ${name} refused: ${result.reasons.join('; ')}`)
  if (name !== `${record.candidateKey}.json`) refuse(`retry record ${name} is not named by its candidateKey`)
  return record
}

export function readPackage(root, dir) {
  const manifest = JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8'))
  return { dir, name: manifest.name, version: manifest.version }
}

export function isPublished(result, pkg) {
  if (result.status === 0) return String(result.stdout ?? '').trim().length > 0
  const stderr = result.stderr ?? ''
  if (`${stderr}${result.stdout ?? ''}`.includes(NPM_NOT_FOUND)) return false
  throw new Error(`npm view ${pkg.name}@${pkg.version} failed (exit ${result.status}): ${stderr.trim()}`)
}

export function tarballName(pkg) {
  return `${pkg.name.replace(/^@/, '').replace('/', '-')}-${pkg.version}.tgz`
}

export function packedManifest(tarball) {
  const tar = gunzipSync(tarball)
  for (let at = 0; at + TAR_BLOCK <= tar.length; ) {
    const name = tar.subarray(at, at + TAR_NAME_END).toString('utf8').replace(/\0.*$/s, '')
    const size = parseInt(tar.subarray(at + TAR_SIZE_START, at + TAR_SIZE_END).toString('utf8').trim() || '0', 8)
    if (name === PACKED_MANIFEST) return JSON.parse(tar.subarray(at + TAR_BLOCK, at + TAR_BLOCK + size).toString('utf8'))
    at += TAR_BLOCK + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK
  }
  throw new Error(`the tarball has no ${PACKED_MANIFEST}`)
}

export function workspaceRanges(manifest) {
  return DEPENDENCY_FIELDS.flatMap((field) => Object.entries(manifest[field] ?? {}))
    .filter(([, range]) => String(range).startsWith('workspace:'))
    .map(([name, range]) => `${name}@${range}`)
}

export function assertPackedTarball(pkg, tarball) {
  const manifest = packedManifest(tarball)
  const leaked = workspaceRanges(manifest)
  if (leaked.length > 0) throw new Error(`${pkg.name} packed with workspace ranges: ${leaked.join(', ')}`)
  if (manifest.name !== pkg.name) throw new Error(`${pkg.name} packed manifest names ${manifest.name}`)
  if (manifest.version !== pkg.version) throw new Error(`${pkg.name} packed version ${manifest.version} does not match source ${pkg.version}`)
  return manifest
}

function parseVersionList(text) {
  let value
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Error(`npm versions output is not valid JSON: ${error.message}`)
  }
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') return [value]
  throw new Error('npm versions output must be a version string or an array of versions')
}

export function publishedVersions(pkg, { root = SDK_ROOT, run = runTool } = {}) {
  const result = run('npm', ['view', pkg.name, 'versions', '--json'], root)
  if (result.status !== 0) {
    const combined = `${result.stderr ?? ''}${result.stdout ?? ''}`
    if (combined.includes(NPM_NOT_FOUND)) return []
    throw new Error(`npm view ${pkg.name} versions failed (exit ${result.status}): ${(result.stderr ?? '').trim()}`)
  }
  const text = String(result.stdout ?? '').trim()
  if (text === '') return []
  return [...new Set(parseVersionList(text))].sort(compareVersions)
}

export function runTool(command, args, cwd) {
  const plan = toolLaunchPlan(command, args, { cwd })
  return spawnSync(plan.file, plan.argv, { cwd, encoding: 'utf8', windowsHide: true })
}

function mustSucceed(result, what) {
  if (result.status !== 0) throw new Error(`${what} failed (exit ${result.status}): ${(result.stderr ?? '').trim()}`)
  return result
}

export function packAndCheck(pkg, { root, run, outDir, read }) {
  mustSucceed(run('pnpm', ['pack', '--pack-destination', outDir], path.join(root, pkg.dir)), `pnpm pack ${pkg.name}`)
  const tarball = path.join(outDir, tarballName(pkg))
  assertPackedTarball(pkg, read(tarball))
  return tarball
}

function makeRegistryReader({ root, run, read, registryDir }) {
  return (pkg) => {
    mustSucceed(run('npm', ['pack', `${pkg.name}@${pkg.version}`, '--pack-destination', registryDir], root), `npm pack ${pkg.name}@${pkg.version}`)
    return read(path.join(registryDir, tarballName(pkg)))
  }
}

function defaultSleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function assertSameVersions(packages) {
  const versions = new Set(packages.map((pkg) => pkg.version))
  if (versions.size !== 1) {
    throw new Error(`the three packages must share one version; found ${packages.map((pkg) => `${pkg.name}@${pkg.version}`).join(', ')}`)
  }
}

function packedEntry(pkg, { root, run, read, outDir }) {
  const file = packAndCheck(pkg, { root, run, outDir, read })
  const bytes = read(file)
  return { pkg, file, bytes, digest: canonicalPackageDigest(bytes) }
}

function artifactEntry(pkg, dir, read) {
  const file = path.join(dir, tarballName(pkg))
  const bytes = read(file)
  assertPackedTarball(pkg, bytes)
  return { pkg, file, bytes, digest: canonicalPackageDigest(bytes) }
}

export function sha512Integrity(bytes) {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`
}

function verifyArtifactDigests(dir, entries) {
  const manifestPath = path.join(dir, DIGEST_MANIFEST_NAME)
  if (!existsSync(manifestPath)) throw new Error(`packed artifact manifest does not exist: ${manifestPath}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (manifest?.schema !== PACKED_MANIFEST_SCHEMA) throw new Error(`unsupported packed artifact manifest schema: ${manifest?.schema}`)
  if (!Array.isArray(manifest.packages) || manifest.packages.length !== entries.length) {
    throw new Error(`packed artifact manifest must list ${entries.length} packages`)
  }
  const byFile = new Map(manifest.packages.map((item) => [item.file, item]))
  for (const entry of entries) {
    const file = path.basename(entry.file)
    const listed = byFile.get(file)
    if (!listed) throw new Error(`packed artifact ${file} is missing from the manifest`)
    const expected = { name: entry.pkg.name, version: entry.pkg.version, file, sha512: sha512Integrity(entry.bytes) }
    for (const field of ['name', 'version', 'sha512']) {
      if (listed[field] !== expected[field]) throw new Error(`packed artifact ${file} ${field} does not match the manifest`)
    }
  }
  const expectedFiles = new Set(entries.map((entry) => path.basename(entry.file)))
  const unknown = manifest.packages.find((item) => !expectedFiles.has(item.file))
  if (unknown) throw new Error(`manifest lists a tarball that is not one of the packed packages: ${unknown.file}`)
}

function loadEntries(packages, { fromArtifacts, root, run, read, outDir }) {
  if (!fromArtifacts) return packages.map((pkg) => packedEntry(pkg, { root, run, read, outDir }))
  const dir = path.resolve(root, fromArtifacts)
  const expected = new Set(packages.map((pkg) => tarballName(pkg)))
  for (const name of readdirSync(dir)) {
    if (name.endsWith('.tgz') && !expected.has(name)) throw new Error(`unexpected tarball in ${dir}: ${name}`)
  }
  const entries = packages.map((pkg) => artifactEntry(pkg, dir, read))
  verifyArtifactDigests(dir, entries)
  return entries
}

function verifyEqualTarget(entry, registryTarball) {
  const pkg = entry.pkg
  const publishedDigest = canonicalPackageDigest(registryTarball(pkg))
  if (publishedDigest !== entry.digest) {
    throw new Error(`ambiguous publish of ${pkg.name}@${pkg.version}: npm already has this version with different bytes (registry ${publishedDigest}, packed ${entry.digest})`)
  }
}

function preflightPackage(entry, targetVersion, deps) {
  const pkg = entry.pkg
  const published = publishedVersions(pkg, { root: deps.root, run: deps.run })
  const newer = published.filter((version) => compareVersions(version, targetVersion) > 0)
  if (newer.length > 0) {
    throw new Error(`refusing to publish ${pkg.name}@${targetVersion}: npm already has newer version ${newer[newer.length - 1]}`)
  }
  const alreadyAtTarget = published.includes(targetVersion)
  if (alreadyAtTarget) verifyEqualTarget(entry, deps.registryTarball)
  const lower = published.filter((version) => compareVersions(version, targetVersion) < 0)
  if (lower.length > 0) {
    const version = lower[lower.length - 1]
    return { alreadyAtTarget, baseline: { name: pkg.name, version, tarball: deps.registryTarball({ name: pkg.name, version }) } }
  }
  return { alreadyAtTarget, baseline: alreadyAtTarget ? { name: pkg.name, version: pkg.version, tarball: entry.bytes } : null }
}

function decisionRequired(report) {
  if (DECISION_REQUIRED_BUMPS.has(requiredBump(report))) return true
  if (DECISION_REQUIRED_BUMPS.has(report.severity)) return true
  return (report.findings ?? []).some((finding) => finding.needsEvidence === true)
}

export function compatibilityProblems(report) {
  const reasons = []
  if (!report || typeof report !== 'object') return ['comparator report is missing']
  const bump = requiredBump(report)
  if (INCOMPATIBLE_REPORTS.has(bump)) reasons.push(`comparator required a ${bump} bump`)
  if (INCOMPATIBLE_REPORTS.has(report.severity)) reasons.push(`comparator severity is ${report.severity}`)
  for (const finding of Array.isArray(report.findings) ? report.findings : []) {
    const label = finding?.id ?? finding?.path ?? 'unknown finding'
    if (INCOMPATIBLE_REPORTS.has(finding?.severity)) reasons.push(`${label} is ${finding.severity}`)
    if (finding?.needsEvidence === true) reasons.push(`${label} needs executed consumer evidence`)
  }
  return [...new Set(reasons)]
}

function migrationFileFor(root, targetVersion, migrationPath) {
  return migrationPath ? path.resolve(root, migrationPath) : path.join(root, DEFAULT_MIGRATIONS_DIR, `${targetVersion}.json`)
}

function assertPublishAccepted({ report, targetVersion, decision, root, migrationPath }) {
  const problems = compatibilityProblems(report)
  if (problems.length === 0) return
  const file = migrationFileFor(root, targetVersion, migrationPath)
  const parseReasons = []
  let migration = null
  if (!existsSync(file)) {
    parseReasons.push(`migration record is missing for ${targetVersion}: missing ${file}`)
  } else {
    const parsed = parseMigrationRecord(readFileSync(file, 'utf8'), { targetVersion })
    if (parsed.ok) migration = parsed.record
    else parseReasons.push(...parsed.reasons)
  }
  const acceptance = verifyMajorAcceptance({ report, targetVersion, decision, migration, bump: requiredBump(report) })
  if (acceptance.ok) return
  const reasons = [...new Set([...problems, ...parseReasons, ...acceptance.reasons])]
  throw new PublishRefusedError(`publish refused: ${reasons.join('; ')}`, reasons)
}

function baselineGateVersion(baseline) {
  const versions = new Set((Array.isArray(baseline) ? baseline : []).map((entry) => entry?.version).filter((v) => typeof v === 'string'))
  return versions.size === 1 ? [...versions][0] : null
}

function hostGatesInputsFor(root, baseline) {
  const baselineVersion = baselineGateVersion(baseline)
  return {
    baselineGates: baselineVersion === null ? undefined : path.join(root, HOST_GATES_DATA_DIR, `${baselineVersion}.json`),
    candidateGates: path.join(root, HOST_GATES_CURRENT_PATH)
  }
}

function gateEvidenceProblems(report) {
  const findings = Array.isArray(report?.findings) ? report.findings : []
  return findings
    .filter((finding) => typeof finding?.kind === 'string' && finding.kind.startsWith('host-gates-') && finding.severity === 'hold')
    .map((finding) => `${finding.kind} at ${finding.path}: ${finding.detail}`)
}

function assertHostGateEvidence(report) {
  const reasons = gateEvidenceProblems(report)
  if (reasons.length > 0) throw new PublishRefusedError(`host gate evidence refused: ${reasons.join('; ')}`, reasons)
}

function defaultDecisionToolDigests() {
  return decisionToolDigests({ compareModule: COMPARE_MODULE, decisionModule: DECISION_MODULE })
}

function decisionDigestOptions(override) {
  if (override === undefined || override === null) return defaultDecisionToolDigests()
  if (typeof override === 'string') return [override]
  return [String(override())]
}

function checkDecisionDigest(decision, { report, targetVersion, toolDigestOverride }) {
  let reasons = []
  for (const digest of decisionDigestOptions(toolDigestOverride)) {
    const result = verifyDecision(decision, { report, targetVersion, toolDigest: digest })
    if (result.ok) return { ok: true, reasons: [] }
    if (result.reasons.length > reasons.length) reasons = result.reasons
  }
  return { ok: false, reasons }
}

function verifyReleaseDecision({ report, targetVersion, decisionFile, toolDigestOverride }) {
  if (!existsSync(decisionFile)) {
    if (decisionRequired(report)) throw new Error(`a release decision is required for ${targetVersion} (report severity ${report.severity}): missing ${decisionFile}`)
    return null
  }
  const decision = JSON.parse(readFileSync(decisionFile, 'utf8'))
  const result = checkDecisionDigest(decision, { report, targetVersion, toolDigestOverride })
  if (!result.ok) throw new Error(`release decision ${decisionFile} refused: ${result.reasons.join('; ')}`)
  return decision
}

function probeRegistry(entry, deps) {
  const pkg = entry.pkg
  const result = deps.run('npm', ['view', `${pkg.name}@${pkg.version}`, 'version'], deps.root)
  if (result.status !== 0) {
    const text = `${result.stderr ?? ''}${result.stdout ?? ''}`
    if (text.includes(NPM_NOT_FOUND) || TRANSIENT_LOOKUP.test(text)) return { visible: false, match: false }
    throw new Error(`npm view ${pkg.name}@${pkg.version} failed (exit ${result.status}): ${text.trim()}`)
  }
  if (String(result.stdout ?? '').trim() === '') return { visible: false, match: false }
  const digest = canonicalPackageDigest(deps.registryTarball(pkg))
  return { visible: true, match: digest === entry.digest }
}

function awaitRegistryMatch(entry, deps) {
  const pkg = entry.pkg
  for (let attempt = 1; attempt <= deps.settleAttempts; attempt += 1) {
    const state = probeRegistry(entry, deps)
    if (state.match) return
    if (state.visible) throw new Error(`${pkg.name}@${pkg.version} is on npm with bytes that differ from the packed artifact`)
    if (attempt < deps.settleAttempts) deps.sleep(deps.settleDelayMs)
  }
  throw new Error(`${pkg.name}@${pkg.version} did not appear on npm with matching bytes after ${deps.settleAttempts} attempt(s)`)
}

function resolveAmbiguousPublish(entry, result, deps) {
  const pkg = entry.pkg
  const detail = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim()
  if (!AMBIGUOUS_PUBLISH.test(detail)) throw new Error(`npm publish ${pkg.name}@${pkg.version} failed (exit ${result.status}): ${detail}`)
  deps.log(`ambiguous npm publish result for ${pkg.name}@${pkg.version}; resolving from registry bytes`)
  try {
    awaitRegistryMatch(entry, deps)
  } catch (error) {
    throw new Error(`ambiguous publish of ${pkg.name}@${pkg.version} could not be resolved by registry bytes: ${detail}; ${error.message}`)
  }
  deps.log(`resolved ${pkg.name}@${pkg.version} as published by matching registry bytes`)
}

function publishOne(entry, deps) {
  const pkg = entry.pkg
  const tag = deps.stagingTag(pkg.version)
  const args = ['publish', entry.file, '--access', 'public', '--tag', tag]
  if (deps.dryRun) {
    mustSucceed(deps.run('npm', [...args, '--dry-run'], deps.root), `npm publish ${pkg.name}@${pkg.version}`)
    deps.log(`rehearsed ${pkg.name}@${pkg.version} under ${tag}`)
    return
  }
  const result = deps.run('npm', args, deps.root)
  if (result.status !== 0) {
    resolveAmbiguousPublish(entry, result, deps)
    return
  }
  awaitRegistryMatch(entry, deps)
  deps.log(`published ${pkg.name}@${pkg.version} under ${tag}`)
}

export function publishUnreleased({
  root = SDK_ROOT, dryRun = false, fromArtifacts = null, decisionPath = null, migrationPath = null,
  run = runTool, read = readFileSync, log = console.log,
  outDir = mkdtempSync(path.join(os.tmpdir(), 'omniscio-sdk-publish-')),
  registryTarball = null, sleep = defaultSleep,
  settleAttempts = PUBLISH_SETTLE_ATTEMPTS, settleDelayMs = PUBLISH_SETTLE_DELAY_MS,
  stagingTag = () => DEFAULT_DIST_TAG
} = {}) {
  const packages = PACKAGE_DIRS.map((dir) => readPackage(root, dir))
  assertSameVersions(packages)
  const targetVersion = packages[0].version
  const registryDir = mkdtempSync(path.join(os.tmpdir(), 'omniscio-sdk-registry-'))
  const readRegistryTarball = registryTarball ?? makeRegistryReader({ root, run, read, registryDir })
  const deps = { root, run, read, log, outDir, dryRun, sleep, settleAttempts, settleDelayMs, stagingTag, registryTarball: readRegistryTarball }
  const entries = loadEntries(packages, { fromArtifacts, root, run, read, outDir })
  const candidate = entries.map((entry) => ({ name: entry.pkg.name, version: entry.pkg.version, tarball: entry.bytes }))
  const preflight = entries.map((entry) => preflightPackage(entry, targetVersion, deps))
  const baseline = preflight.map((state) => state.baseline).filter((entry) => entry !== null)
  const gateInputs = hostGatesInputsFor(root, baseline)
  const report = compareReleaseSurface({
    baseline, candidate,
    baselineGates: gateInputs.baselineGates,
    candidateGates: gateInputs.candidateGates,
    evidence: consumerEvidenceOption(root, targetVersion)
  })
  assertHostGateEvidence(report)
  const decisionFile = decisionPath ? path.resolve(root, decisionPath) : path.join(root, DEFAULT_DECISIONS_DIR, `${targetVersion}.json`)
  const decision = verifyReleaseDecision({ report, targetVersion, decisionFile })
  assertPublishAccepted({ report, targetVersion, decision, root, migrationPath })
  const pending = entries.filter((entry, index) => !preflight[index].alreadyAtTarget)
  log(`npm lacks: ${pending.map((entry) => `${entry.pkg.name}@${entry.pkg.version}`).join(', ') || 'nothing'}`)
  const handled = pending.map((entry) => {
    publishOne(entry, deps)
    return entry.pkg.name
  })
  return { missing: pending.map((entry) => entry.pkg.name), packed: entries.map((entry) => entry.pkg.name), handled }
}

function refuse(message, reasons = [message]) {
  throw new PublishRefusedError(message, reasons)
}

export function defaultReadRegistry({ root, run, read }) {
  const registryDir = mkdtempSync(path.join(os.tmpdir(), 'omniscio-sdk-registry-'))
  const readTarball = makeRegistryReader({ root, run, read, registryDir })
  return async (name) => {
    const versions = publishedVersions({ dir: '', name, version: '' }, { root, run })
    return {
      versions,
      tarball: async (version) => {
        if (!versions.includes(version)) return null
        return readTarball({ name, version })
      }
    }
  }
}

async function asyncRegistryView(readRegistry, name) {
  const view = await readRegistry(name)
  return { versions: [...view.versions].sort(compareVersions), tarball: view.tarball }
}

async function verifiedRegistryTarball(view, pkg, version) {
  const bytes = await view.tarball(version)
  if (!bytes) refuse(`cannot read ${pkg.name}@${version} from npm: no tarball bytes`)
  return bytes
}

async function verifiedPreflight(entry, targetVersion, readRegistry) {
  const pkg = entry.pkg
  let view
  try {
    view = await asyncRegistryView(readRegistry, pkg.name)
  } catch (error) {
    refuse(`reading npm versions for ${pkg.name} failed: ${error.message}`)
  }
  const newer = view.versions.filter((version) => compareVersions(version, targetVersion) > 0)
  if (newer.length > 0) refuse(`refusing to publish ${pkg.name}@${targetVersion}: npm already has newer version ${newer[newer.length - 1]}`)
  const equal = view.versions.includes(targetVersion)
  if (equal) {
    const bytes = await verifiedRegistryTarball(view, pkg, targetVersion)
    const publishedDigest = canonicalPackageDigest(bytes)
    if (publishedDigest !== entry.digest) {
      refuse(`ambiguous publish of ${pkg.name}@${pkg.version}: npm already has this version with different bytes (registry ${publishedDigest}, packed ${entry.digest})`)
    }
  }
  const lower = view.versions.filter((version) => compareVersions(version, targetVersion) < 0)
  if (lower.length > 0) {
    const version = lower[lower.length - 1]
    return { alreadyAtTarget: equal, baseline: { name: pkg.name, version, tarball: await verifiedRegistryTarball(view, pkg, version) } }
  }
  return { alreadyAtTarget: equal, baseline: equal ? { name: pkg.name, version: pkg.version, tarball: entry.bytes } : null }
}

async function verifyArtifactManifest(root, dir, read) {
  const { verifyPackedArtifacts } = await import('./verify-packed-artifacts.mjs')
  const result = verifyPackedArtifacts({ root, dir, read })
  if (!result.ok) refuse(`packed artifacts refused: ${result.reasons.join('; ')}`)
  return result
}

async function pollVerifiedRegistryMatch(entry, deps) {
  const pkg = entry.pkg
  for (let attempt = 1; attempt <= deps.attempts; attempt += 1) {
    const view = await asyncRegistryView(deps.readRegistry, pkg.name)
    if (view.versions.includes(pkg.version)) {
      const bytes = await view.tarball(pkg.version)
      if (bytes) {
        const digest = canonicalPackageDigest(bytes)
        if (digest === entry.digest) return
        throw new Error(`${pkg.name}@${pkg.version} is on npm with bytes that differ from the packed artifact`)
      }
    }
    if (attempt < deps.attempts) await deps.sleep(deps.delayMs)
  }
  throw new Error(`${pkg.name}@${pkg.version} did not appear on npm with matching bytes after ${deps.attempts} attempt(s)`)
}

async function resolveVerifiedAmbiguous(entry, result, deps) {
  const pkg = entry.pkg
  const detail = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim()
  if (!AMBIGUOUS_PUBLISH.test(detail)) throw new Error(`npm publish ${pkg.name}@${pkg.version} failed (exit ${result.status}): ${detail}`)
  deps.log(`ambiguous npm publish result for ${pkg.name}@${pkg.version}; resolving from registry bytes`)
  await pollVerifiedRegistryMatch(entry, deps)
  deps.log(`resolved ${pkg.name}@${pkg.version} as published by matching registry bytes`)
}

async function publishVerifiedOne(entry, outcome, deps) {
  const pkg = entry.pkg
  const tag = deps.stagingTag(pkg.version)
  const args = ['publish', entry.file, '--access', 'public', '--tag', tag]
  if (deps.dryRun) {
    mustSucceed(deps.run('npm', [...args, '--dry-run'], deps.root), `npm publish ${pkg.name}@${pkg.version}`)
    deps.log(`rehearsed ${pkg.name}@${pkg.version} under ${tag}`)
    return
  }
  const result = deps.run('npm', args, deps.root)
  if (result.status !== 0) {
    await resolveVerifiedAmbiguous(entry, result, deps)
    outcome.resumed.push(pkg.name)
    return
  }
  await pollVerifiedRegistryMatch(entry, deps)
  deps.log(`published ${pkg.name}@${pkg.version} under ${tag}`)
  outcome.published.push(pkg.name)
}

async function verifiedPreflightAll(entries, targetVersion, readRegistry) {
  const preflight = []
  for (const entry of entries) preflight.push(await verifiedPreflight(entry, targetVersion, readRegistry))
  return preflight
}

async function prepareVerifiedPublish({
  root, fromArtifacts, decisionPath, migrationPath, read, readRegistry, toolDigestOverride,
  requireHostFirst, hostEvidenceDir, fetchImpl
}) {
  if (!fromArtifacts) refuse('publishVerified needs fromArtifacts')
  const artifactsDir = path.resolve(root, fromArtifacts)
  await verifyArtifactManifest(root, artifactsDir, read)
  const packages = PACKAGE_DIRS.map((dir) => readPackage(root, dir))
  assertSameVersions(packages)
  const targetVersion = packages[0].version
  const entries = packages.map((pkg) => artifactEntry(pkg, artifactsDir, read))
  const candidate = entries.map((entry) => ({ name: entry.pkg.name, version: entry.pkg.version, tarball: entry.bytes }))
  const preflight = await verifiedPreflightAll(entries, targetVersion, readRegistry)
  const baseline = preflight.map((state) => state.baseline).filter((entry) => entry !== null)
  const gateInputs = hostGatesInputsFor(root, baseline)
  const report = compareReleaseSurface({
    baseline, candidate,
    baselineGates: gateInputs.baselineGates,
    candidateGates: gateInputs.candidateGates,
    evidence: consumerEvidenceOption(root, targetVersion)
  })
  assertHostGateEvidence(report)
  const decisionFile = decisionPath ? path.resolve(root, decisionPath) : path.join(root, DEFAULT_DECISIONS_DIR, `${targetVersion}.json`)
  const decision = verifyReleaseDecision({ report, targetVersion, decisionFile, toolDigestOverride })
  assertPublishAccepted({ report, targetVersion, decision, root, migrationPath })
  if (requireHostFirst) {
    await assertHostFirst({ root, sdkVersion: targetVersion, evidenceDir: hostEvidenceDir, fetchImpl })
  }
  const decisionDigest = existsSync(decisionFile) ? sha256Hex(read(decisionFile)) : null
  return { entries, preflight, targetVersion, baseline, decisionDigest }
}

export async function publishVerified({
  root = SDK_ROOT, fromArtifacts = null, decisionPath = null, migrationPath = null, dryRun = false,
  run = runTool, read = readFileSync, log = console.log, readRegistry = null,
  sleep = async (ms) => defaultSleep(ms), toolDigest: toolDigestOverride,
  stagingTag = () => DEFAULT_DIST_TAG, requireHostFirst = false,
  hostEvidenceDir = null, fetchImpl = globalThis.fetch
} = {}) {
  try {
    const registry = readRegistry ?? defaultReadRegistry({ root, run, read })
    const prepared = await prepareVerifiedPublish({
      root, fromArtifacts, decisionPath, migrationPath, read, readRegistry: registry, toolDigestOverride,
      requireHostFirst, hostEvidenceDir, fetchImpl
    })
    const { entries, preflight, targetVersion, baseline, decisionDigest } = prepared
    verifyReleaseRetryRecord({ root, targetVersion, entries, baseline, decisionDigest })
    const outcome = { published: [], resumed: [], promoted: [], skipped: [] }
    const pending = []
    entries.forEach((entry, index) => (preflight[index].alreadyAtTarget ? outcome.skipped.push(entry.pkg.name) : pending.push(entry)))
    const deps = { root, run, log, dryRun, stagingTag, readRegistry: registry, sleep, attempts: REGISTRY_LAG_ATTEMPTS, delayMs: REGISTRY_LAG_DELAY_MS }
    for (const entry of pending) await publishVerifiedOne(entry, outcome, deps)
    return outcome
  } catch (error) {
    if (error instanceof PublishRefusedError) throw error
    throw new PublishRefusedError(error.message, [error.message])
  }
}

function cliOption(args, flag) {
  const index = args.indexOf(flag)
  if (index < 0) return null
  const value = args[index + 1]
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`)
  return value
}

async function runCli() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const decisionPath = cliOption(args, '--decision')
  const migrationPath = cliOption(args, '--migration')
  const fromArtifacts = cliOption(args, '--from-artifacts')
  const sdkVersion = cliOption(args, '--sdk-version')
  const hostEvidenceDir = cliOption(args, '--host-evidence')
  if (args.includes('--check-host-first')) {
    const result = await checkHostFirst({ root: SDK_ROOT, sdkVersion, evidenceDir: hostEvidenceDir })
    console.log(JSON.stringify(result))
    if (!result.ok) process.exitCode = 1
    return
  }
  if (fromArtifacts) {
    const outcome = await publishVerified({
      root: SDK_ROOT, fromArtifacts, decisionPath, migrationPath, dryRun, hostEvidenceDir, requireHostFirst: !dryRun
    })
    console.log(JSON.stringify(outcome))
    return
  }
  if (!dryRun) await assertHostFirst({ root: SDK_ROOT, evidenceDir: hostEvidenceDir })
  publishUnreleased({ dryRun, decisionPath, migrationPath })
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(THIS_FILE)) {
  runCli().catch((error) => {
    console.error(`[publish-unreleased] ${error.message}`)
    process.exitCode = 1
  })
}
