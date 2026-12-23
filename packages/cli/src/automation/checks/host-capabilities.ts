import type { Finding } from '../lib/findings.js'
import { collectAllSteps } from '../lib/recipe-steps.js'
import { CROSS_APP_MATRIX, type SdkCrossAppSurface } from '../data/cross-app-matrix.js'

/**
 * Holds `requiresApps` to the routes the step prompts tell the agent to call: an
 * under-declared app is an error and an over-declared one is a warning.
 */

/** Route paths mentioned in a block of text. Mirrors Omniscio's `extractRoutePaths`. */
export function extractRoutePaths(text: string): string[] {
  const found = new Set<string>()
  for (const m of text.matchAll(/\/[a-z][a-z0-9-]*(?:\/[A-Za-z0-9_:.*-]+)*/g)) {
    const raw = m[0].replace(/[.,;:)\]}'"`]+$/, '')
    if (raw.length > 1) found.add(raw)
  }
  return [...found].sort()
}

/**
 * Route prefixes that are INFRASTRUCTURE, not an app dependency.
 *
 * `/capabilities/probe` is the preflight mechanism itself — every well-behaved
 * cross-app listing calls it in step 1. Counting it as a dependency would force every
 * such listing to declare the surface that happens to own the route, which is noise
 * that teaches authors and installers to ignore the requirements list. `/ping` and
 * `/status` are the same kind of thing: liveness, not capability.
 *
 * Mirrors Omniscio's INFRASTRUCTURE_ROUTE_PREFIXES — keep the two in step.
 */
export const INFRASTRUCTURE_ROUTE_PREFIXES: readonly string[] = [
  '/capabilities',
  '/ping',
  '/status'
]

function isInfrastructureRoute(path: string): boolean {
  return INFRASTRUCTURE_ROUTE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
}

/**
 * Every surface whose longest matching prefix for `path` ties at the same length.
 * A tie at the longest prefix is reported as a tie, never collapsed to whichever
 * surface the matrix lists first.
 */
function surfacesMatching(path: string, matrix: SdkCrossAppSurface[]): string[] {
  let bestLength = -1
  const winners = new Set<string>()
  for (const surface of matrix) {
    for (const prefix of surface.pathPrefixes) {
      const isMatch = path === prefix || path.startsWith(`${prefix}/`)
      if (!isMatch) continue
      if (prefix.length < bestLength) continue
      if (prefix.length > bestLength) {
        bestLength = prefix.length
        winners.clear()
      }
      winners.add(surface.surface)
    }
  }
  return [...winners]
}

/**
 * The candidate surfaces behind every route the automation names, one entry per distinct
 * candidate set (several steps calling `/sessions/x` and `/sessions/y` are one problem).
 */
function referencedRouteCandidates(
  recipe: Record<string, unknown>,
  matrix: SdkCrossAppSurface[]
): { candidates: string[] }[] {
  const byCandidates = new Map<string, { candidates: string[] }>()
  for (const path of extractRoutePaths(automationText(recipe))) {
    if (isInfrastructureRoute(path)) continue
    const candidates = surfacesMatching(path, matrix)
    if (candidates.length === 0) continue
    const key = [...candidates].sort().join(',')
    if (!byCandidates.has(key)) byCandidates.set(key, { candidates })
  }
  return [...byCandidates.values()]
}

/** Everything the automation's agent will read — description plus every step prompt. */
function automationText(recipe: Record<string, unknown>): string {
  const parts: string[] = []
  if (typeof recipe.description === 'string') parts.push(recipe.description)
  for (const { step } of collectAllSteps(recipe)) {
    if (typeof step.prompt === 'string') parts.push(step.prompt)
  }
  return parts.join('\n')
}

export function checkHostCapabilities(
  recipe: Record<string, unknown>,
  matrix: SdkCrossAppSurface[] = CROSS_APP_MATRIX
): Finding[] {
  const findings: Finding[] = []

  const rawDeclared = Array.isArray(recipe.requiresApps) ? recipe.requiresApps : []
  const declared = rawDeclared.filter((a): a is string => typeof a === 'string')
  const declaredSet = new Set(declared)
  const known = new Set(matrix.map((s) => s.surface))

  // A name that is not a surface would silently never match anything, so the author
  // would believe they had declared a requirement that the marketplace ignores.
  for (const app of declared) {
    if (!known.has(app)) {
      findings.push({
        severity: 'warning',
        code: 'unknown-required-app',
        message: `"requiresApps" names "${app}", which this version of the tool does not recognize as an Omniscio app.`,
        fix:
          'Use the surface slug exactly — for example "jira", "supermail", "kms". ' +
          'A name that is not a surface is silently ignored, so the requirement would ' +
          'never be shown or checked.'
      })
    }
  }

  const routes = referencedRouteCandidates(recipe, matrix)
  const used = [...new Set(routes.flatMap((r) => r.candidates))].sort()

  for (const { candidates } of routes) {
    // A declared app among the candidates settles the route: when two apps share a prefix we
    // cannot tell which one the step meant, so naming EITHER of them is an honest declaration.
    if (candidates.some((app) => declaredSet.has(app))) continue
    if (candidates.length === 1) {
      const app = candidates[0]
      findings.push({
        severity: 'error',
        code: 'undeclared-required-app',
        message: `A step calls ${app}, but "requiresApps" does not list it.`,
        fix:
          `Add "${app}" to "requiresApps". Without it, the marketplace cannot warn people ` +
          `before they install, and anyone whose ${app} is not connected will hit a failure ` +
          'partway through the run instead of a clean message.'
      })
      continue
    }
    findings.push({
      severity: 'error',
      code: 'undeclared-required-app',
      message:
        `A step calls a route that belongs to one of ${candidates.join(', ')} ` +
        `(they share a path prefix), but "requiresApps" lists none of them.`,
      fix:
        `Add the app the step actually calls — one of ${candidates.join(', ')} — to ` +
        '"requiresApps". Without it, the marketplace cannot warn people before they install, ' +
        'and anyone whose app is not connected will hit a failure partway through the run ' +
        'instead of a clean message.'
    })
  }

  const usedSet = new Set(used)
  for (const app of declared) {
    if (!known.has(app)) continue // already reported as unknown
    if (usedSet.has(app)) continue
    findings.push({
      severity: 'warning',
      code: 'unused-required-app',
      message: `"requiresApps" lists ${app}, but no step appears to call it.`,
      fix:
        `Remove "${app}" unless a step really needs it. Requiring something the ` +
        'automation never uses teaches people to ignore the requirements list.'
    })
  }

  // An automation that names apps it cannot preflight will still work, but it cannot
  // fail cleanly — worth telling the author while they can still restructure it.
  for (const app of declared) {
    const surface = matrix.find((s) => s.surface === app)
    if (!surface || surface.status !== null) continue
    findings.push({
      severity: 'info',
      code: 'unpreflightable-required-app',
      message: `${app} cannot be checked before the run on the installer's machine.`,
      fix:
        `Omniscio has no readiness check for ${app} yet, so GET /capabilities/probe cannot ` +
        'confirm it up front. Your automation will still run — but make its first step ' +
        `handle ${app} being unavailable, rather than assuming it is there.`
    })
  }

  return findings
}
