import { describe, expect, it } from 'vitest'
import { asPublisherStatus, describePublisherStatus } from '../commands/whoami.js'

describe('asPublisherStatus', () => {
  it('keeps the three real marketplace statuses', () => {
    expect(asPublisherStatus('approved')).toBe('approved')
    expect(asPublisherStatus('pending')).toBe('pending')
    expect(asPublisherStatus('blocked')).toBe('blocked')
  })

  it('treats a missing or unknown status as not applied', () => {
    expect(asPublisherStatus('none')).toBe('not_applied')
    expect(asPublisherStatus(undefined)).toBe('not_applied')
    expect(asPublisherStatus('something-else')).toBe('not_applied')
  })
})

describe('describePublisherStatus', () => {
  it('names each status in plain words', () => {
    expect(describePublisherStatus('approved')).toContain('approved')
    expect(describePublisherStatus('pending')).toContain('pending')
    expect(describePublisherStatus('blocked')).toContain('blocked')
    expect(describePublisherStatus('not_applied')).toContain('not applied')
  })
})
