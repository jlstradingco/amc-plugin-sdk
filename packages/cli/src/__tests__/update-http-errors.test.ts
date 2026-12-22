import { describe, it, expect, vi, afterEach } from 'vitest'
import { defaultDeps, runUpdate } from '../commands/update.js'

afterEach(() => {
  vi.restoreAllMocks()
})

function captureOutput(): string[] {
  const printed: string[] = []
  const record = (...args: unknown[]) => {
    printed.push(args.join(' '))
  }
  vi.spyOn(console, 'log').mockImplementation(record)
  vi.spyOn(console, 'error').mockImplementation(record)
  vi.spyOn(console, 'warn').mockImplementation(record)
  return printed
}

describe('update registry lookup HTTP errors', () => {
  it('treats a 503 as a failed check rather than a package missing from npm', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('service unavailable', { status: 503 }))

    const lookup = await defaultDeps().lookupLatest()

    expect(lookup.status).toBe('unreachable')
  })

  it('says the check could not be made on a 503 and never reports the package as not on npm', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('service unavailable', { status: 503 }))
    const printed = captureOutput()
    const install = vi.fn()

    const code = await runUpdate({}, { ...defaultDeps(), install })

    const output = printed.join('\n')
    expect(code).toBe(0)
    expect(install).not.toHaveBeenCalled()
    expect(output).toMatch(/could not be made/i)
    expect(output).not.toContain('Package not found on npm')
  })

  it('still treats a 404 as a package not found on npm', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not found', { status: 404 }))

    const lookup = await defaultDeps().lookupLatest()

    expect(lookup.status).toBe('absent')
  })

  it('says the check could not be made when the network request fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ENOTFOUND'))
    const printed = captureOutput()
    const install = vi.fn()

    const code = await runUpdate({}, { ...defaultDeps(), install })

    expect(code).toBe(0)
    expect(install).not.toHaveBeenCalled()
    expect(printed.join('\n')).toMatch(/could not be made/i)
  })
})
