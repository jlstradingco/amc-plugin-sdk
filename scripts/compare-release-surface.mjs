// @script what="Compares two packed SDK release sets by canonical package digest and classifies public declaration, permission, manifest, dependency, CLI and runtime changes into compatibility findings with a stable report digest." kind="entrypoint" owner="plugin-sdk"
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import {
  canonicalJson,
  compareSemver,
  decisionToolDigests,
  parseMigrationRecord,
  sha256Hex,
  verifyDecision,
  verifyMajorAcceptance
} from './release-decision.mjs'
import { parseConsumerEvidenceDocument } from './release-evidence-schema.mjs'
import { parseHostGatesInput } from './host-gates.mjs'
export { canonicalJson }

const THIS_FILE = fileURLToPath(import.meta.url)
const DECISION_MODULE = path.join(path.dirname(THIS_FILE), 'release-decision.mjs')
const SDK_ROOT = path.resolve(path.dirname(THIS_FILE), '..')
const MIGRATIONS_DIR = 'release-migrations'
export const CLASSIFIER_VERSION = 'sdk-compat/1'
export const SEVERITIES = ['none', 'patch', 'minor', 'major', 'hold']
const REPORT_SCHEMA = 'omniscio.sdk-release-report/1'
const SEVERITY_RANK = new Map(SEVERITIES.map((value, index) => [value, index]))
const TAR_BLOCK = 512
const TAR_NAME_END = 100
const TAR_SIZE_START = 124
const TAR_SIZE_END = 136
const TAR_TYPE_OFFSET = 156
const TAR_PREFIX_START = 345
const TAR_PREFIX_END = 500
const PAX_RECORD_MAX = 4096
const SDK_FACTS_PATH = 'dist/generated/sdk-facts.js'
const SDK_FACTS_DTS = 'dist/generated/sdk-facts.d.ts'
const SDK_FACTS_PACKAGE = '@omniscio/plugin-sdk'
const SDK_FACTS_CJS = 'dist/cjs/generated/sdk-facts.js'
const SDK_FACTS_SPECIAL_DECLARATIONS = new Set(['PLUGIN_PERMISSIONS', 'MANIFEST_VALUE_BOUNDS', 'PERMISSION_PARTNER_RULES'])
const SDK_FACTS_APPEND_ONLY_LISTS = new Set([
  'PLUGIN_CATEGORIES',
  'SIDEBAR_GROUP_IDS',
  'SHARE_HOSTING_ORIGINS',
  'WIDGET_SHAPES',
  'WIDGET_TONES',
  'WIDGET_ICON_NAMES',
  'RICH_WIDGET_SHAPES',
  'WIDGET_ACTION_IDS',
  'SIDEBAR_WIDGET_KINDS',
  'WIDGET_FACE_NAMES',
  'SIDEBAR_TAG_COLORS'
])
const MANIFEST_RULE_RE = /^dist\/validators\/(?:manifest|manifest-floor|command-tables|field-checks|sidebar-items|widget-spec|plugin-icon-kind|manifest-entry-path)\.js$/
const CLI_CONTRACT_RE = /^dist\/(?:index|automation-index|automation\/program|commands\/[^/]+|automation\/commands\/[^/]+)\.js$/
const DECLARATION_RE = /\.(?:d\.ts|d\.mts|d\.cts)$/
const RUNTIME_JS_RE = /\.(?:m|c)?js$/
const FUNCTION_DECLARATION_RE = /^export\s+(?:declare\s+)?(?:async\s+)?function\s+/
const KNOWN_ASSET_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.bmp',
  '.avif',
  '.tif',
  '.tiff'
])
const PLUGIN_SUPPLIED_TYPE_RE = /(?:Manifest|Options|Config|Configuration|Input|Inputs|Spec|Request|Params|Arguments|Settings|Theme|Template|Widget|Command|Field|Contribution|Metadata|Definition|Descriptor)$/i
const HOST_PROVIDED_TYPE_RE = /^(?:PluginContext|TestHarness|PluginAi|Omniscio)$|^Plugin[A-Z][A-Za-z0-9_]*$|(?:Context|Bridge[A-Z]\w*|TestHarness|Test[A-Z]\w*|Api|Client|Handle|Connection|Session|Result|Response|Event|Subscription|Logger|Host)$/i
const UNKNOWN_DETAIL = 'needs investigation'
const PRIVATE_HELPER_DETAIL = 'private helper'
const PLUGIN_IMPLEMENTED_ROOTS = ['PluginManifest', 'PluginBackend']
const HOST_AGGREGATE_RE = /^(?:PluginContext|TestHarness|PluginAi|Omniscio)$/
const TEST_SUPPORT_FILE_RE = /(?:^|\/)testing\//
const MANIFEST_ENVIRONMENT_FIELDS = ['type', 'engines', 'os', 'cpu', 'sideEffects']
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall']
const CLI_CALL_PATTERN = /(new Command|\.requiredOption|\.option|\.argument)\(\s*(['"])((?:\\.|(?!\2)[\s\S])*?)\2/g
const UNENFORCED_PARTNER_DETAIL = 'unenforced partner data'
const NEVER_LOWERABLE_FINDING_KINDS = new Set(['export-removed'])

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

function storeTarEntry(entries, rawName, header, payload, pending) {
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
    entries.set(normalizeTarPath(name), Buffer.from(payload))
  }
}

function tarEntries(tarball) {
  let tar
  try {
    tar = gunzipSync(tarball)
  } catch (error) {
    throw new Error(`unreadable gzip tarball: ${error.message}`)
  }
  const entries = new Map()
  const pending = { path: null, size: null }
  let at = 0
  while (at + TAR_BLOCK <= tar.length) {
    const header = tar.subarray(at, at + TAR_BLOCK)
    const rawName = tarText(header, 0, TAR_NAME_END)
    if (rawName === '') break
    const size = pending.size ?? tarSize(header)
    const dataStart = at + TAR_BLOCK
    if (dataStart + size > tar.length) throw new Error('truncated tar entry')
    storeTarEntry(entries, rawName, header, tar.subarray(dataStart, dataStart + size), pending)
    at = dataStart + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK
  }
  return entries
}

function digestFileHashes(files) {
  const hash = createHash('sha256')
  const sorted = [...files.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  for (const [filePath, fileHash] of sorted) {
    hash.update(filePath)
    hash.update('\0')
    hash.update(fileHash)
    hash.update('\n')
  }
  return hash.digest('hex')
}

const DEPENDENCY_MAPS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

function canonicalManifestBytes(bytes) {
  let parsed
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch {
    return bytes
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return bytes
  const normalized = { ...parsed }
  for (const key of DEPENDENCY_MAPS) {
    const map = parsed[key]
    if (map === null || typeof map !== 'object' || Array.isArray(map)) continue
    const sorted = {}
    for (const dependency of Object.keys(map).sort()) sorted[dependency] = map[dependency]
    normalized[key] = sorted
  }
  return Buffer.from(JSON.stringify(normalized), 'utf8')
}

export function canonicalPackageDigest(tarball) {
  const files = tarEntries(Buffer.isBuffer(tarball) ? tarball : Buffer.from(tarball))
  const hashes = new Map()
  for (const [filePath, bytes] of files) {
    const content = filePath === 'package.json' ? canonicalManifestBytes(bytes) : bytes
    hashes.set(filePath, createHash('sha256').update(content).digest('hex'))
  }
  return digestFileHashes(hashes)
}

function isVersionCarryingFile(filePath) {
  return filePath === 'package.json' || /(?:^|\/)sdk-facts\.(?:js|d\.ts)$/.test(filePath)
}

export function versionedPackageDigest(tarball, fromVersion, toVersion) {
  if (typeof fromVersion !== 'string' || fromVersion === '' || typeof toVersion !== 'string' || toVersion === '') {
    throw new Error('versionedPackageDigest needs fromVersion and toVersion')
  }
  const files = tarEntries(Buffer.isBuffer(tarball) ? tarball : Buffer.from(tarball))
  const hashes = new Map()
  for (const [filePath, bytes] of files) {
    const replaced = isVersionCarryingFile(filePath)
      ? Buffer.from(bytes.toString('utf8').split(fromVersion).join(toVersion), 'utf8')
      : bytes
    const content = filePath === 'package.json' ? canonicalManifestBytes(replaced) : replaced
    hashes.set(filePath, createHash('sha256').update(content).digest('hex'))
  }
  return digestFileHashes(hashes)
}

function isNoisePath(filePath) {
  const base = filePath.slice(filePath.lastIndexOf('/') + 1).toLowerCase()
  if (base.endsWith('.map') || base.endsWith('.md')) return true
  if (base === 'license' || base.startsWith('license.')) return true
  return base === 'readme' || base === 'changelog'
}

function firstSemver(text) {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(String(text ?? ''))
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function rangeMatchesVersion(range, version) {
  if (!range || !version) return false
  const spec = String(range).trim()
  if (spec === 'workspace:^' || spec === 'workspace:*' || spec === '*') return true
  if (spec.includes(version)) return true
  const base = firstSemver(spec)
  const target = firstSemver(version)
  if (!base || !target) return false
  if (spec.startsWith('^')) return target[0] === base[0] && compareSemver(target, base) >= 0
  if (spec.startsWith('~')) return target[0] === base[0] && target[1] === base[1] && compareSemver(target, base) >= 0
  return compareSemver(target, base) === 0
}

function findingId(pkgName, kind, filePath, detail) {
  return sha256Hex(canonicalJson({ package: pkgName, kind, path: filePath, detail })).slice(0, 16)
}

function makeFinding(pkgName, kind, filePath, detail, severity, needsEvidence) {
  return {
    id: findingId(pkgName, kind, filePath, detail),
    package: pkgName,
    kind,
    path: filePath,
    detail,
    severity,
    needsEvidence
  }
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function sortFindings(findings) {
  return findings.sort((a, b) => {
    return compareStrings(a.package, b.package) || compareStrings(a.kind, b.kind) ||
      compareStrings(a.path, b.path) || compareStrings(a.detail, b.detail) || compareStrings(a.id, b.id)
  })
}

function maxSeverityFrom(findings, fallback) {
  let severity = fallback
  for (const finding of findings) {
    if ((SEVERITY_RANK.get(finding.severity) ?? -1) > (SEVERITY_RANK.get(severity) ?? -1)) {
      severity = finding.severity
    }
  }
  return severity
}

function normalizeSdkVersionLiteral(text) {
  return text.replace(/(AMC_PLUGIN_SDK_VERSION\s*[:=]\s*)(['"])[^'"]*\2/g, '$1$2<version>$2')
}

function extractQuotedStrings(block) {
  const out = []
  const re = /"([^"]*)"|'([^']*)'/g
  let match
  while ((match = re.exec(block)) !== null) out.push(match[1] ?? match[2] ?? '')
  return out
}

function extractBounds(block) {
  const bounds = new Map()
  if (!block) return bounds
  const re = /([A-Za-z_$][\w$]*)\s*:\s*(\d+)/g
  let match
  while ((match = re.exec(block)) !== null) bounds.set(match[1], Number(match[2]))
  return bounds
}

function extractPartners(block) {
  const partners = new Set()
  if (!block) return partners
  const re = /\{\s*permission:\s*"([^"]+)"\s*,\s*requires:\s*"([^"]+)"\s*\}/g
  let match
  while ((match = re.exec(block)) !== null) partners.add(`${match[1]}->${match[2]}`)
  return partners
}

function parseSdkFacts(content) {
  const normalized = normalizeSdkVersionLiteral(content)
  const permMatch = /export const PLUGIN_PERMISSIONS = \[([\s\S]*?)\];/.exec(normalized)
  const boundsMatch = /export const MANIFEST_VALUE_BOUNDS = \{([\s\S]*?)\};/.exec(normalized)
  const partnerMatch = /export const PERMISSION_PARTNER_RULES = \[([\s\S]*?)\];/.exec(normalized)
  return {
    permissions: new Set(permMatch ? extractQuotedStrings(permMatch[1]) : []),
    bounds: extractBounds(boundsMatch ? boundsMatch[1] : ''),
    partners: extractPartners(partnerMatch ? partnerMatch[1] : '')
  }
}

function packageFacts(entries) {
  const buffer = entries.get(SDK_FACTS_PATH)
  if (!buffer) return { permissions: new Set(), bounds: new Map(), partners: new Set() }
  return parseSdkFacts(buffer.toString('utf8'))
}

function comparePermissionUnion(pkgName, baseFacts, candFacts, findings) {
  for (const permission of [...candFacts.permissions].sort()) {
    if (baseFacts.permissions.has(permission)) continue
    findings.push(makeFinding(pkgName, 'permission-added', `permissions#${permission}`,
      'permission added to PLUGIN_PERMISSIONS', 'minor', false))
  }
  for (const permission of [...baseFacts.permissions].sort()) {
    if (candFacts.permissions.has(permission)) continue
    findings.push(makeFinding(pkgName, 'permission-removed', `permissions#${permission}`,
      'permission removed from PLUGIN_PERMISSIONS', 'major', true))
  }
}

function compareBounds(pkgName, factsFile, baseFacts, candFacts, findings) {
  const keys = [...new Set([...baseFacts.bounds.keys(), ...candFacts.bounds.keys()])].sort()
  for (const key of keys) {
    const had = baseFacts.bounds.has(key)
    const has = candFacts.bounds.has(key)
    const filePath = `${factsFile}#MANIFEST_VALUE_BOUNDS.${key}`
    if (!has) {
      findings.push(makeFinding(pkgName, 'manifest-rule-changed', filePath,
        `manifest bound removed: ${key} was ${baseFacts.bounds.get(key)}`, 'major', true))
      continue
    }
    if (!had) {
      findings.push(makeFinding(pkgName, 'manifest-rule-changed', filePath,
        `manifest bound added: ${key} = ${candFacts.bounds.get(key)}`, 'minor', false))
      continue
    }
    const oldValue = baseFacts.bounds.get(key)
    const newValue = candFacts.bounds.get(key)
    if (oldValue === newValue) continue
    const lower = key.toLowerCase()
    const tightened = (lower.includes('max') && newValue < oldValue) || (lower.includes('min') && newValue > oldValue)
    findings.push(makeFinding(pkgName, 'manifest-rule-changed', filePath,
      `manifest bound changed: ${key} ${oldValue} -> ${newValue}`, tightened ? 'major' : 'minor', tightened))
  }
}

function comparePartnerRules(pkgName, factsFile, baseFacts, candFacts, findings) {
  for (const rule of [...candFacts.partners].sort()) {
    if (baseFacts.partners.has(rule)) continue
    findings.push(makeFinding(pkgName, 'manifest-rule-changed', `${factsFile}#PERMISSION_PARTNER_RULES.${rule}`,
      UNENFORCED_PARTNER_DETAIL, 'patch', false))
  }
  for (const rule of [...baseFacts.partners].sort()) {
    if (candFacts.partners.has(rule)) continue
    findings.push(makeFinding(pkgName, 'manifest-rule-changed', `${factsFile}#PERMISSION_PARTNER_RULES.${rule}`,
      UNENFORCED_PARTNER_DETAIL, 'patch', false))
  }
}

function compareSdkFacts(pkgName, baseFacts, candFacts, findings) {
  comparePermissionUnion(pkgName, baseFacts, candFacts, findings)
  compareBounds(pkgName, SDK_FACTS_PATH, baseFacts, candFacts, findings)
  comparePartnerRules(pkgName, SDK_FACTS_PATH, baseFacts, candFacts, findings)
}

function factsConstants(entries) {
  const constants = new Map()
  const buffer = entries.get(SDK_FACTS_PATH)
  if (!buffer) return constants
  for (const chunk of stripTsComments(normalizeSdkVersionLiteral(buffer.toString('utf8'))).split(/^(?=export )/m)) {
    const match = /^export const ([A-Za-z_$][\w$]*)\s*=\s*([\s\S]*?);?\s*$/.exec(chunk)
    if (!match || match[1] === 'AMC_PLUGIN_SDK_VERSION' || SDK_FACTS_SPECIAL_DECLARATIONS.has(match[1])) continue
    constants.set(match[1], match[2].replace(/\s+/g, ' '))
  }
  return constants
}

function compareFactsConstants(pkgName, baseEntries, candEntries, findings) {
  const base = factsConstants(baseEntries)
  const cand = factsConstants(candEntries)
  const declared = `${SDK_FACTS_DTS}#`
  const reported = new Set(findings
    .filter((finding) => finding.path.startsWith(declared) && finding.detail !== PRIVATE_HELPER_DETAIL)
    .map((finding) => finding.path.slice(declared.length)))
  for (const name of [...new Set([...base.keys(), ...cand.keys()])].sort()) {
    if (reported.has(name) || base.get(name) === cand.get(name)) continue
    const added = !base.has(name)
    const event = added ? 'added' : cand.has(name) ? 'changed' : 'removed'
    findings.push(makeFinding(pkgName, 'runtime-contract-changed', `${SDK_FACTS_PATH}#${name}`,
      `facts constant ${event}: ${name}`, added ? 'minor' : 'major', !added))
  }
}

function compareManifestEnvironment(pkgName, baseManifest, candManifest, findings) {
  for (const field of MANIFEST_ENVIRONMENT_FIELDS) {
    const before = canonicalJson(baseManifest[field])
    const after = canonicalJson(candManifest[field])
    if (before === after) continue
    const lifted = field !== 'type' && candManifest[field] === undefined
    findings.push(makeFinding(pkgName, 'runtime-contract-changed', `package.json#${field}`,
      `${field} changed ${before} -> ${after}`, lifted ? 'minor' : 'major', !lifted))
  }
}

function compareInstallScripts(pkgName, baseManifest, candManifest, findings) {
  for (const hook of INSTALL_SCRIPTS) {
    const before = baseManifest.scripts?.[hook]
    const after = candManifest.scripts?.[hook]
    if (before === after) continue
    const filePath = `package.json#scripts.${hook}`
    if (after === undefined) {
      findings.push(makeFinding(pkgName, 'runtime-contract-changed', filePath,
        `install script removed: ${hook}`, 'major', true))
    } else {
      findings.push(makeFinding(pkgName, 'unknown-change', filePath,
        `install script ${before === undefined ? 'added' : 'changed'}: ${hook}`, 'hold', false))
    }
  }
}

function flattenEntryPoints(manifest) {
  const out = new Map()
  for (const field of ['main', 'module', 'types']) {
    if (typeof manifest[field] === 'string') out.set(field, manifest[field])
  }
  const walk = (value, prefix) => {
    if (typeof value === 'string') {
      out.set(prefix, value)
      return
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return
    for (const [key, child] of Object.entries(value).sort(([a], [b]) => compareStrings(a, b))) {
      const next = prefix === '' ? key : `${prefix}/${key}`
      walk(child, next)
    }
  }
  if (manifest.exports && typeof manifest.exports === 'object') walk(manifest.exports, 'exports:')
  else if (typeof manifest.exports === 'string') out.set('exports', manifest.exports)
  if (typeof manifest.bin === 'string') out.set('bin', manifest.bin)
  else if (manifest.bin && typeof manifest.bin === 'object') {
    for (const [nameKey, target] of Object.entries(manifest.bin).sort(([a], [b]) => compareStrings(a, b))) {
      if (typeof target === 'string') out.set(`bin:${nameKey}`, target)
    }
  }
  return out
}

function compareEntryPoints(pkgName, baseManifest, candManifest, findings) {
  const base = flattenEntryPoints(baseManifest)
  const cand = flattenEntryPoints(candManifest)
  const keys = [...new Set([...base.keys(), ...cand.keys()])].sort()
  for (const key of keys) {
    const had = base.has(key)
    const has = cand.has(key)
    const filePath = `package.json#${key}`
    if (had && !has) {
      findings.push(makeFinding(pkgName, 'export-removed', filePath,
        `entry point removed: ${key} -> ${base.get(key)}`, 'major', true))
    } else if (!had && has) {
      findings.push(makeFinding(pkgName, 'export-added', filePath,
        `entry point added: ${key} -> ${cand.get(key)}`, 'minor', false))
    } else if (base.get(key) !== cand.get(key)) {
      findings.push(makeFinding(pkgName, 'export-removed', filePath,
        `entry point changed: ${key} ${base.get(key)} -> ${cand.get(key)}`, 'major', true))
    }
  }
}

function dependencySeverity(oldSpec, newSpec) {
  const oldVersion = firstSemver(oldSpec)
  const newVersion = firstSemver(newSpec)
  if (oldVersion && newVersion && oldVersion[0] !== newVersion[0]) return 'major'
  return 'patch'
}

function compareDependencies(pkgName, baseManifest, candManifest, context, findings) {
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const base = baseManifest[field] && typeof baseManifest[field] === 'object' ? baseManifest[field] : {}
    const cand = candManifest[field] && typeof candManifest[field] === 'object' ? candManifest[field] : {}
    const names = [...new Set([...Object.keys(base), ...Object.keys(cand)])].sort()
    for (const dep of names) {
      const had = Object.hasOwn(base, dep)
      const has = Object.hasOwn(cand, dep)
      const filePath = `package.json#${field}.${dep}`
      if (had && !has) {
        findings.push(makeFinding(pkgName, 'dependency-changed', filePath,
          `${field}.${dep} removed (was ${base[dep]})`, 'major', true))
        continue
      }
      if (!had && has) {
        findings.push(makeFinding(pkgName, 'dependency-changed', filePath,
          `${field}.${dep} added (${cand[dep]})`, field === 'optionalDependencies' ? 'hold' : 'minor', false))
        continue
      }
      if (base[dep] === cand[dep]) continue
      if (context.internalNames.has(dep) && rangeMatchesVersion(cand[dep], context.candidateVersions.get(dep))) continue
      const severity = dependencySeverity(base[dep], cand[dep])
      findings.push(makeFinding(pkgName, 'dependency-changed', filePath,
        `${field}.${dep} changed ${base[dep]} -> ${cand[dep]}`, severity, severity === 'major'))
    }
  }
}

function consumeQuotedText(text, index, quote) {
  const ch = text[index]
  if (ch === '\\') {
    return { out: ch + (text[index + 1] ?? ''), index: index + 2, quote }
  }
  if (ch === quote) return { out: ch, index: index + 1, quote: '' }
  return { out: ch, index: index + 1, quote }
}

function consumeCommentText(text, index, ch, next) {
  if (ch !== '/') return null
  if (next === '*') {
    const end = text.indexOf('*/', index + 2)
    const stop = end < 0 ? text.length : end + 2
    return { out: text.slice(index, stop).replace(/[^\n]/g, ' '), index: stop }
  }
  if (next === '/') {
    const end = text.indexOf('\n', index + 2)
    const stop = end < 0 ? text.length : end
    return { out: ' '.repeat(stop - index), index: stop }
  }
  return null
}

function stripTsComments(text) {
  let out = ''
  let index = 0
  let quote = ''
  while (index < text.length) {
    const ch = text[index]
    if (quote) {
      const step = consumeQuotedText(text, index, quote)
      out += step.out
      index = step.index
      quote = step.quote
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      out += ch
      index += 1
      continue
    }
    const comment = consumeCommentText(text, index, ch, text[index + 1])
    if (comment) {
      out += comment.out
      index = comment.index
      continue
    }
    out += ch
    index += 1
  }
  return out
}

function isBlockDeclaration(stmtStart) {
  return /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:interface|class|enum|namespace|module|const\s+enum)\b/.test(stmtStart)
}

function statementEnd(text, start, blockBody) {
  let depth = 0
  let quote = ''
  let index = start
  while (index < text.length) {
    const ch = text[index]
    if (quote) {
      if (ch === '\\') {
        index += 2
        continue
      }
      if (ch === quote) quote = ''
      index += 1
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      index += 1
      continue
    }
    if (ch === '{' || ch === '(' || ch === '[') depth += 1
    else if (ch === '}' || ch === ')' || ch === ']') {
      depth -= 1
      if (blockBody && depth === 0 && ch === '}') return index + 1
    } else if (ch === ';' && depth === 0) return index + 1
    index += 1
  }
  return text.length
}

function addStatementDeclaration(stmt, declarations) {
  const text = stmt.replace(/\s+/g, ' ').trim()
  const named = /^export\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/.exec(text)
  if (named) {
    for (const rawItem of named[1].split(',')) {
      const item = rawItem.trim()
      if (item === '') continue
      const parts = item.split(/\s+as\s+/)
      const exported = (parts[1] ?? parts[0]).trim()
      const source = named[2] ? ` from '${named[2]}'` : ''
      declarations.set(exported, `export { ${item} }${source}`)
    }
    return
  }
  const patterns = [
    [/^export\s+(?:declare\s+)?(?:abstract\s+)?(?:interface|class|enum|namespace|module|const\s+enum)\s+([A-Za-z_$][\w$]*)/, null],
    [/^export\s+(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/, null],
    [/^export\s+(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, null],
    [/^export\s+(?:declare\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, null]
  ]
  for (const [pattern] of patterns) {
    const match = pattern.exec(text)
    if (match) {
      declarations.set(match[1], text)
      return
    }
  }
  if (/^export\s+default\b/.test(text)) declarations.set('default', text)
}

function extractDeclarations(rawText) {
  const text = stripTsComments(normalizeSdkVersionLiteral(rawText))
  const declarations = new Map()
  let index = 0
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index])) index += 1
    if (index >= text.length) break
    if (text.startsWith('export', index) && /[\s{*]/.test(text[index + 6] ?? ' ')) {
      const blockBody = isBlockDeclaration(text.slice(index, index + 80))
      const end = statementEnd(text, index, blockBody)
      addStatementDeclaration(text.slice(index, end), declarations)
      index = end
      continue
    }
    if (text.startsWith('import', index)) {
      const end = statementEnd(text, index, false)
      index = end > index ? end : index + 1
      continue
    }
    const nextBreak = text.slice(index).search(/[\n;]/)
    index = nextBreak < 0 ? text.length : index + nextBreak + 1
  }
  return declarations
}

function extractUnionTemplate(text) {
  const groups = []
  const re = /(?:'[^'\n]*'|"[^"\n]*")(?:\s*\|\s*(?:'[^'\n]*'|"[^"\n]*"))*/g
  const skeleton = text.replace(re, (match) => {
    const members = []
    const litRe = /'([^'\n]*)'|"([^"\n]*)"/g
    let lit
    while ((lit = litRe.exec(match)) !== null) members.push(lit[1] ?? lit[2] ?? '')
    groups.push(new Set(members))
    return `__union_${groups.length - 1}__`
  })
  return { skeleton, groups }
}

function sameMemberSet(left, right) {
  if (left.size !== right.size) return false
  for (const member of left) if (!right.has(member)) return false
  return true
}

function classifyUnionChange(oldText, newText) {
  const base = extractUnionTemplate(oldText)
  const cand = extractUnionTemplate(newText)
  if (base.groups.length === 0 || base.groups.length !== cand.groups.length) return null
  if (base.skeleton !== cand.skeleton) return null
  let widened = false
  let narrowed = false
  let changed = false
  for (let index = 0; index < base.groups.length; index += 1) {
    const oldSet = base.groups[index]
    const newSet = cand.groups[index]
    if (sameMemberSet(oldSet, newSet)) continue
    changed = true
    const added = [...newSet].some((member) => !oldSet.has(member))
    const removed = [...oldSet].some((member) => !newSet.has(member))
    if (added && !removed) widened = true
    else if (removed && !added) narrowed = true
    else return 'type-changed'
  }
  if (!changed) return null
  if (widened && !narrowed) return 'union-widened'
  if (narrowed && !widened) return 'union-narrowed'
  return 'type-changed'
}

const CONST_TUPLE_RE = /^export\s+(?:declare\s+)?const\s+([A-Za-z_$][\w$]*)\s*:\s*readonly\s*\[([\s\S]*?)\]\s*;?$/

function strictStringTupleValues(text) {
  const match = CONST_TUPLE_RE.exec(text)
  if (!match) return null
  const body = match[2].trim()
  if (body === '') return []
  let values
  try {
    values = JSON.parse(`[${body}]`)
  } catch {
    return null
  }
  if (!Array.isArray(values) || values.some((value) => typeof value !== 'string')) return null
  return values
}

function hasDuplicateValues(values) {
  return new Set(values).size !== values.length
}

function sameOrderedValues(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function classifyAppendOnlyList(oldValues, newValues) {
  if (hasDuplicateValues(oldValues) || hasDuplicateValues(newValues)) return 'type-changed'
  if (newValues.length >= oldValues.length && oldValues.every((value, index) => newValues[index] === value)) {
    return newValues.length === oldValues.length ? 'equal' : 'union-widened'
  }
  if (oldValues.length > newValues.length && newValues.every((value, index) => oldValues[index] === value)) {
    return 'union-narrowed'
  }
  return 'type-changed'
}

function classifyConstTupleChange(pkgName, originFilePath, name, oldText, newText) {
  const oldIsTuple = CONST_TUPLE_RE.test(oldText)
  const newIsTuple = CONST_TUPLE_RE.test(newText)
  if (!oldIsTuple && !newIsTuple) return null
  const oldValues = strictStringTupleValues(oldText)
  const newValues = strictStringTupleValues(newText)
  if (oldValues === null || newValues === null) return 'type-changed'
  if (sameOrderedValues(oldValues, newValues)) return 'equal'
  const eligible = pkgName === SDK_FACTS_PACKAGE && originFilePath === SDK_FACTS_DTS &&
    SDK_FACTS_APPEND_ONLY_LISTS.has(name)
  if (!eligible) return 'type-changed'
  return classifyAppendOnlyList(oldValues, newValues)
}

function matchingDelimiterIndex(text, openIndex, openChar, closeChar) {
  let depth = 0
  let quote = ''
  for (let index = openIndex; index < text.length; index += 1) {
    const ch = text[index]
    if (quote) {
      if (ch === '\\') {
        index += 1
        continue
      }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === openChar) depth += 1
    else if (ch === closeChar) {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function matchingBraceIndex(text, openIndex) {
  return matchingDelimiterIndex(text, openIndex, '{', '}')
}

function matchingParenIndex(text, openIndex) {
  return matchingDelimiterIndex(text, openIndex, '(', ')')
}

function memberBodyRange(text) {
  const interfaceMatch = /^export\s+(?:declare\s+)?interface\s+[A-Za-z_$][\w$]*/.exec(text)
  if (interfaceMatch) {
    const open = text.indexOf('{', interfaceMatch[0].length)
    if (open < 0) return null
    const close = matchingBraceIndex(text, open)
    if (close < 0) return null
    const tail = text.slice(close + 1).trim().replace(/;$/, '').trim()
    return tail === '' ? { open, close } : null
  }
  const typeMatch = /^export\s+(?:declare\s+)?type\s+[A-Za-z_$][\w$]*\s*=\s*\{/.exec(text)
  if (!typeMatch) return null
  const open = text.indexOf('{', typeMatch[0].length - 1)
  if (open < 0) return null
  const close = matchingBraceIndex(text, open)
  if (close < 0) return null
  const tail = text.slice(close + 1).trim().replace(/;$/, '').trim()
  return tail === '' ? { open, close } : null
}

function splitMemberChunks(body) {
  const chunks = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let index = 0; index < body.length; index += 1) {
    const ch = body[index]
    if (quote) {
      if (ch === '\\') {
        index += 1
        continue
      }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{' || ch === '(' || ch === '[') depth += 1
    else if (ch === '}' || ch === ')' || ch === ']') depth -= 1
    else if (ch === ';' && depth === 0) {
      chunks.push(body.slice(start, index))
      start = index + 1
    }
  }
  const tail = body.slice(start).trim()
  if (tail !== '') chunks.push(tail)
  return chunks.map((chunk) => chunk.trim()).filter((chunk) => chunk !== '')
}

function splitTopLevelText(text, separator) {
  const parts = []
  let start = 0
  let depth = 0
  let angle = 0
  let quote = ''
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    if (quote) {
      if (ch === '\\') index += 1
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '(' || ch === '{' || ch === '[') depth += 1
    else if (ch === ')' || ch === '}' || ch === ']') depth -= 1
    else if (ch === '<') angle += 1
    else if (ch === '>' && angle > 0 && text[index - 1] !== '=') angle -= 1
    else if (ch === separator && depth === 0 && angle === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((part) => part.trim()).filter((part) => part !== '')
}

function memberName(raw) {
  if (raw.startsWith('"') || raw.startsWith("'")) return raw.slice(1, -1)
  return raw
}

function parseMemberChunk(chunk) {
  const text = chunk.replace(/\s+/g, ' ').trim()
  const property = /^(?:readonly\s+)?([A-Za-z_$][\w$]*|"[^"]+"|'[^']+')\s*(\?)?\s*:\s*(.+)$/.exec(text)
  if (property) {
    return { name: memberName(property[1]), optional: property[2] === '?', kind: 'property', type: property[3].trim(), text }
  }
  const method = /^(?:readonly\s+)?([A-Za-z_$][\w$]*|"[^"]+"|'[^']+')\s*(\?)?\s*(?:<[\s\S]*?>)?\s*\(/.exec(text)
  if (method) return { name: memberName(method[1]), optional: method[2] === '?', kind: 'method', text }
  const indexSignature = /^\[\s*([^\]]+)\]\s*(\?)?\s*:/.exec(text)
  if (indexSignature) {
    return { name: `[${indexSignature[1].trim()}]`, optional: indexSignature[2] === '?', kind: 'other', text }
  }
  if (/^[<(]/.test(text)) return { name: '#call', optional: false, kind: 'other', text }
  return null
}

function parseMembersFromBody(body) {
  const members = new Map()
  for (const chunk of splitMemberChunks(body)) {
    const member = parseMemberChunk(chunk)
    if (!member) return null
    let key = member.name
    let suffix = 2
    while (members.has(key)) {
      key = `${member.name}#${suffix}`
      suffix += 1
    }
    members.set(key, member)
  }
  return members
}

function parseMemberDeclaration(text) {
  const range = memberBodyRange(text)
  if (!range) return null
  const members = parseMembersFromBody(text.slice(range.open + 1, range.close))
  if (!members) return null
  const header = text.slice(0, range.open).replace(/\s+/g, ' ').trim()
  return { header, members }
}

function parseParam(rawText, index) {
  const text = rawText.replace(/\s+/g, ' ').trim()
  if (text === '') return null
  const match = /^(\.\.\.)?([A-Za-z_$][\w$]*)\s*(\?)?\s*(?::\s*([\s\S]+))?$/.exec(text)
  if (!match) return { name: `arg${index}`, optional: false, rest: false, type: text, text }
  return { name: match[2] || `arg${index}`, optional: match[3] === '?', rest: match[1] === '...', type: match[4] || '', text }
}

function callableFromText(text, openIndex, name, prefix) {
  const close = matchingParenIndex(text, openIndex)
  if (close < 0) return null
  const params = splitTopLevelText(text.slice(openIndex + 1, close), ',').map(parseParam).filter(Boolean)
  const suffix = text.slice(close + 1).trim().replace(/;\s*$/, '').trim()
  const returnType = suffix.startsWith(':') ? suffix.slice(1).trim() : suffix
  return { name, prefix, params, returnType }
}

function parseCallable(rawText) {
  const text = rawText.replace(/\s+/g, ' ').trim().replace(/;\s*$/, '').trim()
  const fn = /^(?:export\s+)?(?:declare\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^()]*>)?\s*\(/.exec(text)
  if (fn) return callableFromText(text, fn[0].length - 1, fn[1], fn[0].slice(0, -1).trim())
  if (/^(?:export|declare|const|let|var|class|type|interface|enum|namespace)\b/.test(text)) return null
  const method = /^(?:readonly\s+)?([A-Za-z_$][\w$]*)\s*(\?)?\s*(?:<[^()]*>)?\s*\(/.exec(text)
  if (!method) return null
  return callableFromText(text, method[0].length - 1, method[1], text.slice(0, method[0].length - 1).trim())
}

function normalizeTypeText(text) {
  return text.replace(/\s+/g, ' ').trim().replace(/;\s*$/, '').trim()
}

function objectTypeBody(typeText) {
  if (!typeText.startsWith('{')) return null
  const close = matchingBraceIndex(typeText, 0)
  return close === typeText.length - 1 ? typeText.slice(1, close) : null
}

function unwrapTypeWrapper(typeText) {
  const arrayAngle = /^(Array|ReadonlyArray)<([\s\S]+)>$/.exec(typeText)
  if (arrayAngle) return { wrapper: arrayAngle[1], inner: arrayAngle[2].trim() }
  const promise = /^Promise<([\s\S]+)>$/.exec(typeText)
  if (promise) return { wrapper: 'Promise', inner: promise[1].trim() }
  const suffixArray = /^(readonly\s+)?([\s\S]+)\[\]$/.exec(typeText)
  if (suffixArray) return { wrapper: suffixArray[1] ? 'ReadonlyArray' : 'Array', inner: suffixArray[2].trim() }
  return null
}

let activeDeclarationContext = null

function declarationOwnership(name) {
  if (/^Bridge[A-Z]/.test(name)) return 'host'
  if (HOST_AGGREGATE_RE.test(name)) return 'host'
  if (PLUGIN_SUPPLIED_TYPE_RE.test(name)) return 'plugin'
  if (/^Plugin[A-Z][A-Za-z0-9_]*$/.test(name) || HOST_PROVIDED_TYPE_RE.test(name)) return 'host'
  return 'unknown'
}

function isWidenedTypeChange(oldType, newType) {
  const base = normalizeTypeText(oldType)
  const cand = normalizeTypeText(newType)
  if (base === cand) return true
  if (cand === 'unknown' || cand === 'any') return base !== 'any'
  const baseParts = splitTopLevelText(base, '|')
  const candParts = splitTopLevelText(cand, '|')
  if (candParts.length <= baseParts.length) return false
  return baseParts.every((part) => candParts.includes(part))
}

function parseFunctionTypeExpression(text) {
  const normalized = normalizeTypeText(text)
  if (!normalized.startsWith('(')) return null
  const close = matchingParenIndex(normalized, 0)
  if (close < 0) return null
  const rest = normalized.slice(close + 1).trim()
  if (!rest.startsWith('=>')) return null
  const params = splitTopLevelText(normalized.slice(1, close), ',').map(parseParam).filter(Boolean)
  return { params, returnType: rest.slice(2).trim() }
}

function compareTypeExpressions(pkgName, declPath, pathName, oldType, newType, findings, ownership = 'unknown') {
  const base = normalizeTypeText(oldType)
  const cand = normalizeTypeText(newType)
  if (base === cand) return 'equal'
  const baseBody = objectTypeBody(base)
  const candBody = objectTypeBody(cand)
  if (baseBody !== null && candBody !== null) {
    const baseMembers = parseMembersFromBody(baseBody)
    const candMembers = parseMembersFromBody(candBody)
    if (!baseMembers || !candMembers) return 'different'
    compareObjectTypeMembers(pkgName, declPath, pathName, baseMembers, candMembers, findings, ownership)
    return 'handled'
  }
  const baseFn = parseFunctionTypeExpression(base)
  const candFn = parseFunctionTypeExpression(cand)
  if (baseFn && candFn) {
    compareCallableSignature(pkgName, declPath, pathName, baseFn, candFn, findings, ownership)
    return 'handled'
  }
  const baseWrap = unwrapTypeWrapper(base)
  const candWrap = unwrapTypeWrapper(cand)
  if (baseWrap && candWrap && baseWrap.wrapper === candWrap.wrapper) {
    return compareTypeExpressions(pkgName, declPath, pathName, baseWrap.inner, candWrap.inner, findings, ownership)
  }
  return 'different'
}

function compareChangedPropertyType(pkgName, declPath, pathName, oldMember, newMember, findings, ownership) {
  const outcome = compareTypeExpressions(pkgName, declPath, pathName, oldMember.type, newMember.type, findings, ownership)
  if (outcome === 'equal' || outcome === 'handled') return true
  const unionClass = classifyUnionChange(oldMember.type, newMember.type)
  if (unionClass === 'union-widened') {
    findings.push(makeFinding(pkgName, 'union-widened', declPath,
      `string-literal union widened in ${pathName}`, 'minor', false))
    return true
  }
  if (unionClass === 'union-narrowed') {
    findings.push(makeFinding(pkgName, 'union-narrowed', declPath,
      `string-literal union narrowed in ${pathName}`, 'major', true))
    return true
  }
  return false
}

function compareChangedMember(pkgName, declPath, pathName, oldMember, newMember, findings, ownership) {
  if (oldMember.optional !== newMember.optional) return false
  if (oldMember.kind === 'property' && newMember.kind === 'property') {
    return compareChangedPropertyType(pkgName, declPath, pathName, oldMember, newMember, findings, ownership)
  }
  if (oldMember.kind === 'method' && newMember.kind === 'method') {
    const base = parseCallable(oldMember.text)
    const cand = parseCallable(newMember.text)
    if (!base || !cand || base.prefix !== cand.prefix) return false
    return compareCallableSignature(pkgName, declPath, pathName, base, cand, findings, ownership)
  }
  return false
}

function addRequiredMemberFinding(pkgName, declPath, childPath, ownership, findings) {
  const detail = `required member added: ${childPath}`
  if (ownership === 'host') {
    findings.push(makeFinding(pkgName, 'type-changed', declPath, detail, 'minor', false))
    return
  }
  if (ownership === 'plugin') {
    findings.push(makeFinding(pkgName, 'type-changed', declPath, detail, 'major', true))
    return
  }
  findings.push(makeFinding(pkgName, 'type-changed', `${declPath}#${childPath}`, UNKNOWN_DETAIL, 'hold', false))
}

function compareObjectTypeMembers(pkgName, declPath, pathName, baseMembers, candMembers, findings, ownership = 'unknown') {
  const keys = [...new Set([...baseMembers.keys(), ...candMembers.keys()])].sort()
  for (const key of keys) {
    const oldMember = baseMembers.get(key)
    const newMember = candMembers.get(key)
    const childPath = `${pathName}.${key}`
    if (oldMember && !newMember) {
      findings.push(makeFinding(pkgName, 'type-changed', declPath,
        `member removed: ${childPath}`, 'major', true))
      continue
    }
    if (!oldMember && newMember) {
      const detail = `${newMember.optional ? 'optional' : 'required'} member added: ${childPath}`
      if (newMember.optional) {
        findings.push(makeFinding(pkgName, 'type-changed', declPath, detail, 'minor', false))
      } else {
        addRequiredMemberFinding(pkgName, declPath, childPath, ownership, findings)
      }
      continue
    }
    if (oldMember.text === newMember.text) continue
    if (!compareChangedMember(pkgName, declPath, childPath, oldMember, newMember, findings, ownership)) {
      findings.push(makeFinding(pkgName, 'type-changed', declPath,
        `member changed: ${childPath}`, 'major', true))
    }
  }
}

function lookupDeclaration(map, name, filePath) {
  if (!map) return null
  const own = map.get(filePath)
  if (own && own.has(name)) return { text: own.get(name), filePath }
  for (const [otherPath, declarations] of map) {
    if (otherPath === filePath) continue
    if (declarations.has(name)) return { text: declarations.get(name), filePath: otherPath }
  }
  return null
}

function extendsOnlyOptionalMembers(oldName, newName, context) {
  if (!context || !context.baseFileDecls || !context.candFileDecls) return false
  const baseOld = lookupDeclaration(context.baseFileDecls, oldName, context.filePath)
  const candOld = lookupDeclaration(context.candFileDecls, oldName, context.filePath)
  const candNew = lookupDeclaration(context.candFileDecls, newName, context.filePath)
  if (!baseOld || !candOld || !candNew) return false
  const oldResolved = resolveDeclarationText(baseOld.text, baseOld.filePath, context.baseFileDecls, new Set())
  const candOldResolved = resolveDeclarationText(candOld.text, candOld.filePath, context.candFileDecls, new Set())
  if (normalizeQuotedLiterals(oldResolved) !== normalizeQuotedLiterals(candOldResolved)) return false
  const newResolved = resolveDeclarationText(candNew.text, candNew.filePath, context.candFileDecls, new Set())
  const header = /^export\s+(?:declare\s+)?interface\s+[A-Za-z_$][\w$]*(?:\s*<[^>]*>)?\s+extends\s+([^{]+)\{/.exec(newResolved)
  if (!header) return false
  const parents = header[1].split(',').map((part) => part.trim().replace(/<[\s\S]*>$/, '').trim())
  if (!parents.includes(oldName)) return false
  const range = memberBodyRange(newResolved)
  if (!range) return false
  const members = parseMembersFromBody(newResolved.slice(range.open + 1, range.close))
  if (!members) return false
  return [...members.values()].every((member) => member.optional)
}

function recordParameterTypeChange(pkgName, declPath, paramPath, oldParam, newParam, findings, writer) {
  const fromPlugin = writer === 'plugin'
  const record = (kind, detail, compatible) => {
    findings.push(makeFinding(pkgName, kind, declPath, detail, compatible ? 'minor' : 'major', !compatible))
  }
  const unionClass = classifyUnionChange(oldParam.type, newParam.type)
  if (unionClass === 'union-widened') {
    record(unionClass, `string-literal union widened in ${paramPath}`, fromPlugin)
    return
  }
  if (unionClass === 'union-narrowed') {
    record(unionClass, `string-literal union narrowed in ${paramPath}`, !fromPlugin)
    return
  }
  if (isWidenedTypeChange(oldParam.type, newParam.type)) {
    record('type-changed', `parameter type widened: ${paramPath}`, fromPlugin)
    return
  }
  if (!fromPlugin && isWidenedTypeChange(newParam.type, oldParam.type)) {
    record('type-changed', `parameter type narrowed: ${paramPath}`, true)
    return
  }
  const oldName = normalizeTypeText(oldParam.type)
  const newName = normalizeTypeText(newParam.type)
  if (/^[A-Za-z_$][\w$]*$/.test(oldName) && /^[A-Za-z_$][\w$]*$/.test(newName) &&
      extendsOnlyOptionalMembers(oldName, newName, activeDeclarationContext)) {
    record('type-changed', `parameter type widened: ${paramPath}`, true)
    return
  }
  record('type-changed', `parameter changed: ${paramPath}`, false)
}

function compareParameter(pkgName, declPath, pathName, oldParam, newParam, findings, writer) {
  if (oldParam.text === newParam.text) return
  const paramPath = `${pathName}.${oldParam.name}`
  if (oldParam.rest !== newParam.rest) {
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `parameter changed: ${paramPath}`, 'major', true))
    return
  }
  if (oldParam.name !== newParam.name) {
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `parameter renamed: ${paramPath} -> ${newParam.name}`, 'patch', false))
  }
  if (oldParam.optional !== newParam.optional) {
    const compatible = newParam.optional === (writer === 'plugin')
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `parameter made ${newParam.optional ? 'optional' : 'required'}: ${paramPath}`,
      compatible ? 'minor' : 'major', !compatible))
  }
  const outcome = compareTypeExpressions(pkgName, declPath, paramPath, oldParam.type, newParam.type, findings, writer)
  if (outcome === 'equal' || outcome === 'handled') return
  recordParameterTypeChange(pkgName, declPath, paramPath, oldParam, newParam, findings, writer)
}

function compareReturnType(pkgName, declPath, pathName, oldReturn, newReturn, findings, writer) {
  if (normalizeTypeText(oldReturn) === normalizeTypeText(newReturn)) return
  const outcome = compareTypeExpressions(pkgName, declPath, `${pathName}.return`, oldReturn, newReturn, findings, writer)
  if (outcome === 'equal' || outcome === 'handled') return
  const accepted = writer === 'plugin' && isWidenedTypeChange(oldReturn, newReturn)
  findings.push(makeFinding(pkgName, 'type-changed', declPath,
    `return type ${accepted ? 'widened' : 'changed'}: ${pathName}`, accepted ? 'minor' : 'major', !accepted))
}

function compareCallableSignature(pkgName, declPath, pathName, base, cand, findings, ownership = 'host') {
  const callback = ownership === 'plugin'
  const paramWriter = callback ? 'host' : 'plugin'
  const shared = Math.min(base.params.length, cand.params.length)
  for (let index = 0; index < shared; index += 1) {
    compareParameter(pkgName, declPath, pathName, base.params[index], cand.params[index], findings, paramWriter)
  }
  for (const param of cand.params.slice(base.params.length)) {
    const detail = `${param.optional ? 'optional' : 'required'} parameter added: ${pathName}.${param.name}`
    const breaking = !callback && !param.optional
    findings.push(makeFinding(pkgName, 'type-changed', declPath, detail, breaking ? 'major' : 'minor', breaking))
  }
  for (const param of base.params.slice(cand.params.length)) {
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `parameter removed: ${pathName}.${param.name}`, 'major', true))
  }
  compareReturnType(pkgName, declPath, pathName, base.returnType, cand.returnType, findings, callback ? 'plugin' : 'host')
  return true
}

function hasMethodMember(members) {
  return [...members.values()].some((member) => member.kind === 'method')
}

function memberParameterTypes(member) {
  if (member.kind === 'method') return parseCallable(member.text)?.params.map((param) => param.type) ?? []
  if (member.kind !== 'property') return []
  const fn = parseFunctionTypeExpression(member.type)
  if (fn) return fn.params.map((param) => param.type)
  const body = objectTypeBody(member.type)
  const nested = body === null ? null : parseMembersFromBody(body)
  return nested ? [...nested.values()].flatMap(memberParameterTypes) : []
}

function declaredParameterTypes(declText) {
  const declaration = parseMemberDeclaration(declText)
  if (declaration) return [...declaration.members.values()].flatMap(memberParameterTypes)
  if (!FUNCTION_DECLARATION_RE.test(declText)) return []
  return parseCallable(declText)?.params.map((param) => param.type) ?? []
}

function pluginWrittenNames(typeText) {
  const type = normalizeTypeText(typeText)
  const fn = parseFunctionTypeExpression(type)
  if (fn) return pluginWrittenNames(fn.returnType)
  const body = objectTypeBody(type)
  const members = body === null ? null : parseMembersFromBody(body)
  if (members) return [...members.values()].flatMap(memberWrittenNames)
  return type.replace(/'[^']*'|"[^"]*"/g, ' ').match(/[A-Za-z_$][\w$]*/g) ?? []
}

function memberWrittenNames(member) {
  if (member.kind === 'property') return pluginWrittenNames(member.type)
  if (member.kind !== 'method') return pluginWrittenNames(member.text)
  const callable = parseCallable(member.text)
  return callable ? pluginWrittenNames(callable.returnType) : []
}

function declarationWrittenNames(declText) {
  const declaration = parseMemberDeclaration(declText)
  if (declaration) {
    return [...pluginWrittenNames(declaration.header), ...[...declaration.members.values()].flatMap(memberWrittenNames)]
  }
  const alias = /^export\s+(?:declare\s+)?type\s[^=]*=([\s\S]*)$/.exec(declText)
  return alias ? pluginWrittenNames(alias[1]) : []
}

function pluginWrittenTypes(fileDecls) {
  const declared = new Map()
  const roots = new Set(PLUGIN_IMPLEMENTED_ROOTS)
  const queue = [...roots]
  for (const [filePath, declarations] of fileDecls) {
    for (const [name, text] of declarations) {
      if (/^export\s+(?:type\s+)?\{/.test(text)) continue
      if (!declared.has(name)) declared.set(name, text)
      if (TEST_SUPPORT_FILE_RE.test(filePath)) continue
      for (const type of declaredParameterTypes(text)) queue.push(...pluginWrittenNames(type))
    }
  }
  const written = new Set()
  while (queue.length > 0) {
    const name = queue.pop()
    const text = declared.get(name)
    if (text === undefined || written.has(name) || HOST_AGGREGATE_RE.test(name)) continue
    const declaration = parseMemberDeclaration(text)
    const hostObject = declaration !== null && hasMethodMember(declaration.members) && !PLUGIN_SUPPLIED_TYPE_RE.test(name)
    if (hostObject && !roots.has(name)) continue
    written.add(name)
    queue.push(...declarationWrittenNames(text))
  }
  return written
}

function typeOwnership(name, members) {
  if (activeDeclarationContext?.pluginWritten.has(name)) return 'plugin'
  return hasMethodMember(members) ? 'host' : declarationOwnership(name)
}

function compareFunctionDeclaration(pkgName, declPath, name, oldText, newText, findings) {
  if (!FUNCTION_DECLARATION_RE.test(oldText) || !FUNCTION_DECLARATION_RE.test(newText)) return false
  const base = parseCallable(oldText)
  const cand = parseCallable(newText)
  if (!base || !cand) return false
  if (base.prefix !== cand.prefix) {
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `declaration changed: ${name}`, 'major', true))
    return true
  }
  return compareCallableSignature(pkgName, declPath, name, base, cand, findings)
}

function compareMemberDeclarations(pkgName, declPath, name, oldText, newText, findings) {
  const base = parseMemberDeclaration(oldText)
  const cand = parseMemberDeclaration(newText)
  if (!base || !cand) return false
  if (base.header !== cand.header) {
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `declaration header changed: ${name}`, 'major', true))
  }
  compareObjectTypeMembers(pkgName, declPath, name, base.members, cand.members, findings, typeOwnership(name, cand.members))
  return true
}

function docText(lines) {
  return lines
    .join('\n')
    .replace(/\/\*\*/g, ' ')
    .replace(/\*\//g, ' ')
    .split('\n')
    .map((line) => line.replace(/^\s*\*\s?/, '').trim())
    .filter((line) => line !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractPermissionsFromDoc(doc, universe) {
  const perms = new Set()
  if (!doc || universe.size === 0) return perms
  for (const sentence of doc.split(/(?<=[.!?])\s+/)) {
    for (const clause of sentence.split(';')) {
      const trimmed = clause.trim()
      if (!/^(?:Requires?|Needs?)\b/i.test(trimmed)) continue
      for (const raw of trimmed.match(/`[^`]+`/g) ?? []) {
        const token = raw.slice(1, -1).trim()
        if (universe.has(token)) perms.add(token)
      }
    }
  }
  return perms
}

function braceDelta(line) {
  let delta = 0
  for (const ch of line) {
    if (ch === '{') delta += 1
    else if (ch === '}') delta -= 1
  }
  return delta
}

function readCommentLine(rawLine, state) {
  const trimmed = rawLine.trim()
  if (state.inBlock) {
    state.pending.push(trimmed)
    const close = rawLine.indexOf('*/')
    if (close < 0) return null
    state.inBlock = false
    const remainder = rawLine.slice(close + 2)
    return remainder.trim() === '' ? null : remainder
  }
  if (trimmed.startsWith('//')) return null
  if (!trimmed.startsWith('/*')) return rawLine
  state.pending = []
  const open = rawLine.indexOf('/*')
  const close = rawLine.indexOf('*/', open + 2)
  if (close < 0) {
    state.inBlock = true
    state.pending.push(trimmed)
    return null
  }
  state.pending.push(rawLine.slice(open, close + 2))
  const remainder = rawLine.slice(close + 2)
  return remainder.trim() === '' ? null : remainder
}

function recordMemberRequirements(rawLine, state, universe, requirements) {
  const current = state.currentInterface
  if (!current) return
  if (state.depth === state.interfaceDepth && rawLine.startsWith('    ') && !rawLine.startsWith('     ')) {
    const member = /^ {4}(?:readonly\s+)?([A-Za-z_$][\w$]*)\??\s*(?:<[^>]*>)?\s*[(:]/.exec(rawLine)
    if (member) {
      const perms = extractPermissionsFromDoc(docText(state.pending), universe)
      for (const perm of current.perms) perms.add(perm)
      requirements.set(`${current.name}.${member[1]}`, perms)
    }
  }
  if (rawLine.trim() !== '') state.pending = []
}

function recordTopLevelRequirement(codeTrim, state, universe, requirements) {
  const match = /^export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|type|class|enum|namespace)\s+([A-Za-z_$][\w$]*)/.exec(codeTrim)
  if (!match) {
    if (codeTrim !== '') state.pending = []
    return
  }
  requirements.set(match[1], extractPermissionsFromDoc(docText(state.pending), universe))
  state.pending = []
}

function advanceInterfaceLine(code, rawLine, state, universe, requirements) {
  recordMemberRequirements(rawLine, state, universe, requirements)
  state.depth += braceDelta(code)
  if (state.depth < state.interfaceDepth) {
    state.currentInterface = null
    state.pending = []
  }
}

function startTopInterface(code, codeTrim, state, universe) {
  const topInterface = /^export\s+(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/.exec(codeTrim)
  if (!topInterface || state.depth !== 0) return false
  const perms = extractPermissionsFromDoc(docText(state.pending), universe)
  state.pending = []
  const before = state.depth
  state.depth += braceDelta(code)
  if (state.depth > before) {
    state.currentInterface = { name: topInterface[1], perms }
    state.interfaceDepth = state.depth
  }
  return true
}

function advanceTopLevelLine(code, codeTrim, state, universe, requirements) {
  if (codeTrim === '') {
    state.depth += braceDelta(code)
    return
  }
  if (startTopInterface(code, codeTrim, state, universe)) return
  if (state.depth === 0) recordTopLevelRequirement(codeTrim, state, universe, requirements)
  state.depth += braceDelta(code)
}

function extractPermissionRequirements(rawText, universe) {
  const normalized = normalizeSdkVersionLiteral(rawText)
  const requirements = new Map()
  const state = { inBlock: false, pending: [], currentInterface: null, depth: 0, interfaceDepth: 0 }
  for (const rawLine of normalized.split(/\r?\n/)) {
    const code = readCommentLine(rawLine, state)
    if (code === null) continue
    if (state.currentInterface) {
      advanceInterfaceLine(code, rawLine, state, universe, requirements)
      continue
    }
    advanceTopLevelLine(code, code.trim(), state, universe, requirements)
  }
  return requirements
}

function sortedSetText(set) {
  const items = [...set].sort()
  return items.length === 0 ? 'none' : items.join(', ')
}

function comparePermissionRequirements(pkgName, filePath, baseReqs, candReqs, findings) {
  const names = [...new Set([...baseReqs.keys(), ...candReqs.keys()])].sort()
  for (const qname of names) {
    if (!baseReqs.has(qname) || !candReqs.has(qname)) continue
    const oldSet = baseReqs.get(qname)
    const newSet = candReqs.get(qname)
    for (const perm of [...newSet].sort()) {
      if (oldSet.has(perm)) continue
      findings.push(makeFinding(pkgName, 'permission-added', `${filePath}#${qname}`,
        `requires ${perm} (was: ${sortedSetText(oldSet)})`, 'major', true))
    }
    for (const perm of [...oldSet].sort()) {
      if (newSet.has(perm)) continue
      findings.push(makeFinding(pkgName, 'permission-removed', `${filePath}#${qname}`,
        `no longer requires ${perm} (was: ${sortedSetText(oldSet)})`, 'patch', false))
    }
  }
}

function collectFileDeclarations(entries) {
  const map = new Map()
  for (const [filePath, buffer] of entries) {
    if (!DECLARATION_RE.test(filePath) || !isReadableText(buffer)) continue
    map.set(filePath, extractDeclarations(buffer.toString('utf8')))
  }
  return map
}

function normalizeQuotedLiterals(text) {
  return text.replace(/"([^"\n]*)"/g, "'$1'")
}

function findConstArrayDeclaration(name, fileDecls, filePath) {
  const own = fileDecls.get(filePath)
  if (own && own.has(name)) return own.get(name)
  for (const declarations of fileDecls.values()) {
    if (declarations.has(name)) return declarations.get(name)
  }
  return null
}

function resolveConstArrayType(declText, filePath, fileDecls) {
  const normalized = declText.replace(/\s+/g, ' ').trim()
  const match = /^(export\s+(?:declare\s+)?type\s+[A-Za-z_$][\w$]*\s*=\s*)\(typeof\s+([A-Za-z_$][\w$]*)\)\[number\]([\s\S]*)$/.exec(normalized)
  if (!match) return normalized
  const constText = findConstArrayDeclaration(match[2], fileDecls, filePath)
  if (!constText) return normalized
  const arrayMatch = /readonly\s*\[([\s\S]*?)\]/.exec(constText)
  if (!arrayMatch) return normalized
  const values = extractQuotedStrings(arrayMatch[1])
  if (values.length === 0) return normalized
  const union = values.map((value) => `'${value}'`).join(' | ')
  return normalizeQuotedLiterals(`${match[1]}${union}${match[3]}`)
}

function namedReexportTarget(reexport, filePath, fileDecls) {
  for (const item of reexport[1].split(',')) {
    const targetName = item.trim().split(/\s+as\s+/)[0].trim()
    if (targetName === '') continue
    const targetBase = path.posix.normalize(path.posix.join(path.posix.dirname(filePath), reexport[2]))
    for (const candidate of declarationCandidatesForTarget(targetBase)) {
      const targetText = fileDecls.get(candidate)?.get(targetName)
      if (targetText) return { targetText, candidate, targetName }
    }
  }
  return null
}

function resolveNamedReexportAt(reexport, normalized, filePath, name, fileDecls, seen) {
  const key = `${filePath}:${normalized}`
  if (seen.has(key)) return { text: normalized, filePath, name }
  seen.add(key)
  const found = namedReexportTarget(reexport, filePath, fileDecls)
  if (!found) return { text: normalized, filePath, name }
  return resolveDeclarationAt(found.targetText, found.candidate, found.targetName, fileDecls, seen)
}

function bareReexportTarget(bareReexport, filePath, fileDecls) {
  const targetName = bareReexport[1]
  for (const [otherPath, declarations] of fileDecls) {
    if (otherPath === filePath) continue
    const targetText = declarations.get(targetName)
    if (!targetText) continue
    if (/^export\s+(?:type\s+)?\{/.test(targetText.trim())) continue
    return { targetText, otherPath, targetName }
  }
  return null
}

function resolveBareReexportAt(bareReexport, normalized, filePath, name, fileDecls, seen) {
  const key = `${filePath}:${normalized}`
  if (seen.has(key)) return { text: normalized, filePath, name }
  seen.add(key)
  const found = bareReexportTarget(bareReexport, filePath, fileDecls)
  if (!found) return { text: normalized, filePath, name }
  return resolveDeclarationAt(found.targetText, found.otherPath, found.targetName, fileDecls, seen)
}

function resolveDeclarationAt(declText, filePath, name, fileDecls, seen) {
  const normalized = declText.replace(/\s+/g, ' ').trim()
  const reexport = /^export\s+(?:type\s+)?\{\s*([^}]+)\s*\}\s*from\s*['"]([^'"]+)['"]\s*;?$/.exec(normalized)
  if (reexport) return resolveNamedReexportAt(reexport, normalized, filePath, name, fileDecls, seen)
  const bareReexport = /^export\s+(?:type\s+)?\{\s*([A-Za-z_$][\w$]*)(?:\s+as\s+[A-Za-z_$][\w$]*)?\s*\}\s*;?$/.exec(normalized)
  if (bareReexport) return resolveBareReexportAt(bareReexport, normalized, filePath, name, fileDecls, seen)
  return { text: resolveConstArrayType(normalized, filePath, fileDecls), filePath, name }
}

function resolveDeclarationText(declText, filePath, fileDecls, seen) {
  return resolveDeclarationAt(declText, filePath, '', fileDecls, seen).text
}

function resolvedDeclaration(rawText, filePath, name, fileDecls) {
  if (!fileDecls) return { text: normalizeQuotedLiterals(rawText), filePath, name }
  return resolveDeclarationAt(rawText, filePath, name, fileDecls, new Set())
}

function recordComparedDeclaration(pkgName, declPath, name, oldText, newText, findings, originPath) {
  if (compareMemberDeclarations(pkgName, declPath, name, oldText, newText, findings)) return
  if (compareFunctionDeclaration(pkgName, declPath, name, oldText, newText, findings)) return
  const tupleClass = classifyConstTupleChange(pkgName, originPath, name, oldText, newText)
  if (tupleClass === 'equal') return
  const unionClass = tupleClass ?? classifyUnionChange(oldText, newText)
  if (unionClass === 'union-widened') {
    findings.push(makeFinding(pkgName, 'union-widened', declPath,
      `string-literal union widened in ${name}`, 'minor', false))
  } else if (unionClass === 'union-narrowed') {
    findings.push(makeFinding(pkgName, 'union-narrowed', declPath,
      `string-literal union narrowed in ${name}`, 'major', true))
  } else {
    findings.push(makeFinding(pkgName, 'type-changed', declPath,
      `declaration changed: ${name}`, 'major', true))
  }
}

function uniqOriginFinding(kind, origin, seenOrigins) {
  const key = `${kind}:${origin.filePath}#${origin.name}`
  if (seenOrigins.has(key)) return false
  seenOrigins.add(key)
  return true
}

function compareRemovedDeclaration(pkgName, filePath, name, rawOld, baseFileDecls, findings, seenOrigins) {
  const origin = resolvedDeclaration(rawOld, filePath, name, baseFileDecls)
  if (!uniqOriginFinding('removed', origin, seenOrigins)) return
  findings.push(makeFinding(pkgName, 'export-removed', `${origin.filePath}#${origin.name}`,
    `exported declaration removed: ${origin.name}`, 'major', true))
}

function compareAddedDeclaration(pkgName, filePath, name, rawNew, candFileDecls, findings, seenOrigins) {
  const origin = resolvedDeclaration(rawNew, filePath, name, candFileDecls)
  if (!uniqOriginFinding('added', origin, seenOrigins)) return
  findings.push(makeFinding(pkgName, 'export-added', `${origin.filePath}#${origin.name}`,
    `exported declaration added: ${origin.name}`, 'minor', false))
}

function compareChangedDeclaration(pkgName, filePath, name, rawOld, rawNew, baseFileDecls, candFileDecls, findings, seenOrigins) {
  if (rawOld === rawNew) return
  const oldOrigin = resolvedDeclaration(rawOld, filePath, name, baseFileDecls)
  const newOrigin = resolvedDeclaration(rawNew, filePath, name, candFileDecls)
  if (oldOrigin.text === newOrigin.text) return
  const key = `changed:${oldOrigin.filePath}#${oldOrigin.name}->${newOrigin.filePath}#${newOrigin.name}`
  if (seenOrigins.has(key)) return
  seenOrigins.add(key)
  const originPath = oldOrigin.filePath === newOrigin.filePath ? newOrigin.filePath : filePath
  const originName = oldOrigin.name === newOrigin.name ? newOrigin.name : name
  recordComparedDeclaration(pkgName, `${newOrigin.filePath}#${newOrigin.name}`, originName,
    oldOrigin.text, newOrigin.text, findings, originPath)
}

function compareDeclarationFile(pkgName, filePath, baseText, candText, universe, findings, baseFileDecls = null, candFileDecls = null, seenOrigins = new Set()) {
  comparePermissionRequirements(pkgName, filePath,
    extractPermissionRequirements(baseText, universe),
    extractPermissionRequirements(candText, universe), findings)
  const baseDecls = extractDeclarations(baseText)
  const candDecls = extractDeclarations(candText)
  const names = [...new Set([...baseDecls.keys(), ...candDecls.keys()])].sort()
  for (const name of names) {
    const had = baseDecls.has(name)
    const has = candDecls.has(name)
    if (had && !has) {
      compareRemovedDeclaration(pkgName, filePath, name, baseDecls.get(name), baseFileDecls, findings, seenOrigins)
      continue
    }
    if (filePath === SDK_FACTS_DTS && SDK_FACTS_SPECIAL_DECLARATIONS.has(name)) continue
    if (!had && has) {
      compareAddedDeclaration(pkgName, filePath, name, candDecls.get(name), candFileDecls, findings, seenOrigins)
      continue
    }
    compareChangedDeclaration(pkgName, filePath, name, baseDecls.get(name), candDecls.get(name),
      baseFileDecls, candFileDecls, findings, seenOrigins)
  }
}

function optionKey(spec) {
  const long = /--[A-Za-z0-9][\w-]*/.exec(spec)
  if (long) return long[0]
  const short = /(?:^|[\s,])(-[A-Za-z0-9])/.exec(spec)
  return short ? short[1] : ''
}

function normalizeOptionSpec(spec) {
  return spec.replace(/\s+/g, ' ').trim()
}

function argumentKey(spec) {
  const match = /<[^>]+>|\[[^\]]+\]|\S+/.exec(spec.trim())
  return match ? match[0] : ''
}

function cliCalls(text) {
  const calls = []
  for (const match of text.matchAll(CLI_CALL_PATTERN)) {
    const close = matchingParenIndex(text, match.index + match[0].indexOf('('))
    const end = close < 0 ? match.index + match[0].length : close + 1
    if (match[1] === 'new Command') {
      calls.push({ label: 'command', key: match[3], spec: match[3], start: match.index, end })
      continue
    }
    const spec = normalizeOptionSpec(match[3].replace(/\\(['"])/g, '$1'))
    const label = match[1] === '.argument' ? 'argument' : 'option'
    const key = label === 'argument' ? argumentKey(spec) : optionKey(spec)
    if (key) calls.push({ label, key, spec, start: match.index, end })
  }
  return calls
}

function extractCliContract(text) {
  const commands = new Set()
  const options = new Map()
  const args = new Map()
  for (const call of cliCalls(text)) {
    if (call.label === 'command') commands.add(call.key)
    else if (call.label === 'option') options.set(call.key, call.spec)
    else args.set(call.key, call.spec)
  }
  return { commands, options, args }
}

function cliRemainder(text, reported) {
  let out = ''
  let at = 0
  for (const call of cliCalls(text)) {
    if (call.start < at || !reported.has(`${call.label}:${call.key}`)) continue
    out += text.slice(at, call.start)
    at = call.end
  }
  return (out + text.slice(at)).replace(/\s+/g, '')
}

function compareCliMap(pkgName, filePath, label, baseMap, candMap, findings, asSet) {
  if (asSet) {
    for (const name of [...baseMap].sort()) {
      if (candMap.has(name)) continue
      findings.push(makeFinding(pkgName, 'cli-contract-changed', `${filePath}#${label}:${name}`,
        `${label} removed: ${name}`, 'major', true))
    }
    for (const name of [...candMap].sort()) {
      if (baseMap.has(name)) continue
      findings.push(makeFinding(pkgName, 'cli-contract-changed', `${filePath}#${label}:${name}`,
        `${label} added: ${name}`, 'minor', false))
    }
    return
  }
  const keys = [...new Set([...baseMap.keys(), ...candMap.keys()])].sort()
  for (const key of keys) {
    const had = baseMap.has(key)
    const has = candMap.has(key)
    if (had && !has) {
      findings.push(makeFinding(pkgName, 'cli-contract-changed', `${filePath}#${label}:${key}`,
        `${label} removed: ${key} (${baseMap.get(key)})`, 'major', true))
    } else if (!had && has) {
      findings.push(makeFinding(pkgName, 'cli-contract-changed', `${filePath}#${label}:${key}`,
        `${label} added: ${key} (${candMap.get(key)})`, 'minor', false))
    } else if (baseMap.get(key) !== candMap.get(key)) {
      findings.push(makeFinding(pkgName, 'cli-contract-changed', `${filePath}#${label}:${key}`,
        `${label} changed: ${key} ${baseMap.get(key)} -> ${candMap.get(key)}`, 'major', true))
    }
  }
}

function compareCliContract(pkgName, filePath, baseText, candText, findings) {
  const startCount = findings.length
  const base = baseText === null ? { commands: new Set(), options: new Map(), args: new Map() } : extractCliContract(baseText)
  const cand = candText === null ? { commands: new Set(), options: new Map(), args: new Map() } : extractCliContract(candText)
  compareCliMap(pkgName, filePath, 'command', base.commands, cand.commands, findings, true)
  compareCliMap(pkgName, filePath, 'option', base.options, cand.options, findings, false)
  compareCliMap(pkgName, filePath, 'argument', base.args, cand.args, findings, false)
  return findings.length - startCount
}

function collectPaths(entries) {
  const paths = new Set()
  for (const filePath of entries.keys()) if (!isNoisePath(filePath)) paths.add(filePath)
  return paths
}

function diffPathSets(baseEntries, candEntries) {
  const basePaths = collectPaths(baseEntries)
  const candPaths = collectPaths(candEntries)
  const added = []
  const removed = []
  const changed = []
  for (const filePath of candPaths) {
    if (!basePaths.has(filePath)) added.push(filePath)
    else if (!baseEntries.get(filePath).equals(candEntries.get(filePath))) changed.push(filePath)
  }
  for (const filePath of basePaths) if (!candPaths.has(filePath)) removed.push(filePath)
  added.sort()
  removed.sort()
  changed.sort()
  return { added, removed, changed, all: [...new Set([...added, ...removed, ...changed])].sort() }
}

function parsePackageManifest(entries, pkgName) {
  const buffer = entries.get('package.json')
  if (!buffer) throw new Error(`package ${pkgName} tarball has no package.json`)
  try {
    return JSON.parse(buffer.toString('utf8'))
  } catch (error) {
    throw new Error(`package ${pkgName} has invalid package.json: ${error.message}`)
  }
}

function textOf(entries, filePath) {
  const buffer = entries.get(filePath)
  return buffer ? buffer.toString('utf8') : null
}

function isReadableText(buffer) {
  return buffer && buffer.indexOf(0) < 0
}

function cjsMirrorPath(filePath) {
  if (!filePath.startsWith('dist/cjs/')) return null
  return `dist/${filePath.slice('dist/cjs/'.length)}`
}

function shouldSkipCjsMirror(filePath, baseEntries, candEntries) {
  const mirror = cjsMirrorPath(filePath)
  return mirror !== null && baseEntries.has(mirror) && candEntries.has(mirror)
}

function manifestEntryTargets(manifest) {
  const targets = []
  for (const field of ['types', 'typings']) {
    if (typeof manifest[field] === 'string') targets.push(manifest[field])
  }
  const walk = (value) => {
    if (typeof value === 'string') targets.push(value)
    else if (Array.isArray(value)) for (const item of value) walk(item)
    else if (value && typeof value === 'object') {
      for (const child of Object.values(value)) walk(child)
    }
  }
  if (manifest.exports !== undefined) walk(manifest.exports)
  for (const field of ['main', 'module']) {
    if (typeof manifest[field] === 'string') targets.push(manifest[field])
  }
  if (typeof manifest.bin === 'string') targets.push(manifest.bin)
  else if (manifest.bin && typeof manifest.bin === 'object') {
    for (const child of Object.values(manifest.bin)) if (typeof child === 'string') targets.push(child)
  }
  return targets
}

function declarationCandidatesForTarget(target) {
  const normalized = target.replace(/^\.\//, '')
  if (DECLARATION_RE.test(normalized)) return [normalized]
  const candidates = []
  if (/\.(?:m?)js$/.test(normalized)) {
    candidates.push(normalized.replace(/\.mjs$/, '.d.mts').replace(/\.js$/, '.d.ts'))
  }
  if (/\.cjs$/.test(normalized)) candidates.push(normalized.replace(/\.cjs$/, '.d.cts'))
  candidates.push(`${normalized}.d.ts`, `${normalized}/index.d.ts`)
  return [...new Set(candidates)]
}

function collectExportedSources(text, specs) {
  const pattern = /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\*\s+as\s+[A-Za-z_$][\w$]*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g
  let match = pattern.exec(text)
  while (match) {
    specs.push(match[1])
    match = pattern.exec(text)
  }
}

function collectImportSources(text) {
  const imports = new Map()
  const namedImport = /(?:^|\n)\s*import\s+(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g
  let match = namedImport.exec(text)
  while (match) {
    for (const item of match[1].split(',')) {
      const parts = item.trim().split(/\s+as\s+/)
      const local = (parts[1] ?? parts[0]).trim()
      if (local !== '') imports.set(local, match[2])
    }
    match = namedImport.exec(text)
  }
  const defaultImport = /(?:^|\n)\s*import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*(?:,\s*\{[^}]*\}\s*)?from\s*['"]([^'"]+)['"]/g
  match = defaultImport.exec(text)
  while (match) {
    if (!imports.has(match[1])) imports.set(match[1], match[2])
    match = defaultImport.exec(text)
  }
  return imports
}

function collectBareExportSources(text, imports, specs) {
  const bareExport = /(?:^|\n)\s*export\s+(?:type\s+)?\{([^}]*)\}(?!\s*from\b)/g
  let match = bareExport.exec(text)
  while (match) {
    for (const item of match[1].split(',')) {
      const local = item.trim().split(/\s+as\s+/)[0].trim()
      const source = imports.get(local)
      if (source) specs.push(source)
    }
    match = bareExport.exec(text)
  }
}

function reexportSpecifiers(text) {
  const specs = []
  collectExportedSources(text, specs)
  const imports = collectImportSources(text)
  collectBareExportSources(text, imports, specs)
  return specs
}

function publicDeclarationFiles(entries, manifest) {
  const publicFiles = new Set()
  const queue = []
  for (const target of manifestEntryTargets(manifest)) {
    for (const candidate of declarationCandidatesForTarget(target)) {
      if (entries.has(candidate)) {
        queue.push(candidate)
        break
      }
    }
  }
  while (queue.length > 0) {
    const filePath = queue.shift()
    if (publicFiles.has(filePath)) continue
    publicFiles.add(filePath)
    const content = textOf(entries, filePath)
    if (content === null) continue
    for (const specifier of reexportSpecifiers(stripTsComments(content))) {
      if (!specifier.startsWith('.')) continue
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(filePath), specifier))
      for (const candidate of declarationCandidatesForTarget(target)) {
        if (entries.has(candidate)) {
          queue.push(candidate)
          break
        }
      }
    }
  }
  return publicFiles
}

function starExportLines(text) {
  const lines = new Set()
  const pattern = /(?:^|\n)\s*(export\s+(?:type\s+)?\*(?:\s+as\s+[A-Za-z_$][\w$]*)?\s+from\s+['"][^'"]+['"])/g
  let match = pattern.exec(text)
  while (match) {
    lines.add(match[1].replace(/\s+/g, ' ').trim())
    match = pattern.exec(text)
  }
  return lines
}

function compareStarExportLines(pkgName, filePath, baseText, candText, findings) {
  const baseLines = starExportLines(stripTsComments(baseText))
  const candLines = starExportLines(stripTsComments(candText))
  for (const line of [...candLines].sort()) {
    if (baseLines.has(line)) continue
    findings.push(makeFinding(pkgName, 'export-added', `${filePath}#export-line:${line}`,
      `export line added: ${line}`, 'minor', false))
  }
  for (const line of [...baseLines].sort()) {
    if (candLines.has(line)) continue
    findings.push(makeFinding(pkgName, 'export-removed', `${filePath}#export-line:${line}`,
      `export line removed: ${line}`, 'major', true))
  }
}

function downgradePrivateFindings(findings) {
  const downgraded = []
  const seen = new Set()
  for (const finding of findings) {
    const replacement = makeFinding(finding.package, finding.kind, finding.path,
      PRIVATE_HELPER_DETAIL, 'patch', false)
    if (seen.has(replacement.id)) continue
    seen.add(replacement.id)
    downgraded.push(replacement)
  }
  findings.splice(0, findings.length, ...downgraded)
}

function compareChangedDeclarationFile(pkgName, filePath, baseText, candText, universe, basePublic, candPublic, baseFileDecls, candFileDecls, seenOrigins, pluginWritten) {
  const fileFindings = []
  compareStarExportLines(pkgName, filePath, baseText, candText, fileFindings)
  const previousContext = activeDeclarationContext
  activeDeclarationContext = { baseFileDecls, candFileDecls, filePath, pluginWritten }
  try {
    compareDeclarationFile(pkgName, filePath, baseText, candText, universe, fileFindings, baseFileDecls, candFileDecls, seenOrigins)
  } finally {
    activeDeclarationContext = previousContext
  }
  if (!basePublic.has(filePath) && !candPublic.has(filePath)) downgradePrivateFindings(fileFindings)
  return fileFindings
}

function recordRemovedDeclarationFile(pkgName, filePath, baseText, isPublic, findings, baseFileDecls, seenOrigins) {
  const declarations = extractDeclarations(baseText)
  for (const name of [...declarations.keys()].sort()) {
    const origin = resolvedDeclaration(declarations.get(name), filePath, name, baseFileDecls)
    if (!uniqOriginFinding('removed', origin, seenOrigins)) continue
    findings.push(makeFinding(pkgName, 'export-removed', `${origin.filePath}#${origin.name}`,
      isPublic ? `exported declaration removed: ${origin.name}` : PRIVATE_HELPER_DETAIL,
      isPublic ? 'major' : 'patch', isPublic))
  }
}

function recordAddedDeclarationFile(pkgName, filePath, candText, findings, candFileDecls, seenOrigins) {
  const declarations = extractDeclarations(candText)
  for (const name of [...declarations.keys()].sort()) {
    compareAddedDeclaration(pkgName, filePath, name, declarations.get(name), candFileDecls, findings, seenOrigins)
  }
}

function compareDeclarationsForDiff(pkgName, diff, baseEntries, candEntries, baseManifest, candManifest, universe, findings) {
  const handled = new Set()
  const basePublic = publicDeclarationFiles(baseEntries, baseManifest)
  const candPublic = publicDeclarationFiles(candEntries, candManifest)
  const baseFileDecls = collectFileDeclarations(baseEntries)
  const candFileDecls = collectFileDeclarations(candEntries)
  const pluginWritten = pluginWrittenTypes(candFileDecls)
  const seenOrigins = new Set()
  for (const filePath of diff.all) {
    if (!DECLARATION_RE.test(filePath)) continue
    const baseText = textOf(baseEntries, filePath)
    const candText = textOf(candEntries, filePath)
    if (baseText !== null && candText !== null) {
      if (diff.changed.includes(filePath)) {
        findings.push(...compareChangedDeclarationFile(pkgName, filePath, baseText, candText, universe,
          basePublic, candPublic, baseFileDecls, candFileDecls, seenOrigins, pluginWritten))
      }
    } else if (baseText !== null) {
      recordRemovedDeclarationFile(pkgName, filePath, baseText, basePublic.has(filePath), findings,
        baseFileDecls, seenOrigins)
    } else if (candText !== null) {
      recordAddedDeclarationFile(pkgName, filePath, candText, findings, candFileDecls, seenOrigins)
    }
    handled.add(filePath)
  }
  return handled
}

function compareManifestRulesForDiff(pkgName, diff, baseEntries, candEntries, findings) {
  const handled = new Set()
  for (const filePath of diff.all) {
    if (!MANIFEST_RULE_RE.test(filePath)) continue
    const baseText = textOf(baseEntries, filePath)
    const candText = textOf(candEntries, filePath)
    if (baseText === candText) continue
    const event = baseText === null ? 'added' : candText === null ? 'removed' : 'changed'
    const severity = event === 'added' ? 'minor' : 'major'
    findings.push(makeFinding(pkgName, 'manifest-rule-changed', filePath,
      `manifest validation rules ${event}`, severity, event !== 'added'))
    handled.add(filePath)
  }
  return handled
}

function compareCliForDiff(pkgName, diff, baseEntries, candEntries, findings) {
  const handled = new Set()
  for (const filePath of diff.all) {
    if (!CLI_CONTRACT_RE.test(filePath)) continue
    const baseText = textOf(baseEntries, filePath)
    const candText = textOf(candEntries, filePath)
    if (baseText === candText) continue
    const count = compareCliContract(pkgName, filePath, baseText, candText, findings)
    if (count === 0) continue
    const reported = new Set(findings.slice(-count).map((finding) => finding.path.slice(filePath.length + 1)))
    if (baseText === null || candText === null || cliRemainder(baseText, reported) === cliRemainder(candText, reported)) {
      handled.add(filePath)
    }
  }
  return handled
}

function isKnownAssetPath(filePath) {
  const base = filePath.slice(filePath.lastIndexOf('/') + 1).toLowerCase()
  const dot = base.lastIndexOf('.')
  return dot >= 0 && KNOWN_ASSET_EXTENSIONS.has(base.slice(dot))
}

function runtimeFileFinding(pkgName, filePath, added, event, baseEntries, candEntries) {
  const buffer = added ? candEntries.get(filePath) : baseEntries.get(filePath)
  if (!isReadableText(buffer)) {
    return makeFinding(pkgName, 'unknown-change', filePath, UNKNOWN_DETAIL, 'hold', false)
  }
  if (added) {
    return makeFinding(pkgName, 'runtime-contract-changed', filePath, 'shipped runtime file added', 'minor', false)
  }
  return makeFinding(pkgName, 'runtime-contract-changed', filePath, `shipped runtime file ${event}`, 'major', true)
}

function assetFileFinding(pkgName, filePath, added, event) {
  if (added) {
    return makeFinding(pkgName, 'runtime-contract-changed', filePath, 'shipped asset file added', 'minor', false)
  }
  return makeFinding(pkgName, 'runtime-contract-changed', filePath, `shipped asset file ${event}`, 'major', true)
}

function compareRemainingForDiff(pkgName, diff, baseEntries, candEntries, handled, findings) {
  for (const filePath of diff.all) {
    if (handled.has(filePath)) continue
    const added = diff.added.includes(filePath)
    const removed = diff.removed.includes(filePath)
    const event = added ? 'added' : removed ? 'removed' : 'changed'
    if (shouldSkipCjsMirror(filePath, baseEntries, candEntries)) continue
    if (RUNTIME_JS_RE.test(filePath)) {
      findings.push(runtimeFileFinding(pkgName, filePath, added, event, baseEntries, candEntries))
      continue
    }
    if (isKnownAssetPath(filePath)) {
      findings.push(assetFileFinding(pkgName, filePath, added, event))
      continue
    }
    findings.push(makeFinding(pkgName, 'unknown-change', filePath, UNKNOWN_DETAIL, 'hold', false))
  }
}

function comparePackage(base, cand, context) {
  const baseEntries = tarEntries(base.tarball)
  const candEntries = tarEntries(cand.tarball)
  const baseManifest = parsePackageManifest(baseEntries, base.name)
  const candManifest = parsePackageManifest(candEntries, cand.name)
  const findings = []
  compareEntryPoints(base.name, baseManifest, candManifest, findings)
  compareDependencies(base.name, baseManifest, candManifest, context, findings)
  compareManifestEnvironment(base.name, baseManifest, candManifest, findings)
  compareInstallScripts(base.name, baseManifest, candManifest, findings)
  const baseFacts = packageFacts(baseEntries)
  const candFacts = packageFacts(candEntries)
  compareSdkFacts(base.name, baseFacts, candFacts, findings)
  const universe = new Set([...baseFacts.permissions, ...candFacts.permissions])
  const diff = diffPathSets(baseEntries, candEntries)
  const handled = new Set(['package.json', SDK_FACTS_PATH, SDK_FACTS_DTS, SDK_FACTS_CJS])
  for (const filePath of compareDeclarationsForDiff(base.name, diff, baseEntries, candEntries, baseManifest, candManifest, universe, findings)) handled.add(filePath)
  compareFactsConstants(base.name, baseEntries, candEntries, findings)
  for (const filePath of compareManifestRulesForDiff(base.name, diff, baseEntries, candEntries, findings)) handled.add(filePath)
  for (const filePath of compareCliForDiff(base.name, diff, baseEntries, candEntries, findings)) handled.add(filePath)
  compareRemainingForDiff(base.name, diff, baseEntries, candEntries, handled, findings)
  return findings
}

function validatePackedSet(set, label) {
  if (!Array.isArray(set)) throw new Error(`${label} packed set must be an array`)
  const seen = new Set()
  for (const entry of set) {
    if (!entry || typeof entry.name !== 'string' || typeof entry.version !== 'string') {
      throw new Error(`${label} packed set entry needs name, version and tarball`)
    }
    if (!Buffer.isBuffer(entry.tarball) && !(entry.tarball instanceof Uint8Array)) {
      throw new Error(`${label} packed set entry ${entry.name} has no tarball bytes`)
    }
    if (seen.has(entry.name)) throw new Error(`${label} packed set has duplicate package ${entry.name}`)
    seen.add(entry.name)
  }
}

function sortByName(entries) {
  return [...entries].sort((a, b) => compareStrings(a.name, b.name))
}

function integrityList(sortedSet, digests) {
  return sortedSet.map((entry) => ({ name: entry.name, version: entry.version, integrity: digests.get(entry.name) }))
}

function packageDiffFindings(sortedBase, sortedCand, context) {
  const findings = []
  const candByName = new Map(sortedCand.map((entry) => [entry.name, entry]))
  const baseNames = new Set(sortedBase.map((entry) => entry.name))
  for (const base of sortedBase) {
    const cand = candByName.get(base.name)
    if (!cand) {
      findings.push(makeFinding(base.name, 'unknown-change', 'package', UNKNOWN_DETAIL, 'hold', false))
      continue
    }
    findings.push(...comparePackage(base, cand, context))
  }
  for (const cand of sortedCand) {
    if (baseNames.has(cand.name)) continue
    findings.push(makeFinding(cand.name, 'unknown-change', 'package', UNKNOWN_DETAIL, 'hold', false))
  }
  return findings
}

function gateKindFromValue(value, permissions) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    if (value.permission === 'none') return 'none'
    if (value.firstParty) return 'firstParty'
    if (value.ownerPlugin) return 'ownerPlugin'
    return 'permission'
  }
  return permissions.length > 0 ? 'permission' : 'none'
}

function gateItemsFromInput(input) {
  let value = input
  if (typeof value === 'string') {
    const trimmed = value.trim()
    const text = trimmed.startsWith('{') || trimmed.startsWith('[') ? trimmed : readFileSync(trimmed, 'utf8')
    value = JSON.parse(text)
  }
  if (Array.isArray(value)) return value
  if (value instanceof Map) {
    return [...value.entries()].map(([method, entry]) => {
      if (entry && typeof entry === 'object') return { method, ...entry }
      return { method, permissions: entry }
    })
  }
  if (value && typeof value === 'object' && value.methods !== undefined) {
    return Array.isArray(value.methods)
      ? value.methods
      : Object.entries(value.methods).map(([method, entry]) => {
        if (entry && typeof entry === 'object') return { method, ...entry }
        return { method, permissions: entry }
      })
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).map(([method, entry]) => {
      if (entry && typeof entry === 'object') return { method, ...entry }
      return { method, permissions: entry }
    })
  }
  throw new Error('gate data must be a file path, JSON, array, or object map')
}

function normalizeGateItem(item) {
  if (!item || typeof item !== 'object') return null
  const method = typeof item.method === 'string' ? item.method : item.name
  if (typeof method !== 'string' || method === '') return null
  const permissionsPresent = Array.isArray(item.permissions) ||
    typeof item.permissions === 'string' || typeof item.permission === 'string'
  const gatePresent = (typeof item.gate === 'string' && item.gate !== '') ||
    (item.gate !== null && typeof item.gate === 'object')
  let permissions = []
  if (Array.isArray(item.permissions)) permissions = item.permissions.filter((perm) => typeof perm === 'string')
  else if (typeof item.permissions === 'string') permissions = [item.permissions]
  else if (typeof item.permission === 'string') permissions = [item.permission]
  const filtered = permissions.filter((perm) => perm !== '' && perm !== 'none')
  return {
    method,
    gate: {
      permissions: new Set(filtered),
      gate: gateKindFromValue(item.gate, filtered),
      known: (permissionsPresent || gatePresent) && item.gate !== 'unknown'
    }
  }
}

function normalizeGateCollection(input) {
  if (input === undefined || input === null) return null
  const normalized = new Map()
  for (const item of gateItemsFromInput(input)) {
    const entry = normalizeGateItem(item)
    if (entry) normalized.set(entry.method, entry.gate)
  }
  return normalized
}

function gateRank(gate) {
  if (gate === 'none') return 0
  if (gate === 'firstParty' || gate === 'ownerPlugin') return 2
  return 1
}

function pushPermissionChanges(pkgName, method, filePath, oldGate, newGate, findings) {
  for (const permission of [...newGate.permissions].sort()) {
    if (oldGate.permissions.has(permission)) continue
    findings.push(makeFinding(pkgName, 'permission-added', filePath,
      `method ${method} now requires ${permission}`, 'major', true))
  }
  for (const permission of [...oldGate.permissions].sort()) {
    if (newGate.permissions.has(permission)) continue
    findings.push(makeFinding(pkgName, 'permission-removed', filePath,
      `method ${method} no longer requires ${permission}`, 'patch', false))
  }
}

function pushGateKindChange(pkgName, method, filePath, oldGate, newGate, findings) {
  const samePermissions = oldGate.permissions.size === newGate.permissions.size &&
    [...oldGate.permissions].every((permission) => newGate.permissions.has(permission))
  const oldRank = gateRank(oldGate.gate)
  const newRank = gateRank(newGate.gate)
  if (!samePermissions && Math.max(oldRank, newRank) < gateRank('firstParty')) return
  if (newRank > oldRank) {
    findings.push(makeFinding(pkgName, 'permission-added', filePath,
      `method ${method} now requires ${newGate.gate} gate`, 'major', true))
  } else if (newRank < oldRank) {
    findings.push(makeFinding(pkgName, 'permission-removed', filePath,
      `method ${method} no longer requires ${oldGate.gate} gate`, 'patch', false))
  }
}

function compareExistingHostGate(pkgName, method, oldGate, newGate, findings) {
  const filePath = `host-gates#${method}`
  if (!oldGate.known) {
    if (newGate.permissions.size > 0 || newGate.gate !== 'none') {
      findings.push(makeFinding(pkgName, 'permission-added', filePath,
        'baseline gate unknown', 'hold', true))
    }
    return
  }
  pushPermissionChanges(pkgName, method, filePath, oldGate, newGate, findings)
  pushGateKindChange(pkgName, method, filePath, oldGate, newGate, findings)
}

function compareNewHostGate(pkgName, method, newGate, findings) {
  const filePath = `host-gates#${method}`
  if (newGate.permissions.size > 0) {
    for (const permission of [...newGate.permissions].sort()) {
      findings.push(makeFinding(pkgName, 'permission-added', filePath,
        `new method ${method} requires ${permission}`, 'minor', false))
    }
    return
  }
  if (newGate.gate !== 'none') {
    findings.push(makeFinding(pkgName, 'permission-added', filePath,
      `new method ${method} requires ${newGate.gate} gate`, 'minor', false))
  }
}

function packedSetVersion(sortedSet) {
  const versions = new Set(sortedSet.map((entry) => entry.version))
  return versions.size === 1 ? [...versions][0] : null
}

function gateEvidenceSummary(parsed) {
  if (parsed.ok) return { status: 'ok', version: parsed.version, digest: parsed.digest }
  return { status: parsed.kind }
}

function pushGateFailure(pkgName, role, parsed, findings) {
  findings.push(makeFinding(pkgName, `host-gates-${parsed.kind}`, `host-gates#${role}`, parsed.reason, 'hold', false))
}

function compareHostGates(pkgName, baseInput, candInput, baselineVersion, candidateVersion, findings) {
  const base = parseHostGatesInput(baseInput, { role: 'baseline', expectedVersion: baselineVersion })
  const cand = parseHostGatesInput(candInput, { role: 'candidate', expectedVersion: candidateVersion })
  if (!base.ok) pushGateFailure(pkgName, 'baseline', base, findings)
  if (!cand.ok) pushGateFailure(pkgName, 'candidate', cand, findings)
  const evidence = { baseline: gateEvidenceSummary(base), candidate: gateEvidenceSummary(cand) }
  if (!base.ok || !cand.ok) return evidence
  const baseGates = normalizeGateCollection(base.document)
  const candGates = normalizeGateCollection(cand.document)
  const methods = [...baseGates.keys()].filter((method) => candGates.has(method)).sort()
  for (const method of methods) {
    compareExistingHostGate(pkgName, method, baseGates.get(method), candGates.get(method), findings)
  }
  for (const method of [...baseGates.keys()].filter((name) => !candGates.has(name)).sort()) {
    findings.push(makeFinding(pkgName, 'export-removed', `host-gates#${method}`,
      `host method removed: ${method}`, 'major', true))
  }
  const newMethods = [...candGates.keys()].filter((method) => !baseGates.has(method)).sort()
  for (const method of newMethods) {
    compareNewHostGate(pkgName, method, candGates.get(method), findings)
  }
  return evidence
}

function readEvidenceValue(input) {
  if (input === undefined || input === null) return { status: 'absent' }
  if (typeof input !== 'string') return { status: 'present', value: input }
  const trimmed = input.trim()
  if (trimmed === '') return { status: 'absent' }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return { status: 'present', value: JSON.parse(trimmed) }
    } catch (error) {
      return { status: 'error', detail: `consumer evidence JSON is malformed: ${error.message}` }
    }
  }
  let text
  try {
    text = readFileSync(trimmed, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { status: 'absent' }
    return { status: 'error', detail: `consumer evidence could not be read: ${error.message}` }
  }
  try {
    return { status: 'present', value: JSON.parse(text) }
  } catch (error) {
    return { status: 'error', detail: `consumer evidence file has malformed JSON: ${error.message}` }
  }
}

export function consumerEvidenceCandidate(evidence) {
  const parsed = parseConsumerEvidenceDocument(evidence, CLASSIFIER_VERSION)
  return parsed.ok ? parsed.candidate : null
}

function sameConsumerCandidate(evidenceCandidate, reportCandidate) {
  if (evidenceCandidate.length !== reportCandidate.length) return false
  for (let index = 0; index < evidenceCandidate.length; index += 1) {
    const left = evidenceCandidate[index]
    const right = reportCandidate[index]
    if (left.name !== right.name || left.version !== right.version || left.integrity !== right.integrity) {
      return false
    }
  }
  return true
}

function applyConsumerEvidence(findings, candidateIntegrity, parsed) {
  if (!sameConsumerCandidate(parsed.candidate, candidateIntegrity)) return
  const recordsById = new Map()
  for (const record of parsed.records) {
    if (!recordsById.has(record.findingId)) recordsById.set(record.findingId, record)
  }
  for (const finding of findings) {
    if (finding.severity !== 'major') continue
    if (!finding.needsEvidence || NEVER_LOWERABLE_FINDING_KINDS.has(finding.kind)) continue
    const record = recordsById.get(finding.id)
    if (!record) continue
    finding.severity = 'minor'
    finding.needsEvidence = false
    finding.evidence = { spec: record.spec, case: record.case }
  }
}

function applyEvidenceInput(findings, candidateIntegrity, sdkPackage, evidence) {
  const evidenceRead = readEvidenceValue(evidence)
  if (evidenceRead.status === 'absent') return
  if (evidenceRead.status === 'error') {
    findings.push(makeFinding(sdkPackage, 'evidence-invalid', 'consumer-evidence', evidenceRead.detail, 'hold', false))
    return
  }
  const parsed = parseConsumerEvidenceDocument(evidenceRead.value, CLASSIFIER_VERSION)
  if (!parsed.ok) {
    findings.push(makeFinding(sdkPackage, 'evidence-invalid', 'consumer-evidence', parsed.reason, 'hold', false))
    return
  }
  applyConsumerEvidence(findings, candidateIntegrity, parsed)
}

export function compareReleaseSurface({ baseline, candidate, baselineGates, candidateGates, evidence }) {
  validatePackedSet(baseline, 'baseline')
  validatePackedSet(candidate, 'candidate')
  const sortedBase = sortByName(baseline)
  const sortedCand = sortByName(candidate)
  const baseDigests = new Map(sortedBase.map((entry) => [entry.name, canonicalPackageDigest(entry.tarball)]))
  const candDigests = new Map(sortedCand.map((entry) => [entry.name, canonicalPackageDigest(entry.tarball)]))
  const shared = new Set(sortedCand.map((entry) => entry.name).filter((name) => baseDigests.has(name)))
  const context = {
    internalNames: shared,
    candidateVersions: new Map(sortedCand.map((entry) => [entry.name, entry.version]))
  }
  const findings = packageDiffFindings(sortedBase, sortedCand, context)
  const sdkPackage = sortedCand.find((entry) => entry.name.endsWith('plugin-sdk'))?.name ?? 'host'
  const hostGates = compareHostGates(
    sdkPackage, baselineGates, candidateGates, packedSetVersion(sortedBase), packedSetVersion(sortedCand), findings
  )
  const candidateIntegrity = integrityList(sortedCand, candDigests)
  applyEvidenceInput(findings, candidateIntegrity, sdkPackage, evidence)
  sortFindings(findings)
  const severity = maxSeverityFrom(findings, 'none')
  const body = {
    schema: REPORT_SCHEMA,
    classifierVersion: CLASSIFIER_VERSION,
    baseline: integrityList(sortedBase, baseDigests),
    candidate: candidateIntegrity,
    hostGates,
    findings,
    severity
  }
  return { ...body, reportDigest: sha256Hex(canonicalJson(body)) }
}

export function requiredBump(report) {
  const findings = Array.isArray(report?.findings) ? report.findings : []
  const fromFindings = maxSeverityFrom(findings, 'none')
  if (fromFindings !== 'none') return fromFindings
  const severity = report?.severity
  return typeof severity === 'string' && SEVERITY_RANK.has(severity) ? severity : 'none'
}

export function nextVersion(baselineVersion, report) {
  const bump = requiredBump(report)
  if (bump === 'hold') return null
  const parsed = firstSemver(baselineVersion)
  if (!parsed) return null
  if (bump === 'none') return baselineVersion
  if (bump === 'patch') return `${parsed[0]}.${parsed[1]}.${parsed[2] + 1}`
  if (bump === 'minor') return `${parsed[0]}.${parsed[1] + 1}.0`
  if (bump === 'major') return `${parsed[0] + 1}.0.0`
  return null
}

export async function loadPackedSet(dir) {
  const names = readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.tgz')).sort()
  const packages = []
  const seen = new Set()
  for (const filename of names) {
    const tarball = readFileSync(path.join(dir, filename))
    const manifestBuffer = tarEntries(tarball).get('package.json')
    if (!manifestBuffer) throw new Error(`tarball ${filename} has no package.json`)
    const manifest = JSON.parse(manifestBuffer.toString('utf8'))
    if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
      throw new Error(`tarball ${filename} package.json needs name and version`)
    }
    if (seen.has(manifest.name)) throw new Error(`duplicate package ${manifest.name} in ${dir}`)
    seen.add(manifest.name)
    packages.push({ name: manifest.name, version: manifest.version, tarball })
  }
  return sortByName(packages)
}

const CLI_VALUE_FLAGS = Object.freeze({
  '--baseline': 'baseline',
  '--candidate': 'candidate',
  '--baseline-gates': 'baselineGates',
  '--candidate-gates': 'candidateGates',
  '--evidence': 'evidence',
  '--decision': 'decision',
  '--migration': 'migration'
})
const CLI_USAGE = 'usage: compare-release-surface.mjs --baseline <dir> --candidate <dir> [--baseline-gates <file>] [--candidate-gates <file>] [--evidence <file>] [--decision <file>] [--migration <file>] [--json]'

function parseCliArgs(argv) {
  const options = { baseline: '', candidate: '', baselineGates: '', candidateGates: '', evidence: '', decision: '', migration: '', json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') {
      options.json = true
      continue
    }
    if (arg === '--help' || arg === '-h') return { help: true, ...options }
    const optionKey = CLI_VALUE_FLAGS[arg]
    if (!optionKey) throw new Error(`unknown argument ${arg}`)
    options[optionKey] = argv[index + 1] ?? ''
    if ((arg === '--decision' || arg === '--migration') && options[optionKey].trim() === '') {
      throw new Error(`${arg} needs a file path`)
    }
    index += 1
  }
  if (!options.baseline || !options.candidate) {
    throw new Error(CLI_USAGE)
  }
  return { help: false, ...options }
}

function exitCodeForSeverity(severity) {
  if (severity === 'major') return 3
  if (severity === 'hold') return 4
  return 0
}

function reportTargetVersion(report) {
  const versions = [...new Set((Array.isArray(report.candidate) ? report.candidate : [])
    .map((entry) => entry?.version)
    .filter((version) => typeof version === 'string'))]
  return versions.length === 1 ? versions[0] : null
}

function loadDecisionFile(decisionPath, report, targetVersion) {
  let decision
  try {
    decision = JSON.parse(readFileSync(path.resolve(decisionPath), 'utf8'))
  } catch (error) {
    throw new Error(`release decision is unreadable: ${error.message}`)
  }
  const knownDigests = decisionToolDigests({ compareModule: THIS_FILE, decisionModule: DECISION_MODULE })
  if (!decision || typeof decision !== 'object' || Array.isArray(decision) || !knownDigests.includes(decision.toolDigest)) {
    throw new Error('release decision is invalid: toolDigest does not match the current release tooling')
  }
  const checked = verifyDecision(decision, { report, targetVersion, toolDigest: decision.toolDigest })
  if (!checked.ok) throw new Error(`release decision is invalid: ${checked.reasons.join('; ')}`)
  return decision
}

function loadMigrationFile(migrationPath, targetVersion) {
  if (!migrationPath || typeof targetVersion !== 'string') return { migration: null, reasons: [] }
  const file = path.resolve(migrationPath)
  if (!existsSync(file)) return { migration: null, reasons: [`migration record is missing for ${targetVersion}: missing ${file}`] }
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    return { migration: null, reasons: [`migration record is unreadable for ${targetVersion}: ${error.message}`] }
  }
  const parsed = parseMigrationRecord(text, { targetVersion })
  if (parsed.ok) return { migration: parsed.record, reasons: [] }
  return { migration: null, reasons: parsed.reasons }
}

function evaluateMajorDecision({ report, options }) {
  const targetVersion = reportTargetVersion(report)
  const decision = loadDecisionFile(options.decision, report, targetVersion ?? undefined)
  const migrationPath = options.migration || (targetVersion ? path.join(SDK_ROOT, MIGRATIONS_DIR, `${targetVersion}.json`) : '')
  const migrationRead = loadMigrationFile(migrationPath, targetVersion)
  const acceptance = verifyMajorAcceptance({
    report,
    targetVersion: targetVersion ?? '',
    decision,
    migration: migrationRead.migration,
    bump: requiredBump(report)
  })
  if (acceptance.ok) return 0
  if (exitCodeForSeverity(report.severity) !== 0) {
    const reasons = [...new Set([...migrationRead.reasons, ...acceptance.reasons])]
    console.error(`[compare-release-surface] intended major not accepted: ${reasons.join('; ')}`)
  }
  return exitCodeForSeverity(report.severity)
}

function renderTextReport(report) {
  const lines = [`severity: ${report.severity}`, `classifier: ${report.classifierVersion}`, `reportDigest: ${report.reportDigest}`]
  for (const finding of report.findings) {
    lines.push(`${finding.severity} ${finding.kind} ${finding.package} ${finding.path} ${finding.detail}`)
  }
  return lines.join('\n')
}

async function runCli() {
  try {
    const options = parseCliArgs(process.argv.slice(2))
    if (options.help) {
      console.log(CLI_USAGE)
      return
    }
    const baseline = await loadPackedSet(options.baseline)
    const candidate = await loadPackedSet(options.candidate)
    const report = compareReleaseSurface({
      baseline,
      candidate,
      baselineGates: options.baselineGates || undefined,
      candidateGates: options.candidateGates || undefined,
      evidence: options.evidence ? options.evidence : undefined
    })
    const exitCode = options.decision ? evaluateMajorDecision({ report, options }) : exitCodeForSeverity(report.severity)
    console.log(options.json ? JSON.stringify(report, null, 2) : renderTextReport(report))
    process.exitCode = exitCode
  } catch (error) {
    console.error(`[compare-release-surface] ${error.message}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(THIS_FILE)) await runCli()
