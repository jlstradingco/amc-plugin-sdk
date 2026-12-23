import { describe, it, expect, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  getMyPlugins,
  getMyPublisherStatus,
  getRegistry,
  uploadPackage,
  uploadPluginMedia
} from '../lib/marketplace-api.js'
import type { StoredToken } from '../lib/auth.js'

const TOKEN: StoredToken = {
  token: 'id-token',
  refreshToken: 'refresh-token',
  uid: 'uid-1',
  github: 'octocat',
  expiresAt: new Date(Date.now() + 60 * 60_000).toISOString()
}

const roots: string[] = []

function stubOk(body: unknown) {
  const calls: Array<RequestInit | undefined> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: string, init?: RequestInit) => {
      calls.push(init)
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })
  )
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('marketplace request time limits', () => {
  it('bounds marketplace reads with a timeout signal', async () => {
    const calls = stubOk({ submissions: [], plugins: [], publisherStatus: 'approved' })
    await getRegistry()
    await getMyPlugins(TOKEN)
    await getMyPublisherStatus(TOKEN)
    expect(calls).toHaveLength(3)
    for (const init of calls) expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('never times out an upload that is still moving', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-upload-timeout-'))
    roots.push(root)
    const pkg = path.join(root, 'demo-1.0.0.amcplugin')
    fs.writeFileSync(pkg, 'package bytes')
    const calls = stubOk({
      submissionId: 'sub-1',
      status: 'pending',
      state: 'uploaded',
      url: 'https://example.com/media.mp4',
      sha256: 'a'.repeat(64),
      bytes: 4,
      ext: 'mp4'
    })
    await uploadPackage(TOKEN, pkg, 'changes')
    await uploadPluginMedia(TOKEN, { bytes: Buffer.from('data'), sha256: 'a'.repeat(64), ext: 'mp4' })
    expect(calls).toHaveLength(2)
    for (const init of calls) expect(init?.signal).toBeUndefined()
  })
})
