import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const TMP_ROOT = os.tmpdir()
const REAL_HOME = os.homedir()
const REAL_USERPROFILE = process.env.USERPROFILE

let tmpHome: string
let TOKEN_PATH: string
let logged: string[]
let errored: string[]

function writeToken(token: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(TOKEN_PATH), { recursive: true })
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(token), 'utf-8')
}

function storedToken(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    token: 'stored-id-token',
    refreshToken: 'refresh-123',
    uid: 'uid-1',
    github: 'janedoe',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides
  }
}

async function importWhoami(): Promise<() => Promise<void>> {
  vi.resetModules()
  const { runWhoami } = await import('../commands/whoami.js')
  return runWhoami
}

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-whoami-'))
  TOKEN_PATH = path.join(tmpHome, '.amc', 'marketplace-token')
  process.env.HOME = tmpHome
  process.env.USERPROFILE = tmpHome
  delete process.env.AMC_MARKETPLACE_API_URL
  logged = []
  errored = []
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errored.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  process.exitCode = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  process.env.HOME = REAL_HOME
  if (REAL_USERPROFILE === undefined) delete process.env.USERPROFILE
  else process.env.USERPROFILE = REAL_USERPROFILE
  process.exitCode = 0
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

describe('omniscio-plugin whoami', () => {
  it('renews an expired sign-in before reporting expiry and queries through the shared client', async () => {
    writeToken(storedToken({ expiresAt: new Date(Date.now() - 60_000).toISOString() }))
    const calls: Array<{ url: string; auth: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input)
        const headers = new Headers(init?.headers)
        calls.push({ url, auth: headers.get('authorization') ?? '' })
        if (url.includes('securetoken.googleapis.com')) {
          return new Response(JSON.stringify({ id_token: 'fresh-id-token', expires_in: '3600' }), {
            status: 200
          })
        }
        return new Response(JSON.stringify({ publisherStatus: 'approved' }), { status: 200 })
      })
    )

    const whoami = await importWhoami()
    await whoami()

    const output = logged.join('\n')
    expect(output).toContain('Publisher status')
    expect(output).toContain('approved')
    expect(output).not.toContain('Access token has expired')
    const publisherCall = calls.find((call) => call.url.includes('/getMyPublisherStatus'))
    expect(publisherCall?.auth).toBe('Bearer fresh-id-token')
  })

  it('shows the server update message when the marketplace answers 426', async () => {
    writeToken(storedToken())
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: true, code: 'UPGRADE_REQUIRED', message: 'Please update the kit.' }),
          { status: 426 }
        )
      )
    )

    const whoami = await importWhoami()
    await whoami()

    const output = errored.join('\n')
    expect(output).toContain('Please update the kit.')
    expect(output).toContain('npm i -g @omniscio/plugin-cli@latest')
    expect(process.exitCode).toBe(1)
  })
})
