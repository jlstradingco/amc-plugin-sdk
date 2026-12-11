// Pure, side-effect-free preflight checks for `omniscio-plugin publish`.
// The command module gathers the raw inputs (manifest, registry, package size)
// and passes them in; everything here is unit-testable without fs/network.

import { MARKETPLACE_LIMITS, PLUGIN_PERMISSIONS } from '@omniscio/plugin-sdk'
import { DEVELOPMENT_DOC, MAX_README_CHARS, describeReadmeProblems, findReadmeProblems } from './readme-guard.js'

export type PreflightStatus = 'pass' | 'warn' | 'fail'

export interface PreflightResult {
  name: string
  status: PreflightStatus
  message: string
  suggestion?: string
}

// Derived from the SDK's enum, never re-listed. A hand-copy here is what let
// `tts`, `sessions.readHistory`, `firebase` and `spend` stay unpublishable after
// the SDK enum itself had been fixed: `checkDeclaredPermissions` returns `fail`
// on an unknown string and `publish` exits 1 on any failure, so a stale copy
// blocks the exact plugins the enum was widened to allow. It had also silently
// omitted `system` and `chrome` since before those four were added.
const VALID_PERMISSIONS: ReadonlySet<string> = new Set<string>(PLUGIN_PERMISSIONS)

const MB = 1024 * 1024
const HARD_LIMIT_MB = MARKETPLACE_LIMITS.maxPackageBytes / MB
const WARN_LIMIT_MB = HARD_LIMIT_MB * 0.8

// A plugin with a dozen offending files should not push the rest of the preflight
// report off the reader's screen — name a few and count the rest.
const MAX_NAMED_BANNED_FILES = 3

// Returns -1, 0, or 1 comparing dotted numeric versions (ignores pre-release tags).
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => v.split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] ?? 0
    const db = pb[i] ?? 0
    if (da > db) return 1
    if (da < db) return -1
  }
  return 0
}

export function checkVersionAgainstRegistry(
  manifestVersion: string,
  publishedVersion: string | null
): PreflightResult {
  const name = 'Version'
  if (!publishedVersion) {
    return { name, status: 'pass', message: `First release — ${manifestVersion} is not yet on the marketplace` }
  }
  const cmp = compareSemver(manifestVersion, publishedVersion)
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

export function checkPackageSize(bytes: number): PreflightResult {
  const name = 'Package size'
  const mb = bytes / MB
  const label = `${mb.toFixed(2)} MB`
  if (mb > HARD_LIMIT_MB) {
    return {
      name,
      status: 'fail',
      message: `Package is ${label}, over the ${HARD_LIMIT_MB} MB marketplace limit`,
      suggestion: `Reduce the package under ${HARD_LIMIT_MB} MB — exclude source maps, tests, and large assets.`
    }
  }
  if (mb > WARN_LIMIT_MB) {
    return {
      name,
      status: 'warn',
      message: `Package is ${label}, approaching the ${HARD_LIMIT_MB} MB limit`,
      suggestion: 'Consider trimming bundled assets to keep the download small.'
    }
  }
  return { name, status: 'pass', message: `Package is ${label}` }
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

// Never 'fail': a bare listing still installs and still publishes, it just
// renders a thin marketplace detail page — README, screenshots and links are
// all optional host-side.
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

/**
 * Gate the upload on the same banned-import rule `validate` enforces.
 *
 * `validate` is something an author chooses to run; this is the check that stands in
 * the way of the marketplace. Skipping it here is how a plugin built on `child_process`
 * cleared every gate and shipped incapable of running — the backend runs under Node's
 * --permission, which denies spawning, so the import compiles, installs, and then fails
 * every call.
 *
 * `scannedDirCount` is not decoration: with nothing to scan, zero hits proves nothing.
 * Reporting `pass` there would be a false all-clear, so that case warns instead.
 * It does not block, because absence of evidence is not evidence of a violation.
 */
export function checkBannedImports(hits: string[], scannedDirCount: number): PreflightResult {
  const name = 'Banned imports'

  if (hits.length > 0) {
    const named = hits.slice(0, MAX_NAMED_BANNED_FILES).join(', ')
    const rest = hits.length - MAX_NAMED_BANNED_FILES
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
