import { describe, it, expect } from 'vitest'
import { MARKETPLACE_LIMITS, PLUGIN_PERMISSIONS } from '@omniscio/plugin-sdk'
import {
  checkVersionAgainstRegistry,
  checkChangelog,
  checkPackageSize,
  checkDeclaredPermissions,
  checkListingCompleteness,
  checkBannedImports,
  summarizePreflight,
  type PreflightResult,
  type SizedEntry
} from '../lib/publish-preflight.js'

const MIB = 1024 * 1024

function entry(name: string, uncompressedSize: number): SizedEntry {
  return { name, uncompressedSize }
}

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

  it('passes a stable release over the published prerelease of the same version', () => {
    const r = checkVersionAgainstRegistry('1.2.3', '1.2.3-beta.1')
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/newer than the published 1\.2\.3-beta\.1/)
  })

  it('passes a newer prerelease of the same version', () => {
    const r = checkVersionAgainstRegistry('1.2.3-beta.2', '1.2.3-beta.1')
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/newer than the published 1\.2\.3-beta\.1/)
  })

  it('fails a prerelease as older than the published stable release', () => {
    const r = checkVersionAgainstRegistry('1.2.3-beta.1', '1.2.3')
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/older than the published 1\.2\.3/)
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
  it('keeps the legacy compressed-size check callable with a number', () => {
    expect(checkPackageSize(1024 * 1024).status).toBe('pass')
    expect(checkPackageSize(30 * 1024 * 1024).status).toBe('warn')
    expect(checkPackageSize(51 * 1024 * 1024).status).toBe('fail')
  })

  it('passes a small package and says how much it unpacks to', () => {
    const r = checkPackageSize([entry('manifest.json', 1024), entry('dist/backend.js', 2 * MIB)])
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/2\.00 MB unpacked in 2 file\(s\)/)
  })

  it('fails one file over the per-file limit and names it, whatever the total', () => {
    const r = checkPackageSize([entry('manifest.json', 100), entry('dist/backend.js', 8 * MIB)])
    expect(r.status).toBe('fail')
    expect(r.message).toContain('dist/backend.js (8.00 MB)')
    expect(r.message).toMatch(/5 MB per-file limit/)
    expect(r.message).not.toMatch(/total limit/)
    expect(r.suggestion).toMatch(/reduce/i)
  })

  it('fails an unpacked total over the limit even when no single file is over its own', () => {
    const files = Array.from({ length: 5 }, (_, i) => entry(`chunk-${i}.js`, 4.5 * MIB))
    const r = checkPackageSize(files)
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/22\.50 MB unpacked, over the 20 MB total limit/)
    expect(r.message).not.toMatch(/per-file/)
  })

  it('does not count a directory entry as a file or add its declared size', () => {
    const r = checkPackageSize([entry('dist/', MARKETPLACE_LIMITS.maxPackageBytes + 1), entry('dist/a.js', 10)])
    expect(r.status).toBe('pass')
    expect(r.message).toMatch(/in 1 file\(s\)/)
  })

  it('fails more entries than the marketplace accepts', () => {
    const files = Array.from({ length: MARKETPLACE_LIMITS.maxPackageEntries + 1 }, (_, i) => entry(`f${i}`, 0))
    const r = checkPackageSize(files)
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/10001 entries, over the 10000 entry limit/)
  })

  it('counts directory entries toward the entry limit, as the server does', () => {
    const files = Array.from({ length: MARKETPLACE_LIMITS.maxPackageEntries - 1 }, (_, i) => entry(`f${i}`, 0))
    const r = checkPackageSize([...files, entry('a/', 0), entry('b/', 0)])
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/10001 entries/)
  })

  it('names the three largest oversize files and counts the rest', () => {
    const sizes = [6, 9, 7, 8, 6.5]
    const r = checkPackageSize(sizes.map((size) => entry(`n${size}.bin`, size * MIB)))
    expect(r.message).toMatch(/5 file\(s\) over the 5 MB per-file limit: n9\.bin \(9\.00 MB\), n8\.bin \(8\.00 MB\), n7\.bin \(7\.00 MB\) \(\+2 more\)/)
    expect(r.message).not.toContain('n6.bin')
  })

  it('reports every limit that is broken in one result', () => {
    const files = Array.from({ length: MARKETPLACE_LIMITS.maxPackageEntries }, (_, i) => entry(`f${i}`, 0))
    const r = checkPackageSize([...files, entry('big.bin', 25 * MIB)])
    expect(r.status).toBe('fail')
    expect(r.message).toMatch(/entries/)
    expect(r.message).toMatch(/total limit/)
    expect(r.message).toMatch(/per-file limit/)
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

  it('produces a failure that summarizePreflight turns into hasFailure', () => {
    expect(summarizePreflight([checkBannedImports(['dist/x.js: child_process'], 1)]).hasFailure).toBe(true)
  })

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
