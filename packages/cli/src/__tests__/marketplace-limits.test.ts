import { describe, it, expect } from 'vitest'
import { MARKETPLACE_LIMITS } from '@omniscio/plugin-sdk'
import { checkPackageSize, type SizedEntry } from '../lib/publish-preflight.js'

function files(count: number, bytes: number): SizedEntry[] {
  return Array.from({ length: count }, (_, i) => ({ name: `f${i}.bin`, uncompressedSize: bytes }))
}

describe('MARKETPLACE_LIMITS', () => {
  it('carries the server caps, so the CLI and the marketplace agree', () => {
    expect(MARKETPLACE_LIMITS).toEqual({
      maxPackageBytes: 20 * 1024 * 1024,
      maxFileBytes: 5 * 1024 * 1024,
      maxPackageEntries: 10_000,
      maxReadmeBytes: 64 * 1024
    })
  })

  it('is the per-file limit the publish preflight enforces', () => {
    const limit = MARKETPLACE_LIMITS.maxFileBytes
    expect(checkPackageSize(files(1, limit + 1)).status).toBe('fail')
    expect(checkPackageSize(files(1, limit)).status).toBe('pass')
  })

  it('is the unpacked total limit the publish preflight enforces', () => {
    const perFile = MARKETPLACE_LIMITS.maxFileBytes
    const atLimit = files(MARKETPLACE_LIMITS.maxPackageBytes / perFile, perFile)
    expect(checkPackageSize(atLimit).status).toBe('pass')
    expect(checkPackageSize([...atLimit, { name: 'one-more.bin', uncompressedSize: 1 }]).status).toBe('fail')
  })

  it('is the entry limit the publish preflight enforces', () => {
    const limit = MARKETPLACE_LIMITS.maxPackageEntries
    expect(checkPackageSize(files(limit, 0)).status).toBe('pass')
    expect(checkPackageSize(files(limit + 1, 0)).status).toBe('fail')
  })
})
