import { describe, it, expect } from 'vitest'
import { PLUGIN_PERMISSIONS } from '@omniscio/plugin-sdk'
import {
  checkVersionAgainstRegistry,
  checkChangelog,
  checkPackageSize,
  checkDeclaredPermissions,
  checkListingCompleteness,
  checkBannedImports,
  summarizePreflight,
  type PreflightResult
} from '../lib/publish-preflight.js'

describe('checkVersionAgainstRegistry', () => {
  it('passes when the plugin has never been published', () => {
    const r = checkVersionAgainstRegistry('1.0.0', null)
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/first release/i)
  })

  it('passes when the manifest version is newer than the published version', () => {
    const r = checkVersionAgainstRegistry('1.1.0', '1.0.0')
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/1\.1\.0/)
  })

  it('fails when the manifest version equals the published version (immutable)', () => {
    const r = checkVersionAgainstRegistry('1.0.0', '1.0.0')
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/already published/i)
    expect(r.suggestion).toMatch(/bump/i)
  })

  it('fails when the manifest version is older than the published version', () => {
    const r = checkVersionAgainstRegistry('0.9.0', '1.0.0')
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/older/i)
  })
})

describe('checkChangelog', () => {
  it('passes when a non-empty changelog is provided', () => {
    expect(checkChangelog('Fixed a bug').status).toBe('pass')
  })

  it('warns when the changelog is empty', () => {
    expect(checkChangelog('').status).toBe('warn')
  })

  it('warns when the changelog is only whitespace', () => {
    expect(checkChangelog('   \n  ').status).toBe('warn')
  })

  it('warns when the changelog is null', () => {
    expect(checkChangelog(null).status).toBe('warn')
  })
})

describe('checkPackageSize', () => {
  it('passes for a small package', () => {
    expect(checkPackageSize(2 * 1024 * 1024).status).toBe('pass')
  })

  it('warns once a package passes 80% of the marketplace limit', () => {
    const r = checkPackageSize(21 * 1024 * 1024)
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/MB/)
  })

  it('fails at the marketplace hard limit the server enforces', () => {
    const r = checkPackageSize(26 * 1024 * 1024)
    expect(r.status).toBe('fail')
    expect(r.suggestion).toMatch(/25 ?MB|reduce/i)
  })
})

describe('checkDeclaredPermissions', () => {
  it('passes with no declared permissions', () => {
    expect(checkDeclaredPermissions([]).status).toBe('pass')
    expect(checkDeclaredPermissions(undefined).status).toBe('pass')
  })

  it('passes for a valid permission list', () => {
    const r = checkDeclaredPermissions(['storage', 'ai', 'network'])
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/storage/)
  })

  it('fails on an unknown permission', () => {
    const r = checkDeclaredPermissions(['storage', 'wat'])
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/wat/)
  })

  it('warns on duplicate permissions', () => {
    const r = checkDeclaredPermissions(['storage', 'storage'])
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/duplicate/i)
  })

  // Regression guard. The 1.2.0 SDK widened its permission enum to cover four
  // shipped host capabilities, but preflight kept a hand-copied list that never
  // learned them — so `omniscio-plugin publish` still exited 1 on "Unknown
  // permission(s)" for the exact plugins the enum was widened to allow. The list
  // had also been missing `system` and `chrome` for longer than that. Accepting
  // every SDK permission is the invariant; the source of the set is the fix.
  it('accepts every permission the SDK enum recognizes', () => {
    const rejected = PLUGIN_PERMISSIONS.filter(
      (p) => checkDeclaredPermissions([p]).status !== 'pass'
    )
    expect(rejected).toEqual([])
  })

  it.each(['tts', 'sessions.readHistory', 'firebase', 'spend'] as const)(
    'accepts the 1.2.0 permission %s',
    (permission) => {
      expect(checkDeclaredPermissions([permission]).status).toBe('pass')
    }
  )

  it.each(['system', 'chrome'] as const)(
    'accepts %s, which the hand-copied list had always omitted',
    (permission) => {
      expect(checkDeclaredPermissions([permission]).status).toBe('pass')
    }
  )

  it('still rejects a string the SDK does not recognize', () => {
    // The widening must not have turned the check into a no-op.
    const r = checkDeclaredPermissions(['storage', 'not-a-permission'])
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/not-a-permission/)
    expect(r.suggestion).toMatch(/storage/)
  })
})

describe('checkListingCompleteness', () => {
  const full = {
    hasReadme: true,
    screenshots: ['https://cdn.example.com/shot1.png'],
    links: { support: 'https://example.com/support' },
  }

  it('passes when README, screenshots and links are all present', () => {
    const r = checkListingCompleteness(full)
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/README, screenshots and support links/i)
  })

  it('warns and names README when it is missing', () => {
    const r = checkListingCompleteness({ ...full, hasReadme: false })
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/README/)
  })

  it('warns and names screenshots when the array is empty', () => {
    const r = checkListingCompleteness({ ...full, screenshots: [] })
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/screenshots/)
  })

  it('warns and names links when the object is empty', () => {
    const r = checkListingCompleteness({ ...full, links: {} })
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/links/)
  })

  it('warns and lists all three when everything is missing', () => {
    const r = checkListingCompleteness({ hasReadme: false, screenshots: [], links: {} })
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/README/)
    expect(r.message).toMatch(/screenshots/)
    expect(r.message).toMatch(/links/)
  })

  it('never returns fail, no matter what is missing', () => {
    const cases = [
      { hasReadme: false, screenshots: [], links: {} },
      { ...full, hasReadme: false },
      { ...full, screenshots: undefined },
      { ...full, links: null },
    ]
    for (const c of cases) {
      expect(checkListingCompleteness(c).status).not.toBe('fail')
    }
  })

  it('includes a suggestion on every warn', () => {
    const cases = [
      { ...full, hasReadme: false },
      { ...full, screenshots: [] },
      { ...full, links: {} },
      { hasReadme: false, screenshots: [], links: {} },
    ]
    for (const c of cases) {
      const r = checkListingCompleteness(c)
      expect(r.status).toBe('warn')
      expect(r.suggestion).toBeTruthy()
    }
  })
})

describe('checkBannedImports', () => {
  it('fails and names the offending file when a banned import is found', () => {
    const r = checkBannedImports(['dist/backend/gh/gh-run.js: node:child_process'], 1)
    expect(r.status).toBe('fail')
    expect(r.message).toContain('gh-run.js')
    expect(r.message).toContain('node:child_process')
    expect(r.suggestion).toBeTruthy()
  })

  it('passes when a scanned tree is clean', () => {
    const r = checkBannedImports([], 1)
    expect(r.status).toBe('pass')
  })

  // The whole point of this check is that publish STOPS. A `warn` on a real hit would
  // leave the gap exactly as it was — the author sees a line and uploads anyway.
  it('produces a failure that summarizePreflight turns into hasFailure', () => {
    expect(summarizePreflight([checkBannedImports(['dist/x.js: child_process'], 1)]).hasFailure).toBe(true)
  })

  // A check that reports success precisely when it inspected nothing is worse than no
  // check — it is a false all-clear. Reachable when a prebuilt .amcplugin exists but
  // dist/ has since been removed.
  it('warns rather than passing when there was nothing to scan', () => {
    const r = checkBannedImports([], 0)
    expect(r.status).toBe('warn')
    expect(r.message).toMatch(/no.*scan|nothing.*scan|could not/i)
  })

  it('does not turn a nothing-to-scan warning into a publish blocker', () => {
    expect(summarizePreflight([checkBannedImports([], 0)]).hasFailure).toBe(false)
  })

  it('caps the named files and reports the remainder rather than dumping every path', () => {
    const hits = Array.from({ length: 7 }, (_, i) => `dist/f${i}.js: child_process`)
    const r = checkBannedImports(hits, 1)
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/\+\s*4\s*more/i)
    expect(r.message).not.toContain('f6.js')
  })
})

describe('summarizePreflight', () => {
  const mk = (status: PreflightResult['status']): PreflightResult => ({ name: 'x', status, message: 'm' })

  it('counts statuses and flags failure', () => {
    const s = summarizePreflight([mk('pass'), mk('warn'), mk('fail'), mk('pass')])
    expect(s.counts).toEqual({ pass: 2, warn: 1, fail: 1 })
    expect(s.hasFailure).toBe(true)
  })

  it('reports no failure when all pass or warn', () => {
    const s = summarizePreflight([mk('pass'), mk('warn')])
    expect(s.hasFailure).toBe(false)
  })
})
