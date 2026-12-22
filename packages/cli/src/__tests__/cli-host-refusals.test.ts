import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { resolvePluginsDirForInstall, reloadPluginInAmc } from '../lib/amc-host.js'
import { runDevLoad } from '../commands/dev-load.js'

const TMP_ROOT = os.tmpdir()
let tmpRoot = ''

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stubRefusedFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    })
  )
}

function makeProject(): string {
  const project = path.join(tmpRoot, 'plugin')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'manifest.json'), '{}')
  return project
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-host-refusals-'))
  vi.stubEnv('HOME', tmpRoot)
  vi.stubEnv('USERPROFILE', tmpRoot)
  vi.stubEnv('AMC_CLI_TOKEN', '')
  vi.stubEnv('AMC_CLI_TOKEN_FILE', '')
  vi.stubEnv('AMC_CLI_TOKEN_FILE_OVERRIDE', '')
  vi.stubEnv('AMC_CLI_PORT', '')
  vi.stubEnv('AMC_INSTANCE_ID', '')
  vi.stubEnv('AMC_SESSION_ID', '')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe('local Omniscio refusals', () => {
  it('reloadPluginInAmc explains a stopped app instead of returning the raw fetch error', async () => {
    stubRefusedFetch()

    const result = await reloadPluginInAmc('watch-plugin', { token: 'cli-token', port: 20123 })

    expect(result.ok).toBe(false)
    expect(result.error).toContain('Omniscio is not running')
    expect(result.error).not.toContain('fetch failed')
  })

  it('reloadPluginInAmc explains a rejected CLI token and how to replace it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'Invalid token' }, 401))
    )

    const result = await reloadPluginInAmc('watch-plugin', { token: 'stale-token', port: 20123 })

    expect(result.ok).toBe(false)
    expect(result.status).toBe(401)
    expect(result.error).toMatch(/CLI token was rejected/i)
    expect(result.error).toContain('HTTP 401')
    expect(result.error).toContain('Settings -> CLI Control')
    expect(result.error).not.toBe('Invalid token')
  })

  it('resolvePluginsDirForInstall explains a rejected CLI token too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'Invalid token' }, 401))
    )

    const result = await resolvePluginsDirForInstall({ token: 'stale-token', port: 20123 })

    expect(result.source).toBe('fallback')
    expect(result.reason).toMatch(/CLI token was rejected/i)
    expect(result.reason).toContain('HTTP 401')
    expect(result.reason).toContain('Settings -> CLI Control')
  })

  it('dev-load reads the token file ladder and AMC_CLI_PORT through the shared helper', async () => {
    const project = makeProject()
    const tokenFile = path.join(tmpRoot, 'custom-token')
    fs.writeFileSync(tokenFile, 'file-token\n')
    vi.stubEnv('AMC_CLI_TOKEN_FILE', tokenFile)
    vi.stubEnv('AMC_CLI_PORT', '20123')
    vi.stubEnv('AMC_SESSION_ID', 'session-42')
    const calls: Array<{
      url: string
      method: string
      auth: string
      session: string
      body: string
    }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        const headers = new Headers(init?.headers)
        calls.push({
          url,
          method,
          auth: headers.get('authorization') ?? '',
          session: headers.get('x-amc-source-session-id') ?? '',
          body: typeof init?.body === 'string' ? init.body : '',
        })
        if (url.endsWith('/plugins/dev/status')) {
          return jsonResponse({ ok: true, data: { devMode: true } })
        }
        if (url.endsWith('/plugins/dev/folders')) {
          return jsonResponse({ ok: true, data: { id: 'card-1' } }, 202)
        }
        throw new Error(`unexpected request ${method} ${url}`)
      })
    )

    const code = await runDevLoad(project)

    expect(code).toBe(0)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({
      url: 'http://127.0.0.1:20123/plugins/dev/status',
      method: 'GET',
      auth: 'Bearer file-token',
      session: 'session-42',
    })
    expect(calls[1]).toMatchObject({
      url: 'http://127.0.0.1:20123/plugins/dev/folders',
      method: 'POST',
      auth: 'Bearer file-token',
      session: 'session-42',
      body: JSON.stringify({ path: project }),
    })
  })

  it('dev-load explains a stopped app instead of printing a raw fetch error', async () => {
    const project = makeProject()
    vi.stubEnv('AMC_CLI_TOKEN', 'cli-token')
    stubRefusedFetch()
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(' '))
    })

    const code = await runDevLoad(project)

    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('Omniscio is not running')
    expect(errors.join('\n')).not.toContain('fetch failed')
  })

  it('dev-load explains a rejected CLI token and how to replace it', async () => {
    const project = makeProject()
    vi.stubEnv('AMC_CLI_TOKEN', 'stale-token')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'Invalid token' }, 401))
    )
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(' '))
    })

    const code = await runDevLoad(project)

    expect(code).toBe(1)
    expect(errors.join('\n')).toMatch(/CLI token was rejected/i)
    expect(errors.join('\n')).toContain('HTTP 401')
    expect(errors.join('\n')).toContain('Settings -> CLI Control')
    expect(errors.join('\n')).not.toContain('Invalid token')
  })
})
