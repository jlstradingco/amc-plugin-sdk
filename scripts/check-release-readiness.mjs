// @script what="Read-only plugin SDK release readiness check: packs and verifies every package, skips published versions by number for publishing, compares shipped tarball contents against npm at the same version, and reports release-needed in the GitHub Actions summary without any publish authority." kind="entrypoint" owner="plugin-sdk"
import { createHash } from 'node:crypto'
import { appendFileSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import {
  PACKAGE_DIRS,
  isPublished,
  packAndCheck,
  readPackage,
  runTool
} from './publish-unreleased.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
export const SDK_ROOT = path.dirname(path.dirname(THIS_FILE))
export const NPM_REGISTRY_HOST = 'registry.npmjs.org'
const TAR_BLOCK = 512
const TAR_NAME_END = 100
const TAR_SIZE_START = 124
const TAR_SIZE_END = 136
const TAR_TYPE_OFFSET = 156
const TAR_PREFIX_START = 345
const TAR_PREFIX_END = 500
const FETCH_TIMEOUT_MS = 30_000
const MAX_TARBALL_BYTES = 64 * 1024 * 1024
const MAX_LISTED_PATHS = 5
const PAX_RECORD_MAX = 4096

function tarText(buffer, start, end) {
  return buffer.subarray(start, end).toString('utf8').replace(/\0.*$/s, '')
}

function tarSize(header) {
  const text = tarText(header, TAR_SIZE_START, TAR_SIZE_END).trim()
  if (text === '') return 0
  if (!/^[0-7]+$/.test(text)) throw new Error(`invalid tar size field ${JSON.stringify(text)}`)
  return Number.parseInt(text, 8)
}

function paxRecords(payload) {
  const records = new Map()
  let at = 0
  while (at < payload.length) {
    const space = payload.indexOf(0x20, at)
    if (space < 0) break
    const length = Number.parseInt(payload.subarray(at, space).toString('utf8'), 10)
    if (!Number.isInteger(length) || length <= 0 || length > PAX_RECORD_MAX) break
    const end = at + length
    if (end > payload.length || payload[end - 1] !== 0x0a) break
    const record = payload.subarray(space + 1, end - 1).toString('utf8')
    const equals = record.indexOf('=')
    if (equals > 0) records.set(record.slice(0, equals), record.slice(equals + 1))
    at = end
  }
  return records
}

function normalizeTarPath(name) {
  let normalized = name.replace(/\\/g, '/').replace(/^\.\//, '')
  if (normalized.startsWith('package/')) normalized = normalized.slice('package/'.length)
  const parts = normalized.split('/')
  if (parts.some((part) => part === '..')) throw new Error(`unsafe path in tarball: ${name}`)
  return normalized.replace(/^\/+/, '')
}

function tarHeaderName(header, rawName) {
  const prefix = tarText(header, TAR_PREFIX_START, TAR_PREFIX_END)
  return prefix ? `${prefix}/${rawName}` : rawName
}

function recordTarEntry(files, rawName, header, payload, pending) {
  const type = String.fromCharCode(header[TAR_TYPE_OFFSET] || 0)
  if (type === 'x' || type === 'g') {
    const records = paxRecords(payload)
    if (records.has('path')) pending.path = records.get('path')
    if (type === 'x' && records.has('size')) pending.size = Number.parseInt(records.get('size'), 10)
    return
  }
  if (type === 'L') {
    pending.path = payload.toString('utf8').replace(/\0.*$/s, '')
    return
  }
  const name = pending.path ?? tarHeaderName(header, rawName)
  pending.path = null
  pending.size = null
  if (type === '0' || type === '\0' || type === '7') {
    files.set(normalizeTarPath(name), createHash('sha256').update(payload).digest('hex'))
  }
}

export function tarballFiles(tarball) {
  let tar
  try {
    tar = gunzipSync(tarball)
  } catch (error) {
    throw new Error(`unreadable gzip tarball: ${error.message}`)
  }
  const files = new Map()
  const pending = { path: null, size: null }
  let at = 0
  while (at + TAR_BLOCK <= tar.length) {
    const header = tar.subarray(at, at + TAR_BLOCK)
    const rawName = tarText(header, 0, TAR_NAME_END)
    if (rawName === '') break
    const size = pending.size ?? tarSize(header)
    const dataStart = at + TAR_BLOCK
    if (dataStart + size > tar.length) throw new Error('truncated tar entry')
    const payload = tar.subarray(dataStart, dataStart + size)
    recordTarEntry(files, rawName, header, payload, pending)
    at = dataStart + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK
  }
  return files
}

export function compareFileMaps(localFiles, publishedFiles) {
  const added = []
  const removed = []
  const changed = []
  for (const [file, hash] of localFiles) {
    if (!publishedFiles.has(file)) added.push(file)
    else if (publishedFiles.get(file) !== hash) changed.push(file)
  }
  for (const file of publishedFiles.keys()) {
    if (!localFiles.has(file)) removed.push(file)
  }
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() }
}

export function assertRegistryTarballUrl(rawUrl) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`npm returned an invalid tarball URL: ${JSON.stringify(rawUrl)}`)
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== NPM_REGISTRY_HOST) {
    throw new Error(`refusing tarball URL outside https://${NPM_REGISTRY_HOST}: ${rawUrl}`)
  }
  return parsed.href
}

function oversizedTarball(validated) {
  return new Error(`published tarball ${validated} exceeds ${MAX_TARBALL_BYTES} bytes`)
}

async function responseBytes(response, validated) {
  const declared = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(declared) && declared > MAX_TARBALL_BYTES) throw oversizedTarball(validated)
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > MAX_TARBALL_BYTES) throw oversizedTarball(validated)
    return bytes
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_TARBALL_BYTES) {
      await reader.cancel()
      throw oversizedTarball(validated)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks, total)
}

export async function fetchRegistryTarball(url, fetchImpl = fetch) {
  const validated = assertRegistryTarballUrl(url)
  let response
  try {
    response = await fetchImpl(validated, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'error'
    })
  } catch (error) {
    throw new Error(`fetching published tarball ${validated} failed: ${error.message}`)
  }
  if (!response.ok) {
    throw new Error(`fetching published tarball ${validated} failed: HTTP ${response.status}`)
  }
  if (response.url) assertRegistryTarballUrl(response.url)
  return responseBytes(response, validated)
}

function publishedTarballUrl(pkg, { root, run }) {
  const result = run('npm', ['view', `${pkg.name}@${pkg.version}`, 'dist.tarball'], root)
  if (result.status !== 0) {
    const stderr = result.stderr ?? ''
    throw new Error(`npm view ${pkg.name}@${pkg.version} dist.tarball failed (exit ${result.status}): ${stderr.trim()}`)
  }
  const rawUrl = (result.stdout ?? '').trim()
  if (rawUrl === '') throw new Error(`npm view ${pkg.name}@${pkg.version} dist.tarball returned no URL`)
  return assertRegistryTarballUrl(rawUrl)
}

function missingPackage(pkg, log) {
  log(`release needed: ${pkg.name}@${pkg.version} (version not published on npm)`)
  return {
    name: pkg.name, version: pkg.version, status: 'missing', releaseNeeded: true,
    reason: 'version not published on npm', added: [], removed: [], changed: []
  }
}

async function checkPackage(pkg, { root, run, read, fetchTarball, log, outDir }) {
  const published = isPublished(run('npm', ['view', `${pkg.name}@${pkg.version}`, 'version'], root), pkg)
  const localTarball = packAndCheck(pkg, { root, run, outDir, read })
  if (!published) return missingPackage(pkg, log)
  const url = publishedTarballUrl(pkg, { root, run })
  const publishedTarball = await fetchTarball(url)
  const diff = compareFileMaps(tarballFiles(read(localTarball)), tarballFiles(publishedTarball))
  const fileChanges = [...diff.added, ...diff.removed, ...diff.changed]
  const releaseNeeded = fileChanges.length > 0
  log(releaseNeeded
    ? `release needed: ${pkg.name}@${pkg.version} (${fileChanges.length} file(s) differ from npm)`
    : `no release needed: ${pkg.name}@${pkg.version} matches npm`)
  return {
    name: pkg.name, version: pkg.version,
    status: releaseNeeded ? 'changed' : 'identical',
    releaseNeeded,
    reason: releaseNeeded ? 'published content differs from npm at the same version' : null,
    ...diff
  }
}

export async function checkReleaseReadiness({
  root = SDK_ROOT, run = runTool, read = readFileSync, fetchTarball = fetchRegistryTarball,
  log = console.log, outDir = mkdtempSync(path.join(os.tmpdir(), 'omniscio-sdk-readiness-'))
} = {}) {
  const options = { root, run, read, fetchTarball, log, outDir }
  const packages = PACKAGE_DIRS.map((dir) => readPackage(root, dir))
  const results = []
  for (const pkg of packages) results.push(await checkPackage(pkg, options))
  return {
    packages: results,
    releaseNeeded: results.filter((result) => result.releaseNeeded).map((result) => `${result.name}@${result.version}`)
  }
}

function escapeCell(text) {
  return String(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function describedChanges(result) {
  if (result.status === 'missing') return result.reason
  const total = result.added.length + result.removed.length + result.changed.length
  const shown = [
    ...result.added.map((file) => `+${file}`),
    ...result.removed.map((file) => `-${file}`),
    ...result.changed.map((file) => `~${file}`)
  ].slice(0, MAX_LISTED_PATHS)
  const more = total > shown.length ? ` (+${total - shown.length} more)` : ''
  return `${total} file(s) differ: ${shown.join(', ')}${more}`
}

export function renderSummary(result) {
  const lines = [
    '## Plugin SDK release readiness',
    '',
    'Local packages were packed, verified and compared with the public npm registry at the same version; archive metadata and file order are ignored.',
    '',
    '| Package | Version | Status | Details |',
    '| --- | --- | --- | --- |'
  ]
  for (const pkg of result.packages) {
    const status = pkg.releaseNeeded ? 'RELEASE NEEDED' : 'up to date'
    const details = pkg.releaseNeeded ? describedChanges(pkg) : 'shipped content matches npm at this version'
    lines.push(`| \`${escapeCell(pkg.name)}\` | \`${escapeCell(pkg.version)}\` | ${status} | ${escapeCell(details)} |`)
  }
  lines.push('')
  lines.push(result.releaseNeeded.length > 0
    ? `**Release needed:** ${result.releaseNeeded.map((name) => `\`${name}\``).join(', ')}`
    : '**No release needed.** All local package versions match npm.')
  return `${lines.join('\n')}\n`
}

function writeStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) appendFileSync(summaryPath, markdown)
}

async function runCli() {
  try {
    const result = await checkReleaseReadiness()
    const summary = renderSummary(result)
    console.log(summary)
    for (const name of result.releaseNeeded) {
      console.log(`::warning title=Plugin SDK release needed::${name} needs a release or version bump`)
    }
    writeStepSummary(summary)
  } catch (error) {
    console.error(`[check-release-readiness] ${error.message}`)
    writeStepSummary(`## Plugin SDK release readiness\n\n**Check failed:** ${escapeCell(error.message)}\n`)
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(THIS_FILE)) {
  await runCli()
}
