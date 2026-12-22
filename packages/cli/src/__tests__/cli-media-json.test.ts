import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createHash } from 'node:crypto'

const TMP_ROOT = os.tmpdir()
const REAL_HOME = os.homedir()
const REAL_USERPROFILE = process.env.USERPROFILE

const BYTES = Buffer.from('media bytes for json test')
const SHA = createHash('sha256').update(BYTES).digest('hex')
const PUBLIC_URL = `https://storage.googleapis.com/amc-marketplace-jls.firebasestorage.app/media/${SHA}.mp4`

let tmpHome = ''
let tmpDir = ''
let logged: string[] = []
let errored: string[] = []

function writeFreshToken(): void {
  const dir = path.join(tmpHome, '.amc')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'marketplace-token'),
    JSON.stringify({
      token: 'id-token',
      refreshToken: 'refresh-token',
      uid: 'uid-1',
      github: 'octocat',
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    })
  )
}

function stubUploadFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'POST') {
        return new Response(
          JSON.stringify({
            state: 'uploaded',
            url: PUBLIC_URL,
            sha256: SHA,
            bytes: BYTES.length,
            ext: 'mp4',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      return new Response(null, {
        status: 200,
        headers: { 'content-length': String(BYTES.length) },
      })
    })
  )
}

async function runMedia(files: string[], opts: { json?: boolean } = { json: true }): Promise<number> {
  vi.resetModules()
  const { runMediaUpload } = await import('../commands/media.js')
  return runMediaUpload(files, opts)
}

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-media-json-home-'))
  tmpDir = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-media-json-'))
  process.env.HOME = tmpHome
  process.env.USERPROFILE = tmpHome
  vi.stubEnv('AMC_MARKETPLACE_API_URL', '')
  logged = []
  errored = []
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errored.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    errored.push(args.map(String).join(' '))
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  process.env.HOME = REAL_HOME
  if (REAL_USERPROFILE === undefined) delete process.env.USERPROFILE
  else process.env.USERPROFILE = REAL_USERPROFILE
  fs.rmSync(tmpHome, { recursive: true, force: true })
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('media upload --json', () => {
  it('prints a JSON error payload and nothing else when no files are named', async () => {
    const code = await runMedia([])

    expect(code).toBe(1)
    expect(errored).toEqual([])
    const payload: unknown = JSON.parse(logged.join('\n'))
    expect(payload).toMatchObject({
      ok: false,
      error: 'Name at least one file to upload.',
      entries: [],
      failed: [],
    })
  })

  it('prints a JSON error payload when not signed in', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('the network must not be called without a token')
    })
    vi.stubGlobal('fetch', fetchMock)

    const code = await runMedia([path.join(tmpDir, 'scene.mp4')])

    expect(code).toBe(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(errored).toEqual([])
    const payload: unknown = JSON.parse(logged.join('\n'))
    expect(payload).toMatchObject({
      ok: false,
      entries: [],
      failed: [],
      error: expect.stringContaining('Not signed in'),
    })
  })

  it('prints a JSON failure payload listing every failed file instead of human text', async () => {
    writeFreshToken()
    const bad = path.join(tmpDir, 'clip.mov')
    fs.writeFileSync(bad, BYTES)
    const fetchMock = vi.fn(() => {
      throw new Error('the network must not be called for an unsupported file')
    })
    vi.stubGlobal('fetch', fetchMock)

    const code = await runMedia([bad])

    expect(code).toBe(1)
    expect(errored).toEqual([])
    const output = logged.join('\n')
    expect(output).not.toContain('Nothing was uploaded.')
    const payload: unknown = JSON.parse(output)
    expect(payload).toMatchObject({
      ok: false,
      entries: [],
      failed: [{ file: bad, reason: expect.stringContaining('unsupported') }],
    })
  })

  it('prints the entries and the failed file when some uploads fail', async () => {
    writeFreshToken()
    const good = path.join(tmpDir, 'scene.mp4')
    const bad = path.join(tmpDir, 'notes.txt')
    fs.writeFileSync(good, BYTES)
    fs.writeFileSync(bad, BYTES)
    stubUploadFetch()

    const code = await runMedia([bad, good])

    expect(code).toBe(1)
    expect(errored).toEqual([])
    const payload: unknown = JSON.parse(logged.join('\n'))
    expect(payload).toMatchObject({
      ok: false,
      entries: [{ url: PUBLIC_URL, sha256: SHA, bytes: BYTES.length, ext: 'mp4' }],
      failed: [{ file: bad, reason: expect.stringContaining('unsupported') }],
    })
  })

  it('keeps the documented JSON array when every file uploads', async () => {
    writeFreshToken()
    const good = path.join(tmpDir, 'scene.mp4')
    fs.writeFileSync(good, BYTES)
    stubUploadFetch()

    const code = await runMedia([good])

    expect(code).toBe(0)
    expect(errored).toEqual([])
    const payload: unknown = JSON.parse(logged.join('\n'))
    expect(Array.isArray(payload)).toBe(true)
    expect(payload).toEqual([{ url: PUBLIC_URL, sha256: SHA, bytes: BYTES.length, ext: 'mp4' }])
  })
})
