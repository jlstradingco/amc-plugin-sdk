import { describe, it, expect } from 'vitest'
import { checkHostCapabilities, extractRoutePaths } from '../checks/host-capabilities.js'
import type { SdkCrossAppSurface } from '../data/cross-app-matrix.js'

// A stand-in matrix, so these assertions stay stable as the shipped snapshot gains surfaces.
const MATRIX: SdkCrossAppSurface[] = [
  { surface: 'jira', pathPrefixes: ['/jira'], status: 'GET /jira/status', identity: 'issue.key' },
  {
    surface: 'supermail',
    pathPrefixes: ['/supermail'],
    status: 'GET /supermail/status',
    identity: 'thread.id'
  },
  { surface: 'kms', pathPrefixes: ['/kms'], status: null, identity: null }
]

const recipe = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'Demo',
  scope: 'global',
  executionMode: 'multi-session',
  steps: [{ name: 'Step', prompt: 'Do a thing.' }],
  ...over
})

const codes = (findings: { code: string }[]): string[] => findings.map((f) => f.code)

describe('extractRoutePaths', () => {
  it('finds a route inside a curl command', () => {
    const paths = extractRoutePaths(
      "curl -s -H 'Authorization: Bearer x' http://127.0.0.1:19519/jira/issues"
    )
    expect(paths).toContain('/jira/issues')
  })

  it('finds a route wrapped in backticks and trailing punctuation', () => {
    expect(extractRoutePaths('Call `/supermail/inbox`.')).toContain('/supermail/inbox')
  })

  it('strips a trailing sentence period from a bare path', () => {
    expect(extractRoutePaths('Then hit /jira/projects.')).toContain('/jira/projects')
  })

  it('finds parameterised routes as written in prose', () => {
    expect(extractRoutePaths('POST /supermail/threads/:id/archive')).toContain(
      '/supermail/threads/:id/archive'
    )
  })
})

// A tie at the longest shared prefix is reported as a tie, not collapsed to the first listed.
const SHARED = [
  { surface: 'agent-email', pathPrefixes: ['/agent'], status: null, identity: null },
  { surface: 'agent-sessions', pathPrefixes: ['/agent'], status: null, identity: null },
  { surface: 'jira', pathPrefixes: ['/jira'], status: 'GET /jira/status', identity: null }
]

describe('checkHostCapabilities — shared route prefixes', () => {
  it('passes when the listing declares ONE of the apps sharing the prefix', () => {
    const findings = checkHostCapabilities(
      recipe({
        requiresApps: ['agent-sessions'],
        steps: [{ name: 'S', prompt: 'GET /agent/status and summarise.' }]
      }),
      SHARED
    )
    expect(codes(findings)).not.toContain('undeclared-required-app')
    expect(codes(findings)).not.toContain('unused-required-app')
  })

  it('names every candidate when the listing declares none of them', () => {
    const findings = checkHostCapabilities(
      recipe({ steps: [{ name: 'S', prompt: 'GET /agent/status.' }] }),
      SHARED
    )
    const undeclared = findings.filter((f) => f.code === 'undeclared-required-app')
    expect(undeclared).toHaveLength(1)
    expect(undeclared[0].message).toContain('agent-email')
    expect(undeclared[0].message).toContain('agent-sessions')
    expect(undeclared[0].fix).toContain('agent-sessions')
  })

  it('lets a longer prefix beat both halves of a shorter tie in either list order', () => {
    const longer = {
      surface: 'agent-inbox',
      pathPrefixes: ['/agent/inbox'],
      status: 'GET /agent/inbox/status',
      identity: null
    }
    for (const matrix of [[...SHARED, longer], [longer, ...SHARED]]) {
      const declared = checkHostCapabilities(
        recipe({
          requiresApps: ['agent-inbox'],
          steps: [{ name: 'S', prompt: 'GET /agent/inbox/threads.' }]
        }),
        matrix
      )
      expect(declared).toEqual([])
      const undeclared = checkHostCapabilities(
        recipe({ steps: [{ name: 'S', prompt: 'GET /agent/inbox/threads.' }] }),
        matrix
      )
      expect(undeclared).toHaveLength(1)
      expect(undeclared[0].message).toContain('agent-inbox')
      expect(undeclared[0].message).not.toContain('agent-email')
    }
  })
})

describe('checkHostCapabilities', () => {
  it('passes a listing that declares exactly what it uses', () => {
    const findings = checkHostCapabilities(
      recipe({
        requiresApps: ['jira'],
        steps: [{ name: 'Read', prompt: 'Call GET /jira/issues and summarise.' }]
      }),
      MATRIX
    )
    expect(codes(findings)).toEqual([])
  })

  it('errors when a step calls an app the listing never declared', () => {
    const findings = checkHostCapabilities(
      recipe({ steps: [{ name: 'Read', prompt: 'Call GET /jira/issues.' }] }),
      MATRIX
    )
    expect(codes(findings)).toContain('undeclared-required-app')
    expect(findings.find((f) => f.code === 'undeclared-required-app')?.severity).toBe('error')
  })

  it('reports each distinct app referenced by two routes in one prompt', () => {
    const findings = checkHostCapabilities(
      recipe({
        steps: [
          { name: 'S', prompt: 'GET /jira/issues then POST /supermail/threads/x/archive' }
        ]
      }),
      MATRIX
    )
    expect(codes(findings)).toEqual(['undeclared-required-app', 'undeclared-required-app'])
    expect(findings[0].message).toContain('jira')
    expect(findings[1].message).toContain('supermail')
  })

  it('reports nothing for prose that mentions no route', () => {
    const findings = checkHostCapabilities(
      recipe({ steps: [{ name: 'S', prompt: 'Summarize the week and/or the month.' }] }),
      MATRIX
    )
    expect(findings).toEqual([])
  })

  it('does not mistake a filesystem path for a route', () => {
    const findings = checkHostCapabilities(
      recipe({ steps: [{ name: 'S', prompt: 'Read /etc/hosts and report.' }] }),
      MATRIX
    )
    expect(findings).toEqual([])
  })

  it('names the offending app in the message so the fix is obvious', () => {
    const findings = checkHostCapabilities(
      recipe({ steps: [{ name: 'S', prompt: 'GET /supermail/inbox' }] }),
      MATRIX
    )
    expect(findings[0].message).toContain('supermail')
    expect(findings[0].fix).toContain('supermail')
  })

  it('warns — but does not block — on a declared app the listing never calls', () => {
    const findings = checkHostCapabilities(recipe({ requiresApps: ['jira'] }), MATRIX)
    const unused = findings.find((f) => f.code === 'unused-required-app')
    expect(unused?.severity).toBe('warning')
  })

  it('warns on an app name this tool does not know, so a newer app still publishes', () => {
    const findings = checkHostCapabilities(recipe({ requiresApps: ['jjira'] }), MATRIX)
    expect(codes(findings)).toContain('unknown-required-app')
    expect(findings.find((f) => f.code === 'unknown-required-app')?.severity).toBe('warning')
  })

  it('does not also report an unknown app as unused', () => {
    const findings = checkHostCapabilities(recipe({ requiresApps: ['jjira'] }), MATRIX)
    expect(codes(findings)).not.toContain('unused-required-app')
  })

  it('flags a declared app that cannot be preflighted, as info only', () => {
    const findings = checkHostCapabilities(
      recipe({
        requiresApps: ['kms'],
        steps: [{ name: 'S', prompt: 'GET /kms/notes' }]
      }),
      MATRIX
    )
    const unpreflightable = findings.find((f) => f.code === 'unpreflightable-required-app')
    expect(unpreflightable?.severity).toBe('info')
  })

  it('scans pipeline steps, not just the top-level steps array', () => {
    // Pipelines ride the publish envelope, so a dependency hidden in one travels too.
    const findings = checkHostCapabilities(
      recipe({
        steps: [{ name: 'Top', prompt: 'Nothing here.' }],
        pipelines: { review: [{ name: 'Deep', prompt: 'Call GET /jira/issues.' }] }
      }),
      MATRIX
    )
    expect(codes(findings)).toContain('undeclared-required-app')
  })

  it('scans the top-level description too', () => {
    const findings = checkHostCapabilities(
      recipe({ description: 'This automation reads GET /jira/issues.' }),
      MATRIX
    )
    expect(codes(findings)).toContain('undeclared-required-app')
  })

  it('passes a listing that touches no Omniscio app at all', () => {
    const findings = checkHostCapabilities(
      recipe({ steps: [{ name: 'Think', prompt: 'Summarise the attached text.' }] }),
      MATRIX
    )
    expect(codes(findings)).toEqual([])
  })

  it('tolerates a malformed requiresApps without throwing', () => {
    // Remote-untrusted input reaches this check via a hand-edited file.
    expect(() => checkHostCapabilities(recipe({ requiresApps: 'jira' }), MATRIX)).not.toThrow()
    expect(() =>
      checkHostCapabilities(recipe({ requiresApps: [1, null, 'jira'] }), MATRIX)
    ).not.toThrow()
  })

  it('every error-severity finding carries a fix', () => {
    const findings = checkHostCapabilities(
      recipe({ requiresApps: ['nope'], steps: [{ name: 'S', prompt: 'GET /jira/issues' }] }),
      MATRIX
    )
    for (const f of findings.filter((x) => x.severity === 'error')) {
      expect(f.fix, `${f.code} has no fix`).toBeTruthy()
    }
  })
})
