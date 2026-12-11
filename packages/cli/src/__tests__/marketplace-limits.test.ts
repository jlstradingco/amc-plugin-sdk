import { describe, it, expect } from 'vitest'
import { MARKETPLACE_LIMITS } from '@omniscio/plugin-sdk'
import { checkPackageSize } from '../lib/publish-preflight.js'

describe('MARKETPLACE_LIMITS', () => {
  it('carries the server caps, so the CLI and the marketplace agree', () => {
    expect(MARKETPLACE_LIMITS).toEqual({
      maxPackageBytes: 25 * 1024 * 1024,
      maxFileBytes: 5 * 1024 * 1024,
      maxReadmeBytes: 64 * 1024
    })
  })

  it('is the hard limit the publish preflight enforces', () => {
    expect(checkPackageSize(MARKETPLACE_LIMITS.maxPackageBytes + 1).status).toBe('fail')
    expect(checkPackageSize(MARKETPLACE_LIMITS.maxPackageBytes - 1).status).not.toBe('fail')
  })
})
