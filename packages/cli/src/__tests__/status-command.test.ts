import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const authMocks = vi.hoisted(() => ({
  getStoredTokenOrRefresh: vi.fn(),
  getStoredToken: vi.fn(),
  authenticate: vi.fn()
}))

const marketplaceMocks = vi.hoisted(() => ({
  getMyPlugins: vi.fn()
}))

vi.mock('../lib/auth.js', () => authMocks)
vi.mock('../lib/marketplace-api.js', () => marketplaceMocks)

import { runStatus } from '../commands/status.js'

const TOKEN = {
  token: 'fresh-id-token',
  refreshToken: 'refresh-123',
  uid: 'uid-1',
  github: 'janedoe',
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString()
}

let dir: string
let cwd: string
let logged: string[]
let errored: string[]

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-status-cmd-'))
  cwd = process.cwd()
  process.chdir(dir)
  logged = []
  errored = []
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errored.push(args.map(String).join(' '))
  })
  authMocks.getStoredTokenOrRefresh.mockReset()
  authMocks.getStoredToken.mockReset()
  authMocks.authenticate.mockReset()
  marketplaceMocks.getMyPlugins.mockReset()
  process.exitCode = 0
})

afterEach(() => {
  process.chdir(cwd)
  vi.restoreAllMocks()
  process.exitCode = 0
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('omniscio-plugin status sign-in', () => {
  it('never opens an interactive sign-in when the saved session cannot be renewed', async () => {
    authMocks.getStoredTokenOrRefresh.mockResolvedValue(null)

    await runStatus()

    expect(authMocks.authenticate).not.toHaveBeenCalled()
    expect(errored.join('\n')).toContain('Not authenticated with the Omniscio Marketplace')
    expect(marketplaceMocks.getMyPlugins).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('renews a lapsed sign-in silently and shows the submissions', async () => {
    authMocks.getStoredTokenOrRefresh.mockResolvedValue(TOKEN)
    marketplaceMocks.getMyPlugins.mockResolvedValue({ submissions: [] })

    await runStatus()

    expect(authMocks.getStoredTokenOrRefresh).toHaveBeenCalled()
    expect(authMocks.authenticate).not.toHaveBeenCalled()
    expect(marketplaceMocks.getMyPlugins).toHaveBeenCalledWith(TOKEN)
    expect(logged.join('\n')).toContain('No submissions found')
    expect(process.exitCode ?? 0).toBe(0)
  })
})
