import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { DEV_SHELL_SECRET_FILES, SCAFFOLD_GITIGNORE } from '../commands/create.js'

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawnSync: vi.fn() }
})

const TMP_ROOT = os.tmpdir()

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('scaffold .gitignore secret files', () => {
  it('ignores every dev-shell file the guide says holds local secrets', () => {
    const guidePath = path.resolve(__dirname, '../../../../docs/guide/dev-shell.md')
    const guide = fs.readFileSync(guidePath, 'utf-8')
    const hintLine =
      guide
        .split('\n')
        .find((line) => line.includes('to your plugin') && line.includes('.gitignore')) ?? ''
    const guideNames = [...hintLine.matchAll(/`([^`]+)`/g)]
      .map((match) => match[1])
      .filter((name): name is string => typeof name === 'string' && name !== '.gitignore')

    expect(guideNames.length).toBeGreaterThan(0)
    const ignoredLines = SCAFFOLD_GITIGNORE.split('\n')
    for (const name of guideNames) {
      expect([...DEV_SHELL_SECRET_FILES].includes(name)).toBe(true)
      expect(ignoredLines).toContain(name)
    }
    expect(ignoredLines).toContain('amc-dev-settings.json')
    expect(ignoredLines).toContain('.amc-dev/')
  })
})

describe('signOutStoredSession', () => {
  let tmpHome: string
  let tokenPath: string

  function writeToken(overrides: Record<string, unknown> = {}): void {
    const token = {
      token: 'id-token',
      refreshToken: 'refresh-token',
      uid: 'uid-1',
      github: 'octocat',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      ...overrides
    }
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true })
    fs.writeFileSync(tokenPath, JSON.stringify(token), 'utf-8')
  }

  function writeRawToken(content: string): void {
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true })
    fs.writeFileSync(tokenPath, content, 'utf-8')
  }

  async function loadAuth() {
    vi.resetModules()
    return import('../lib/auth.js')
  }

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-signout-'))
    tokenPath = path.join(tmpHome, '.amc', 'marketplace-token')
    vi.stubEnv('HOME', tmpHome)
    vi.stubEnv('USERPROFILE', tmpHome)
    vi.stubEnv('AMC_MARKETPLACE_API_URL', '')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    process.exitCode = 0
    fs.rmSync(tmpHome, { recursive: true, force: true })
  })

  it('revokes the stored session once and removes the local credential', async () => {
    writeToken()
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init })
        return jsonResponse(200, { ok: true })
      })
    )

    const { signOutStoredSession } = await loadAuth()
    const outcome = await signOutStoredSession()

    expect(outcome).toEqual({
      found: true,
      github: 'octocat',
      revoked: true,
      removed: true
    })
    expect(fs.existsSync(tokenPath)).toBe(false)
    expect(calls).toHaveLength(1)
    const revoke = calls[0]
    expect(revoke?.url).toMatch(/\/revokeSessions$/)
    expect(revoke?.init?.method).toBe('POST')
    const headers = revoke?.init?.headers
    expect(headers).toMatchObject({ Authorization: 'Bearer id-token', accept: 'application/json' })
  })

  it('refreshes an expired token before revoking the session', async () => {
    writeToken({
      token: 'expired-id-token',
      expiresAt: new Date(Date.now() - 60_000).toISOString()
    })
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init })
        if (String(url).includes('securetoken.googleapis.com')) {
          return jsonResponse(200, {
            id_token: 'renewed-id-token',
            refresh_token: 'renewed-refresh-token',
            expires_in: '3600'
          })
        }
        return jsonResponse(200, { ok: true })
      })
    )

    const { signOutStoredSession } = await loadAuth()
    const outcome = await signOutStoredSession()

    expect(outcome).toEqual({
      found: true,
      github: 'octocat',
      revoked: true,
      removed: true
    })
    expect(fs.existsSync(tokenPath)).toBe(false)
    const revoke = calls.find((call) => call.url.endsWith('/revokeSessions'))
    expect(revoke?.init?.headers).toMatchObject({ Authorization: 'Bearer renewed-id-token' })
  })

  it('clears the local credential and reports not-revoked when refresh and revoke fail', async () => {
    writeToken({
      token: 'expired-id-token',
      expiresAt: new Date(Date.now() - 60_000).toISOString()
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down')
      })
    )

    const { signOutStoredSession } = await loadAuth()
    const outcome = await signOutStoredSession()

    expect(outcome).toEqual({
      found: true,
      github: 'octocat',
      revoked: false,
      removed: true
    })
    expect(fs.existsSync(tokenPath)).toBe(false)
  })

  it('does nothing when no credential is stored', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { signOutStoredSession } = await loadAuth()
    const outcome = await signOutStoredSession()

    expect(outcome).toEqual({
      found: false,
      github: null,
      revoked: false,
      removed: true
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('removes a partial token file with a refresh token but no expiry without revoking', async () => {
    writeRawToken(JSON.stringify({ refreshToken: 'legacy-refresh-secret' }))
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { signOutStoredSession } = await loadAuth()
    const outcome = await signOutStoredSession()

    expect(outcome).toEqual({
      found: true,
      github: null,
      revoked: false,
      removed: true
    })
    expect(fs.existsSync(tokenPath)).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('removes an unparsable token file without revoking', async () => {
    writeRawToken('{not valid json')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { signOutStoredSession } = await loadAuth()
    const outcome = await signOutStoredSession()

    expect(outcome).toEqual({
      found: true,
      github: null,
      revoked: false,
      removed: true
    })
    expect(fs.existsSync(tokenPath)).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('logout command with a corrupt token file', () => {
  let tmpHome: string
  let tokenPath: string
  let logged: string[]
  let errored: string[]

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-logout-'))
    tokenPath = path.join(tmpHome, '.amc', 'marketplace-token')
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true })
    vi.stubEnv('HOME', tmpHome)
    vi.stubEnv('USERPROFILE', tmpHome)
    vi.stubEnv('AMC_MARKETPLACE_API_URL', '')
    logged = []
    errored = []
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '))
    })
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errored.push(args.map(String).join(' '))
    })
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    process.exitCode = 0
    fs.rmSync(tmpHome, { recursive: true, force: true })
  })

  async function runLogout(): Promise<string> {
    vi.resetModules()
    const { logoutCommand } = await import('../commands/logout.js')
    await logoutCommand.parseAsync(['node', 'omniscio-plugin', 'logout'])
    return [...logged, ...errored].join('\n')
  }

  it('deletes a partial token file and prints no token values', async () => {
    fs.writeFileSync(tokenPath, JSON.stringify({ refreshToken: 'legacy-refresh-secret' }), 'utf-8')

    const output = await runLogout()

    expect(fs.existsSync(tokenPath)).toBe(false)
    expect(output).toContain('Signed out')
    expect(output).not.toContain('Not signed in')
    expect(output).not.toContain('legacy-refresh-secret')
    expect(process.exitCode ?? 0).toBe(0)
  })

  it('deletes an unparsable token file', async () => {
    fs.writeFileSync(tokenPath, '{not valid json', 'utf-8')

    const output = await runLogout()

    expect(fs.existsSync(tokenPath)).toBe(false)
    expect(output).toContain('Signed out')
    expect(output).not.toContain('Not signed in')
    expect(process.exitCode ?? 0).toBe(0)
  })
})

describe('automation publish --switch-account', () => {
  let tmpHome: string
  let dir: string

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-auto-switch-'))
    dir = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-auto-recipe-'))
    vi.stubEnv('HOME', tmpHome)
    vi.stubEnv('USERPROFILE', tmpHome)
    vi.stubEnv('AMC_MARKETPLACE_API_URL', '')
    const tokenPath = path.join(tmpHome, '.amc', 'marketplace-token')
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true })
    fs.writeFileSync(
      tokenPath,
      JSON.stringify({
        token: 'old-id-token',
        refreshToken: 'old-refresh-token',
        uid: 'uid-1',
        github: 'octocat',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString()
      }),
      'utf-8'
    )
    fs.writeFileSync(
      path.join(dir, 'daily.recipe.json'),
      JSON.stringify({
        name: 'Daily Digest',
        steps: [{ name: 'a', prompt: 'do the thing' }]
      }),
      'utf-8'
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    process.exitCode = 0
    fs.rmSync(tmpHome, { recursive: true, force: true })
    fs.rmSync(dir, { recursive: true, force: true })
  })

  async function expectSwitchAccountClearsToken(tokenPath: string, oldSecret: string): Promise<void> {
    vi.useFakeTimers()
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const logged: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '))
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init })
        if (String(url).includes('/getAuthSession')) {
          if (init?.method === 'POST') return jsonResponse(200, { ok: true })
          return jsonResponse(200, {
            token: 'new-id-token',
            refreshToken: 'new-refresh-token',
            uid: 'uid-1',
            github: 'octocat'
          })
        }
        throw new Error(`unexpected request ${String(url)}`)
      })
    )
    vi.resetModules()
    const { runPublish } = await import('../automation/commands/publish.js')

    const pending = runPublish({
      cwd: dir,
      switchAccount: true,
      yes: true,
      dryRun: true,
      skipValidation: true
    })
    await vi.advanceTimersByTimeAsync(3000)
    const result = await pending

    expect(result.exitCode).toBe(0)
    expect(calls.some((call) => call.url.endsWith('/revokeSessions'))).toBe(false)
    expect(calls.some((call) => call.url.includes('/getAuthSession'))).toBe(true)
    const saved = fs.readFileSync(tokenPath, 'utf-8')
    expect(saved).toContain('new-id-token')
    expect(saved).not.toContain(oldSecret)
    const output = logged.join('\n')
    expect(output).toContain('Signed out')
    expect(output).not.toContain(oldSecret)
  }

  it('revokes the old session and clears the credential before signing in again', async () => {
    vi.useFakeTimers()
    const tokenPath = path.join(tmpHome, '.amc', 'marketplace-token')
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init })
        if (String(url).includes('/revokeSessions')) return jsonResponse(200, { ok: true })
        if (String(url).includes('/getAuthSession')) {
          if (init?.method === 'POST') return jsonResponse(200, { ok: true })
          return jsonResponse(200, {
            token: 'new-id-token',
            refreshToken: 'new-refresh-token',
            uid: 'uid-1',
            github: 'octocat'
          })
        }
        throw new Error(`unexpected request ${String(url)}`)
      })
    )
    vi.resetModules()
    const { runPublish } = await import('../automation/commands/publish.js')

    const pending = runPublish({
      cwd: dir,
      switchAccount: true,
      yes: true,
      dryRun: true,
      skipValidation: true
    })
    await vi.advanceTimersByTimeAsync(3000)
    const result = await pending

    expect(result.exitCode).toBe(0)
    const revoke = calls.find((call) => call.url.endsWith('/revokeSessions'))
    expect(revoke?.init?.method).toBe('POST')
    expect(revoke?.init?.headers).toMatchObject({ Authorization: 'Bearer old-id-token' })
    expect(fs.existsSync(tokenPath)).toBe(true)
  })

  it('clears a partial token file without revoking before signing in again', async () => {
    const tokenPath = path.join(tmpHome, '.amc', 'marketplace-token')
    fs.writeFileSync(tokenPath, JSON.stringify({ refreshToken: 'legacy-refresh-secret' }), 'utf-8')
    await expectSwitchAccountClearsToken(tokenPath, 'legacy-refresh-secret')
  })

  it('clears an unparsable token file without revoking before signing in again', async () => {
    const tokenPath = path.join(tmpHome, '.amc', 'marketplace-token')
    fs.writeFileSync(tokenPath, '{not valid json', 'utf-8')
    await expectSwitchAccountClearsToken(tokenPath, 'legacy-refresh-secret')
  })
})
