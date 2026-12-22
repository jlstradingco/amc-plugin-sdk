import { MARKETPLACE_LIMITS, PLUGIN_PERMISSIONS } from '@omniscio/plugin-sdk'
import type { ArchiveEntry } from './archive.js'
import { DEVELOPMENT_DOC, MAX_README_CHARS, describeReadmeProblems, findReadmeProblems } from './readme-guard.js'
import { compareVersions } from './semver.js'

export type PreflightStatus = 'pass' | 'warn' | 'fail'

export interface PreflightResult {
  name: string
  status: PreflightStatus
  message: string
  suggestion?: string
}

export type SizedEntry = Pick<ArchiveEntry, 'name' | 'uncompressedSize'>

const VALID_PERMISSIONS: ReadonlySet<string> = new Set<string>(PLUGIN_PERMISSIONS)

const MB = 1024 * 1024

const LEGACY_HARD_LIMIT_MB = 50
const LEGACY_WARN_LIMIT_MB = 25

const MAX_NAMED_FILES = 3

export const PACKAGE_SIZE_CHECK_NAME = 'Package size'

export function checkVersionAgainstRegistry(
  manifestVersion: string,
  publishedVersion: string | null
): PreflightResult {
  const name = 'Version'
  if (!publishedVersion) {
    return { name, status: 'pass', message: `First release — ${manifestVersion} is not yet on the marketplace` }
  }
  const cmp = compareVersions(manifestVersion, publishedVersion)
  if (cmp > 0) {
    return { name, status: 'pass', message: `${manifestVersion} is newer than the published ${publishedVersion}` }
  }
  if (cmp === 0) {
    return {
      name,
      status: 'fail',
      message: `${manifestVersion} is already published — marketplace versions are immutable`,
      suggestion: 'Bump the version in manifest.json before publishing.'
    }
  }
  return {
    name,
    status: 'fail',
    message: `${manifestVersion} is older than the published ${publishedVersion}`,
    suggestion: 'Bump the version in manifest.json above the latest published version.'
  }
}

export function checkVersionNotChecked(manifestVersion: string): PreflightResult {
  return {
    name: 'Version',
    status: 'warn',
    message: `Version not checked: could not reach the marketplace to see whether ${manifestVersion} is already published`,
    suggestion: 'Run preflight again when the marketplace is reachable, or check the published version yourself before publishing.'
  }
}

export function checkChangelog(changelog: string | null | undefined): PreflightResult {
  const name = 'Changelog'
  if (!changelog || changelog.trim().length === 0) {
    return {
      name,
      status: 'warn',
      message: 'No changelog provided for this version',
      suggestion: 'Pass --changelog "<what changed>" so reviewers and users know what is new.'
    }
  }
  return { name, status: 'pass', message: 'Changelog provided' }
}

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(2)} MB`
}

function limitLabel(bytes: number): string {
  return `${bytes / MB} MB`
}

function isProblem(problem: string | null): problem is string {
  return problem !== null
}

function entryCountProblem(entryCount: number): string | null {
  const limit = MARKETPLACE_LIMITS.maxPackageEntries
  return entryCount > limit ? `${entryCount} entries, over the ${limit} entry limit` : null
}

function unpackedTotalProblem(totalBytes: number): string | null {
  const limit = MARKETPLACE_LIMITS.maxPackageBytes
  return totalBytes > limit ? `${megabytes(totalBytes)} unpacked, over the ${limitLabel(limit)} total limit` : null
}

function oversizeFilesProblem(files: readonly SizedEntry[]): string | null {
  const limit = MARKETPLACE_LIMITS.maxFileBytes
  const oversize = files
    .filter(file => file.uncompressedSize > limit)
    .sort((a, b) => b.uncompressedSize - a.uncompressedSize)
  if (oversize.length === 0) return null
  const named = oversize
    .slice(0, MAX_NAMED_FILES)
    .map(file => `${file.name} (${megabytes(file.uncompressedSize)})`)
    .join(', ')
  const rest = oversize.length - MAX_NAMED_FILES
  const suffix = rest > 0 ? ` (+${rest} more)` : ''
  return `${oversize.length} file(s) over the ${limitLabel(limit)} per-file limit: ${named}${suffix}`
}

function checkLegacyPackageSize(bytes: number): PreflightResult {
  const name = PACKAGE_SIZE_CHECK_NAME
  const mb = bytes / MB
  const label = `${mb.toFixed(2)} MB`
  if (mb > LEGACY_HARD_LIMIT_MB) {
    return {
      name,
      status: 'fail',
      message: `Package is ${label}, over the ${LEGACY_HARD_LIMIT_MB} MB marketplace limit`,
      suggestion: `Reduce the package under ${LEGACY_HARD_LIMIT_MB} MB - exclude source maps, tests, and large assets.`
    }
  }
  if (mb > LEGACY_WARN_LIMIT_MB) {
    return {
      name,
      status: 'warn',
      message: `Package is ${label}, approaching the ${LEGACY_HARD_LIMIT_MB} MB limit`,
      suggestion: 'Consider trimming bundled assets to keep the download small.'
    }
  }
  return { name, status: 'pass', message: `Package is ${label}` }
}

export function checkPackageSize(entries: readonly SizedEntry[]): PreflightResult
export function checkPackageSize(bytes: number): PreflightResult
export function checkPackageSize(input: readonly SizedEntry[] | number): PreflightResult {
  if (typeof input === 'number') return checkLegacyPackageSize(input)
  const entries = input
  const name = PACKAGE_SIZE_CHECK_NAME
  const files = entries.filter(entry => !entry.name.endsWith('/'))
  const totalBytes = files.reduce((sum, file) => sum + file.uncompressedSize, 0)
  const problems = [
    entryCountProblem(entries.length),
    unpackedTotalProblem(totalBytes),
    oversizeFilesProblem(files)
  ].filter(isProblem)
  if (problems.length > 0) {
    return {
      name,
      status: 'fail',
      message: `Over the marketplace limits: ${problems.join('; ')}`,
      suggestion:
        'Reduce the package: exclude source maps, tests and large assets, and minify bundled code. The marketplace refuses an upload that is over any one of these limits.'
    }
  }
  return {
    name,
    status: 'pass',
    message: `${megabytes(totalBytes)} unpacked in ${files.length} file(s), inside the marketplace limits`
  }
}

export function checkDeclaredPermissions(permissions: string[] | undefined): PreflightResult {
  const name = 'Permissions'
  if (!permissions || permissions.length === 0) {
    return { name, status: 'pass', message: 'No special permissions declared' }
  }

  const unknown = permissions.filter(p => !VALID_PERMISSIONS.has(p))
  if (unknown.length > 0) {
    return {
      name,
      status: 'fail',
      message: `Unknown permission(s): ${unknown.join(', ')}`,
      suggestion: `Valid permissions are: ${[...VALID_PERMISSIONS].join(', ')}.`
    }
  }

  const seen = new Set<string>()
  const duplicates = permissions.filter(p => (seen.has(p) ? true : (seen.add(p), false)))
  if (duplicates.length > 0) {
    return {
      name,
      status: 'warn',
      message: `Duplicate permission(s): ${[...new Set(duplicates)].join(', ')}`,
      suggestion: 'Remove the duplicate entries from manifest.json permissions.'
    }
  }

  return { name, status: 'pass', message: `Declares: ${permissions.join(', ')}` }
}

export function checkListingCompleteness(input: {
  hasReadme: boolean
  screenshots: unknown
  links: unknown
}): PreflightResult {
  const name = 'Listing'
  const missing: string[] = []
  if (!input.hasReadme) missing.push('a README.md at the plugin root')
  if (!Array.isArray(input.screenshots) || input.screenshots.length === 0) {
    missing.push('screenshots (plugin.screenshots)')
  }

  const links = input.links
  const hasLinks =
    typeof links === 'object' && links !== null && Object.values(links).some((v) => typeof v === 'string')
  if (!hasLinks) missing.push('support links (plugin.links)')

  if (missing.length === 0) {
    return { name, status: 'pass', message: 'README, screenshots and support links are all present' }
  }
  return {
    name,
    status: 'warn',
    message: `Listing will be bare — missing: ${missing.join(', ')}`,
    suggestion: 'Add a README.md next to manifest.json, hosted http(s) image URLs under plugin.screenshots, and support/homepage URLs under plugin.links — the marketplace detail page renders all three.'
  }
}

export function checkReadmeIsStoreText(readme: string | null | undefined): PreflightResult {
  const name = 'README'
  if (readme == null) return { name, status: 'pass', message: 'No README.md to check' }
  const problems = findReadmeProblems(readme)
  if (problems.length === 0) {
    return { name, status: 'pass', message: 'README.md reads as plain store text' }
  }
  return {
    name,
    status: 'fail',
    message: `README.md is the text customers read on the store page, but it has ${problems.length} problem(s): ${describeReadmeProblems(problems)}`,
    suggestion: `Move developer content, badges and raw HTML to ${DEVELOPMENT_DOC} and keep README.md to plain markdown under ${MAX_README_CHARS} characters. A one-line "Developer notes: \`${DEVELOPMENT_DOC}\`." pointer is fine.`
  }
}

export function checkBannedImports(hits: string[], scannedDirCount: number): PreflightResult {
  const name = 'Banned imports'

  if (hits.length > 0) {
    const named = hits.slice(0, MAX_NAMED_FILES).join(', ')
    const rest = hits.length - MAX_NAMED_FILES
    const suffix = rest > 0 ? ` (+${rest} more)` : ''
    return {
      name,
      status: 'fail',
      message: `${hits.length} banned import(s): ${named}${suffix}`,
      suggestion:
        "Marketplace plugin backends run under Node's --permission, which blocks these modules. Run 'omniscio-plugin validate' for the full list, and use HTTPS instead of shelling out to a CLI."
    }
  }

  if (scannedDirCount === 0) {
    return {
      name,
      status: 'warn',
      message: 'Could not scan — no built output found',
      suggestion: "Run 'omniscio-plugin build' so the shipped files can be checked before upload."
    }
  }

  return { name, status: 'pass', message: 'No banned imports' }
}

export function summarizePreflight(results: PreflightResult[]): {
  counts: Record<PreflightStatus, number>
  hasFailure: boolean
} {
  const counts: Record<PreflightStatus, number> = { pass: 0, warn: 0, fail: 0 }
  for (const r of results) counts[r.status]++
  return { counts, hasFailure: counts.fail > 0 }
}
