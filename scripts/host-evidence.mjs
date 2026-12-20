// @script what="Verifies host-first ordering from released host release provenance: release metadata, published feed and packaged SDK facts digests, and source identity." kind="helper" owner="plugin-sdk"
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sha256Hex } from './release-decision.mjs'
import hostSdkFactsSchema from './host-sdk-facts-schema.cjs'
export { sha256Hex }

const THIS_FILE = fileURLToPath(import.meta.url)
export const SDK_ROOT = path.dirname(path.dirname(THIS_FILE))
export const HOST_EVIDENCE_SCHEMA = 'omniscio.host-sdk-evidence/1'
const {
  HOST_SDK_FACTS_SCHEMA,
  PACKAGED_FACTS_PATH_PATTERN,
  HOST_SDK_FACTS_SEMVER_PATTERN,
  HOST_SEMVER_PARSE_PATTERN,
  HOST_SDK_FACTS_PATTERN: HOST_SDK_FACTS,
  SOURCE_SHA_PATTERN: SHARED_SOURCE_SHA_PATTERN,
  hostChannelForVersion
} = hostSdkFactsSchema
export const HOST_FIRST_REPORT_SCHEMA = 'omniscio.host-first-check/1'
export const HOST_EVIDENCE_DIR = 'host-release-evidence'
export const HOST_FACTS_ASSET = 'host-sdk-facts.json'
const HOST_RELEASES_REPO = 'jlstradingco/Agent-Orchestrator-releases'
const HOST_FEED_PREFIX = `https://github.com/${HOST_RELEASES_REPO}/releases/download/`
export const HOST_RELEASES_API = `https://api.github.com/repos/${HOST_RELEASES_REPO}/releases`
export const SEMVER_PATTERN = HOST_SEMVER_PARSE_PATTERN
const HOST_CHANNELS = Object.freeze(['stable', 'experimental'])
export const HOST_SHA512_MIN = 64
const SHA256_PATTERN = /^[0-9a-f]{64}$/
export const SOURCE_SHA_PATTERN = SHARED_SOURCE_SHA_PATTERN
export const ARTIFACT_NAME_PATTERN = /^[^/]+$/
export const SHA512_PATTERN = /^[A-Za-z0-9+/=]+$/

export class PublishRefusedError extends Error {
  constructor(message, reasons = [message]) {
    super(message)
    this.name = 'PublishRefusedError'
    this.reasons = reasons
  }
}

function parseVersion(version) {
  const match = SEMVER_PATTERN.exec(String(version).trim())
  if (!match) throw new Error(`not a semver version: ${version}`)
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] ?? '' }
}

function comparePrereleasePart(left, right) {
  const leftNumeric = /^\d+$/.test(left)
  const rightNumeric = /^\d+$/.test(right)
  if (leftNumeric && rightNumeric) return Number(left) - Number(right)
  if (leftNumeric) return -1
  if (rightNumeric) return 1
  if (left === right) return 0
  return left < right ? -1 : 1
}

function comparePrerelease(left, right) {
  if (left === right) return 0
  if (left === '') return 1
  if (right === '') return -1
  const leftParts = left.split('.')
  const rightParts = right.split('.')
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    if (leftParts[index] === undefined) return -1
    if (rightParts[index] === undefined) return 1
    const diff = comparePrereleasePart(leftParts[index], rightParts[index])
    if (diff !== 0) return diff
  }
  return 0
}

export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  const main = a.major - b.major || a.minor - b.minor || a.patch - b.patch
  return main !== 0 ? main : comparePrerelease(a.prerelease, b.prerelease)
}

export function hostEvidenceFileName(hostVersion) {
  return `v${hostVersion}.json`
}

export function hostAssetUrl(hostVersion, name) {
  return `${HOST_FEED_PREFIX}v${hostVersion}/${name}`
}

export function hostFeedName(hostVersion) {
  if (/-exp\./.test(hostVersion)) return 'exp.yml'
  if (/-rc\./.test(hostVersion)) return 'rc.yml'
  return 'latest.yml'
}

export function hostChannel(hostVersion) {
  return hostChannelForVersion(hostVersion)
}

function hostReleaseApiUrl(hostVersion) {
  return `${HOST_RELEASES_API}/tags/${encodeURIComponent(`v${hostVersion}`)}`
}

export function hostFieldText(feedText, key) {
  for (const line of String(feedText).split(/\r?\n/)) {
    if (!line.startsWith(`${key}:`)) continue
    const raw = line.slice(key.length + 1).trim()
    const quoted = raw.length >= 2 && ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"')))
    return quoted ? raw.slice(1, -1) : raw
  }
  return null
}

function validHostFeedUrl(url, hostVersion) {
  if (typeof url !== 'string' || !url.startsWith(HOST_FEED_PREFIX)) return false
  const rest = url.slice(HOST_FEED_PREFIX.length)
  const slash = rest.indexOf('/')
  if (slash < 0) return false
  const tag = rest.slice(0, slash)
  const file = rest.slice(slash + 1)
  return tag === `v${hostVersion}` && /^[A-Za-z0-9._-]+\.ya?ml$/.test(file)
}

function validHostAssetUrl(url, hostVersion, name) {
  return typeof url === 'string' && url === hostAssetUrl(hostVersion, name)
}

export function hostFactsShapeProblems(facts) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return ['host SDK facts must be a JSON object']
  const problems = []
  if (facts.schema !== HOST_SDK_FACTS_SCHEMA) problems.push(`facts schema must be ${HOST_SDK_FACTS_SCHEMA}`)
  if (typeof facts.hostVersion !== 'string' || !HOST_SDK_FACTS_SEMVER_PATTERN.test(facts.hostVersion)) problems.push('facts hostVersion must be a semver version')
  if (!HOST_CHANNELS.includes(facts.channel)) problems.push('facts channel must be stable or experimental')
  if (typeof facts.sourceSha !== 'string' || !SOURCE_SHA_PATTERN.test(facts.sourceSha)) problems.push('facts sourceSha must be a 40-character commit sha')
  const sdk = facts.sdk ?? {}
  if (typeof sdk.version !== 'string' || !HOST_SDK_FACTS_SEMVER_PATTERN.test(sdk.version)) problems.push('facts sdk.version must be a semver version')
  if (typeof sdk.factsPath !== 'string' || !PACKAGED_FACTS_PATH_PATTERN.test(sdk.factsPath)) problems.push('facts sdk.factsPath must point inside the packaged app.asar')
  if (typeof sdk.packagedFacts !== 'string') problems.push('facts sdk.packagedFacts is missing')
  else {
    const match = HOST_SDK_FACTS.exec(sdk.packagedFacts)
    if (!match) problems.push('facts sdk.packagedFacts must state AMC_PLUGIN_SDK_VERSION')
    else if (match[1] !== sdk.version) problems.push(`facts packagedFacts states ${match[1]}, not ${sdk.version}`)
  }
  return problems
}

function hostFeedProblems(shape, feedText) {
  const problems = []
  const feedVersion = hostFieldText(feedText, 'version')
  const feedArtifact = hostFieldText(feedText, 'path')
  const feedSha = hostFieldText(feedText, 'sha512')
  if (feedVersion !== shape.hostVersion) problems.push(`release feed version ${String(feedVersion)} does not match ${shape.hostVersion}`)
  if (feedArtifact !== shape.release.artifact) problems.push(`release feed path ${String(feedArtifact)} does not match ${shape.release.artifact}`)
  if (feedSha !== shape.release.sha512) problems.push('release feed sha512 does not match the evidence')
  const match = HOST_SDK_FACTS.exec(shape.sdk.packagedFacts ?? '')
  if (!match) problems.push('packagedFacts must state AMC_PLUGIN_SDK_VERSION')
  else if (match[1] !== shape.sdk.version) problems.push(`packagedFacts states ${match[1]}, not ${shape.sdk.version}`)
  return problems
}

function hostFactsContentProblems(shape, factsText) {
  let facts
  try {
    facts = JSON.parse(factsText)
  } catch (error) {
    return [`host SDK facts are not valid JSON: ${error.message}`]
  }
  const problems = hostFactsShapeProblems(facts)
  if (problems.length > 0) return problems
  if (facts.hostVersion !== shape.hostVersion) problems.push(`facts hostVersion ${facts.hostVersion} does not match ${shape.hostVersion}`)
  if (facts.channel !== shape.channel) problems.push(`facts channel ${facts.channel} does not match ${shape.channel}`)
  if (facts.sourceSha !== shape.release.sourceSha) problems.push('facts sourceSha does not match the evidence')
  if (facts.sdk.version !== shape.sdk.version) problems.push('facts sdk.version does not match the evidence')
  if (facts.sdk.factsPath !== shape.sdk.factsPath) problems.push('facts sdk.factsPath does not match the evidence')
  if (facts.sdk.packagedFacts !== shape.sdk.packagedFacts) problems.push('facts sdk.packagedFacts does not match the evidence')
  return problems
}

export function hostEvidenceShape(evidence) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return { problems: ['host evidence must be a JSON object'] }
  }
  const problems = []
  if (evidence.schema !== HOST_EVIDENCE_SCHEMA) problems.push(`schema must be ${HOST_EVIDENCE_SCHEMA}`)
  if (typeof evidence.hostVersion !== 'string' || !HOST_SDK_FACTS_SEMVER_PATTERN.test(evidence.hostVersion)) problems.push('hostVersion must be a semver version')
  if (!HOST_CHANNELS.includes(evidence.channel)) problems.push('channel must be stable or experimental')
  if (typeof evidence.hostVersion === 'string' && evidence.channel !== hostChannel(evidence.hostVersion)) {
    problems.push('channel must match hostVersion')
  }
  const release = evidence.release ?? {}
  if (!validHostFeedUrl(release.feedUrl, evidence.hostVersion)) problems.push('release.feedUrl must pin an official release asset for this hostVersion')
  if (typeof release.version !== 'string' || release.version !== evidence.hostVersion) problems.push('release.version must equal hostVersion')
  if (typeof release.artifact !== 'string' || !ARTIFACT_NAME_PATTERN.test(release.artifact)) problems.push('release.artifact must be an asset file name')
  if (typeof release.sha512 !== 'string' || release.sha512.length < HOST_SHA512_MIN || !SHA512_PATTERN.test(release.sha512)) problems.push('release.sha512 must be a base64 sha512')
  if (release.tag !== `v${evidence.hostVersion}`) problems.push('release.tag must be the host release tag')
  if (typeof release.sourceSha !== 'string' || !SOURCE_SHA_PATTERN.test(release.sourceSha)) problems.push('release.sourceSha must be a 40-character commit sha')
  if (typeof release.feedSha256 !== 'string' || !SHA256_PATTERN.test(release.feedSha256)) problems.push('release.feedSha256 must be a sha256 digest')
  if (release.factsAsset !== HOST_FACTS_ASSET) problems.push(`release.factsAsset must be ${HOST_FACTS_ASSET}`)
  if (typeof release.factsSha256 !== 'string' || !SHA256_PATTERN.test(release.factsSha256)) problems.push('release.factsSha256 must be a sha256 digest')
  const provenance = evidence.provenance ?? {}
  if (!Number.isInteger(provenance.releaseId) || provenance.releaseId <= 0) problems.push('provenance.releaseId must be the GitHub release id')
  if (typeof provenance.publishedAt !== 'string' || !Number.isFinite(Date.parse(provenance.publishedAt))) problems.push('provenance.publishedAt must be a release timestamp')
  const sdk = evidence.sdk ?? {}
  if (typeof sdk.version !== 'string' || !HOST_SDK_FACTS_SEMVER_PATTERN.test(sdk.version)) problems.push('sdk.version must be a semver version')
  if (typeof sdk.factsPath !== 'string' || !PACKAGED_FACTS_PATH_PATTERN.test(sdk.factsPath)) problems.push('sdk.factsPath must point inside the packaged app.asar')
  if (typeof sdk.packagedFacts !== 'string') problems.push('sdk.packagedFacts is missing')
  return { problems, release, sdk, provenance, hostVersion: evidence.hostVersion, channel: evidence.channel }
}

function metadataAssetFor(assets, matches) {
  return Array.isArray(assets) ? assets.find((asset) => asset && matches(asset)) ?? null : null
}

function hostReleaseMetadataProblems(shape, metadata) {
  const problems = []
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return { problems: ['host release metadata is not a JSON object'] }
  const tag = `v${shape.hostVersion}`
  if (metadata.id !== shape.provenance.releaseId) problems.push('release metadata id does not match the evidence')
  if (metadata.tag_name !== tag) problems.push(`release metadata tag_name is not ${tag}`)
  if (metadata.draft !== false) problems.push(`release ${tag} is a draft`)
  const expectedPrerelease = shape.channel === 'experimental'
  if (metadata.prerelease !== expectedPrerelease) {
    problems.push(`release ${tag} prerelease state does not match channel ${shape.channel}`)
  }
  if (metadata.published_at !== shape.provenance.publishedAt) problems.push('release metadata published_at does not match the evidence')
  const assets = metadata.assets
  const feed = metadataAssetFor(assets, (asset) => asset.browser_download_url === shape.release.feedUrl)
  if (!feed) problems.push('release metadata has no asset for release.feedUrl')
  else if (feed.digest !== `sha256:${shape.release.feedSha256}`) problems.push('release feed asset digest does not match the evidence')
  const facts = metadataAssetFor(assets, (asset) => asset.name === HOST_FACTS_ASSET)
  if (!facts) problems.push(`release metadata has no ${HOST_FACTS_ASSET} asset`)
  else {
    if (!validHostAssetUrl(facts.browser_download_url, shape.hostVersion, HOST_FACTS_ASSET)) {
      problems.push(`${HOST_FACTS_ASSET} asset URL is not the pinned release asset`)
    }
    if (facts.digest !== `sha256:${shape.release.factsSha256}`) problems.push('release facts asset digest does not match the evidence')
  }
  return { problems, feedAsset: feed, factsAsset: facts }
}

async function readHostText(url, fetchImpl, label) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch is unavailable for host release evidence')
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'omniscio-plugin-sdk-publish' }
  })
  if (!response || response.ok !== true) throw new Error(`${label} ${url} answered ${response?.status ?? 'no response'}`)
  return response.text()
}

function assetSizeProblems(asset, byteText, label) {
  if (!asset || !Number.isInteger(asset.size)) return []
  const actual = Buffer.byteLength(byteText, 'utf8')
  return asset.size === actual ? [] : [`release ${label} asset size ${asset.size} does not match ${actual} bytes`]
}

export function hostEvidenceFiles(dir, read = readFileSync) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ name, text: String(read(path.join(dir, name), 'utf8')) }))
}

async function readHostMetadata(shape, fetchImpl, prefix) {
  let metadataText
  try {
    metadataText = await readHostText(hostReleaseApiUrl(shape.hostVersion), fetchImpl, 'host release metadata')
  } catch (error) {
    return { problems: [`${prefix}${error.message}`] }
  }
  let metadata
  try {
    metadata = JSON.parse(metadataText)
  } catch (error) {
    return { problems: [`${prefix}host release metadata is not valid JSON: ${error.message}`] }
  }
  const releaseCheck = hostReleaseMetadataProblems(shape, metadata)
  if (releaseCheck.problems.length > 0) return { problems: releaseCheck.problems.map((problem) => `${prefix}${problem}`) }
  return { releaseCheck }
}

async function readHostAssets(shape, releaseCheck, fetchImpl, prefix) {
  try {
    const feedText = await readHostText(shape.release.feedUrl, fetchImpl, 'host release feed')
    const factsText = await readHostText(releaseCheck.factsAsset.browser_download_url, fetchImpl, `host release ${HOST_FACTS_ASSET}`)
    return { feedText, factsText }
  } catch (error) {
    return { problems: [`${prefix}${error.message}`] }
  }
}

function hostAssetProblems(shape, releaseCheck, feedText, factsText) {
  const problems = []
  if (sha256Hex(feedText) !== shape.release.feedSha256) problems.push('release feed bytes digest does not match the evidence')
  problems.push(...assetSizeProblems(releaseCheck.feedAsset, feedText, 'feed'))
  if (sha256Hex(factsText) !== shape.release.factsSha256) problems.push('release facts bytes digest does not match the evidence')
  problems.push(...assetSizeProblems(releaseCheck.factsAsset, factsText, 'facts'))
  problems.push(...hostFeedProblems(shape, feedText))
  problems.push(...hostFactsContentProblems(shape, factsText))
  return problems
}

async function evaluateHostEvidence(entry, fetchImpl) {
  let evidence
  try {
    evidence = JSON.parse(entry.text)
  } catch (error) {
    return { problems: [`${entry.name} is not valid JSON: ${error.message}`] }
  }
  const shape = hostEvidenceShape(evidence)
  if (shape.problems.length > 0) return { problems: shape.problems.map((problem) => `${entry.name}: ${problem}`) }
  const prefix = `${entry.name}: `
  const metadata = await readHostMetadata(shape, fetchImpl, prefix)
  if (metadata.problems) return metadata
  const assets = await readHostAssets(shape, metadata.releaseCheck, fetchImpl, prefix)
  if (assets.problems) return assets
  const problems = hostAssetProblems(shape, metadata.releaseCheck, assets.feedText, assets.factsText)
  if (problems.length > 0) return { problems: problems.map((problem) => `${prefix}${problem}`) }
  return {
    problems: [],
    name: entry.name,
    hostVersion: shape.hostVersion,
    channel: shape.channel,
    sdkVersion: shape.sdk.version,
    feedUrl: shape.release.feedUrl,
    provenanceKey: [shape.provenance.releaseId, shape.provenance.publishedAt, shape.release.sourceSha,
      shape.release.feedSha256, shape.release.factsSha256, shape.sdk.version, shape.sdk.factsPath,
      shape.sdk.packagedFacts].join('|')
  }
}

function majorOf(version) {
  return parseVersion(version).major
}

function stableHostProblems(stable) {
  const reasons = []
  const seen = new Map()
  for (const host of stable) {
    if (seen.has(host.hostVersion)) {
      const prior = seen.get(host.hostVersion)
      const kind = prior.provenanceKey === host.provenanceKey ? 'duplicate' : 'conflicting'
      reasons.push(`${kind} provenance for stable host ${host.hostVersion}`)
    } else {
      seen.set(host.hostVersion, host)
    }
  }
  const ordered = [...seen.values()].sort((left, right) => compareVersions(left.hostVersion, right.hostVersion))
  let newestSdk = null
  for (const host of ordered) {
    if (newestSdk !== null && compareVersions(host.sdkVersion, newestSdk.sdkVersion) < 0) {
      reasons.push(
        `rollback: stable host ${host.hostVersion} carries SDK ${host.sdkVersion} below older host ${newestSdk.hostVersion} (${newestSdk.sdkVersion})`
      )
    } else if (newestSdk === null || compareVersions(host.sdkVersion, newestSdk.sdkVersion) > 0) {
      newestSdk = host
    }
  }
  return reasons
}

function eligibleStableHosts(hosts, target) {
  const major = majorOf(target)
  return hosts
    .filter((host) => host.channel === 'stable')
    .filter((host) => majorOf(host.sdkVersion) === major)
    .filter((host) => compareVersions(host.sdkVersion, target) >= 0)
    .sort((left, right) => compareVersions(right.hostVersion, left.hostVersion))
}

async function validateHostFiles(files, fetchImpl, report) {
  const valid = []
  for (const file of files) {
    const result = await evaluateHostEvidence(file, fetchImpl)
    if (result.problems.length > 0) {
      report.reasons.push(...result.problems)
      continue
    }
    report.hosts.push({ hostVersion: result.hostVersion, sdkVersion: result.sdkVersion, feedUrl: result.feedUrl, file: result.name })
    valid.push(result)
  }
  return valid
}

export async function checkHostEligibility({
  sdkVersion, files = [], fetchImpl = globalThis.fetch, evidenceDir = null
} = {}) {
  const target = sdkVersion
  const report = { schema: HOST_FIRST_REPORT_SCHEMA, ok: false, sdkVersion: target, evidenceDir, hosts: [], matched: null, reasons: [] }
  try {
    compareVersions(target, target)
  } catch (error) {
    report.reasons.push(`target SDK version is invalid: ${error.message}`)
    return report
  }
  if (files.length === 0) {
    report.reasons.push(`no host release evidence in ${String(evidenceDir ?? '')}`)
    return report
  }
  const valid = await validateHostFiles(files, fetchImpl, report)
  const stableProblems = stableHostProblems(valid.filter((host) => host.channel === 'stable'))
  if (stableProblems.length > 0) {
    report.reasons.push(...stableProblems)
    return report
  }
  const match = eligibleStableHosts(valid, target)[0]
  if (!match) {
    report.reasons.push(`no released host artifact carries SDK >= ${target}`)
    return report
  }
  report.matched = { hostVersion: match.hostVersion, sdkVersion: match.sdkVersion, file: match.name }
  report.ok = true
  return report
}

export async function checkHostFirst({
  root = SDK_ROOT, sdkVersion = null, evidenceDir = null, fetchImpl = globalThis.fetch, read = readFileSync, files = null
} = {}) {
  let target = sdkVersion
  if (target === null) {
    const manifest = JSON.parse(String(read(path.join(root, 'packages', 'sdk', 'package.json'), 'utf8')))
    target = manifest.version
  }
  const dir = evidenceDir ?? path.join(root, HOST_EVIDENCE_DIR)
  const entries = files ?? hostEvidenceFiles(dir, read)
  return checkHostEligibility({ sdkVersion: target, files: entries, fetchImpl, evidenceDir: dir })
}

export async function assertHostFirst(options) {
  const result = await checkHostFirst(options)
  if (!result.ok) {
    throw new PublishRefusedError(`host-first ordering refused for ${result.sdkVersion}: ${result.reasons.join('; ')}`, result.reasons)
  }
  return result
}
