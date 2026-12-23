import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { uploadMediaFiles, mediaExtensionOf, MEDIA_MAX_BYTES } from '../lib/media-upload.js'
import type { StoredToken } from '../lib/auth.js'

const TOKEN: StoredToken = {
  token: 'id-token',
  refreshToken: 'refresh-token',
  uid: 'uid-1',
  github: 'octocat',
  expiresAt: new Date(Date.now() + 60 * 60_000).toISOString()
}

const BYTES = Buffer.from('a short stand-in for a scene file')
const SHA = createHash('sha256').update(BYTES).digest('hex')
const PUBLIC_URL = `https://storage.googleapis.com/amc-marketplace-jls.firebasestorage.app/media/${SHA}.mp4`

interface FetchPlan {
  state?: 'uploaded' | 'exists'
  postStatus?: number
  postBody?: unknown
  headStatus?: number
  headLength?: number | null
}

function stubFetch(plan: FetchPlan = {}) {
  const calls: Array<{ url: string; method: string }> = []
  const stub = vi.fn(async (input: string, init?: { method?: string }) => {
    const method = init?.method ?? 'GET'
    calls.push({ url: String(input), method })
    if (method === 'POST') {
      const status = plan.postStatus ?? 200
      const body = plan.postBody ?? {
        state: plan.state ?? 'uploaded',
        url: PUBLIC_URL,
        sha256: SHA,
        bytes: BYTES.length,
        ext: 'mp4'
      }
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
      })
    }
    const headers: Record<string, string> =
      plan.headLength === null ? {} : { 'content-length': String(plan.headLength ?? BYTES.length) }
    return new Response(null, { status: plan.headStatus ?? 200, headers })
  })
  vi.stubGlobal('fetch', stub)
  return calls
}

let dir = ''

function writeScene(name = 'scene.mp4', bytes = BYTES): string {
  const file = join(dir, name)
  writeFileSync(file, bytes)
  return file
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'media-upload-test-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('mediaExtensionOf', () => {
  it('accepts the six marketplace media types, case-insensitively', () => {
    expect(mediaExtensionOf('scene.mp4')).toBe('mp4')
    expect(mediaExtensionOf('SCENE.MP4')).toBe('mp4')
    expect(mediaExtensionOf('track.m4a')).toBe('m4a')
    expect(mediaExtensionOf('poster.webp')).toBe('webp')
  })

  it('refuses anything else', () => {
    expect(mediaExtensionOf('movie.mov')).toBeNull()
    expect(mediaExtensionOf('notes.txt')).toBeNull()
    expect(mediaExtensionOf('no-extension')).toBeNull()
  })
})

describe('uploadMediaFiles', () => {
  it('uploads a file and returns the entry a plugin pastes in', async () => {
    const calls = stubFetch()
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('uploaded')
    expect(outcome).toMatchObject({ entry: { url: PUBLIC_URL, sha256: SHA, bytes: BYTES.length, ext: 'mp4' } })
    expect(calls[0]).toMatchObject({ method: 'POST' })
    expect(calls[0]?.url).toContain(`/uploadPluginMedia?sha256=${SHA}&ext=mp4`)
    expect(calls[1]).toMatchObject({ method: 'HEAD', url: PUBLIC_URL })
  })

  it('reports a file that is already there without treating it as a failure', async () => {
    stubFetch({ state: 'exists' })
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('exists')
  })

  it('fails when the public file does not match the bytes sent', async () => {
    stubFetch({ headLength: BYTES.length + 1 })
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('failed')
    expect(outcome).toMatchObject({ reason: expect.stringContaining('bytes') })
  })

  it('fails when the public file is not readable', async () => {
    stubFetch({ headStatus: 404 })
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('failed')
    expect(outcome).toMatchObject({ reason: expect.stringContaining('HTTP 404') })
  })

  it('refuses a file over 31 MB before contacting the marketplace', async () => {
    const calls = stubFetch()
    const big = writeScene('big.mp4')
    truncateSync(big, MEDIA_MAX_BYTES + 1)
    const [outcome] = await uploadMediaFiles(TOKEN, [big])
    expect(outcome?.kind).toBe('failed')
    expect(outcome).toMatchObject({ reason: expect.stringContaining('31 MB marketplace limit') })
    expect(JSON.stringify(outcome)).not.toContain('upload-plugin-programs')
    expect(calls).toHaveLength(0)
  })

  it('refuses an unsupported file type before contacting the marketplace', async () => {
    const calls = stubFetch()
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene('clip.mov')])
    expect(outcome?.kind).toBe('failed')
    expect(calls).toHaveLength(0)
  })

  it('tells an unapproved developer what to do about a 403', async () => {
    stubFetch({
      postStatus: 403,
      postBody: { ok: false, error: true, code: 'FORBIDDEN', message: 'Not approved' }
    })
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('failed')
    expect(outcome).toMatchObject({ reason: expect.stringMatching(/not approved/i) })
  })

  it('shows a blocked publisher the server message instead of telling them to wait for approval', async () => {
    stubFetch({
      postStatus: 403,
      postBody: {
        ok: false,
        error: true,
        code: 'FORBIDDEN',
        message: 'Your publisher account is blocked by an administrator.'
      }
    })
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('failed')
    expect(outcome).toMatchObject({
      reason: expect.stringContaining('Your publisher account is blocked by an administrator.')
    })
  })

  it('keeps an over-long server message out of the failure text', async () => {
    const huge = 'x'.repeat(5000)
    stubFetch({
      postStatus: 403,
      postBody: { ok: false, error: true, code: 'FORBIDDEN', message: huge }
    })
    const [outcome] = await uploadMediaFiles(TOKEN, [writeScene()])
    expect(outcome?.kind).toBe('failed')
    expect(outcome).toMatchObject({ reason: expect.stringContaining('not approved yet') })
    expect(JSON.stringify(outcome)).not.toContain(huge)
  })

  it('keeps going after one file fails', async () => {
    const good = writeScene()
    const bad = writeScene('notes.txt')
    stubFetch()
    const outcomes = await uploadMediaFiles(TOKEN, [bad, good])
    expect(outcomes.map((outcome) => outcome.kind)).toEqual(['failed', 'uploaded'])
  })
})
