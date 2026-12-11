import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createHash } from 'node:crypto'

const TMP_ROOT = os.tmpdir()

let tmpHome: string
let TOKEN_DIR: string
let TOKEN_PATH: string

function handoff(seed: string): { verifier: string; sessionId: string } {
  const verifier = seed.repeat(64).slice(0, 64)
  return { verifier, sessionId: createHash('sha256').update(verifier, 'utf8').digest('hex') }
}

function stubFetch(reply: (url: string, init?: RequestInit) => Promise<unknown>) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return reply(String(url), init)
  }))
  return calls
}

const oneHourToleranceMs = 5_000

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-cli-timeout-'))
  TOKEN_DIR = path.join(tmpHome, '.amc')
  TOKEN_PATH = path.join(TOKEN_DIR, 'marketplace-token')
  vi.stubEnv('HOME', tmpHome)
  vi.stubEnv('USERPROFILE', tmpHome)
  vi.resetModules()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

describe('the stored credential lifetime', () => {
  it('ignores a server expiresAt and stores a one-hour token, matching the desktop app', async () => {
    stubFetch(async (_url, init) => {
      if (init?.method === 'POST') return Promise.resolve({ ok: true, json: async () => ({}) })
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          token: 'browser-id-token',
          refreshToken: 'browser-refresh-token',
          uid: 'uid-9',
          github: 'octocat',
          expiresAt: new Date(Date.now() - 60_000).toISOString()
        })
      })
    })
    const { waitForSignIn } = await import('../lib/auth.js')

    await waitForSignIn(handoff('t'), { timeoutMs: 5_000, intervalMs: 10, onWait: () => {} })

    const persisted = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'))
    const storedExpiry = new Date(persisted.expiresAt).getTime()
    expect(Math.abs(storedExpiry - (Date.now() + 60 * 60 * 1000))).toBeLessThan(oneHourToleranceMs)
  })
})

describe('a sign-in check that is not the expected 404', () => {
  it('fails fast on a 500 instead of polling for the whole window', async () => {
    stubFetch(async () => ({ ok: false, status: 500, json: async () => ({}) }))
    const { waitForSignIn } = await import('../lib/auth.js')

    const startedAt = Date.now()
    await expect(
      waitForSignIn(handoff('u'), { timeoutMs: 5_000, intervalMs: 10, onWait: () => {} })
    ).rejects.toThrow(/HTTP 500/)
    expect(Date.now() - startedAt).toBeLessThan(2_000)
  })
})

describe('revokeSessions', () => {
  it('posts the stored credential to the revoke route', async () => {
    const calls = stubFetch(async () => Promise.resolve({ ok: true, status: 200 }))
    const { revokeSessions } = await import('../lib/auth.js')

    expect(await revokeSessions('old-token')).toBe(true)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toMatch(/\/revokeSessions$/)
    expect(calls[0]?.init?.method).toBe('POST')
    expect((calls[0]?.init?.headers as Record<string, string>).Authorization).toBe('Bearer old-token')
  })

  it('answers false rather than throwing when the server is unreachable', async () => {
    stubFetch(async () => Promise.reject(new Error('ECONNREFUSED')))
    const { revokeSessions } = await import('../lib/auth.js')

    await expect(revokeSessions('old-token')).resolves.toBe(false)
  })
})
