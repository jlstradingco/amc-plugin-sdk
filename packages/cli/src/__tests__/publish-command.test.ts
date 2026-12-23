import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { submissionProgress } from '../commands/publish.js'

type ArchiverModule = { ZipArchive: new (opts: { zlib: { level: number } }) => import('archiver').Archiver }

const TMP_ROOT = os.tmpdir()
const REAL_HOME = os.homedir()
const REAL_USERPROFILE = process.env.USERPROFILE

let tmpHome: string
let pluginDir: string
let cwd: string
let logged: string[]
let warned: string[]

async function zip(out: string, entries: Record<string, string>): Promise<void> {
  const { ZipArchive } = (await import('archiver')) as unknown as ArchiverModule
  const archive = new ZipArchive({ zlib: { level: 9 } })
  const stream = fs.createWriteStream(out)
  await new Promise<void>((resolve, reject) => {
    stream.on('close', resolve)
    archive.on('error', reject)
    archive.pipe(stream)
    for (const [name, content] of Object.entries(entries)) archive.append(content, { name })
    archive.finalize()
  })
}

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-publish-cmd-'))
  pluginDir = path.join(tmpHome, 'plugin')
  fs.mkdirSync(pluginDir, { recursive: true })
  cwd = process.cwd()
  process.chdir(pluginDir)
  process.env.HOME = tmpHome
  process.env.USERPROFILE = tmpHome
  delete process.env.AMC_MARKETPLACE_API_URL
  logged = []
  warned = []
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    warned.push(args.map(String).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.exitCode = 0
})

afterEach(() => {
  process.chdir(cwd)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  process.env.HOME = REAL_HOME
  if (REAL_USERPROFILE === undefined) delete process.env.USERPROFILE
  else process.env.USERPROFILE = REAL_USERPROFILE
  process.exitCode = 0
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

describe('submissionProgress', () => {
  it('treats a submission that is no longer listed as withdrawn, so --watch stops', () => {
    expect(submissionProgress([], 'sub-1')).toEqual({ state: 'withdrawn' })
  })

  it('recognises a withdrawn status, approval, rejection and a pending review', () => {
    expect(submissionProgress([{ id: 'sub-1', status: 'withdrawn' }], 'sub-1')).toEqual({
      state: 'withdrawn'
    })
    expect(submissionProgress([{ id: 'sub-1', status: 'approved' }], 'sub-1')).toEqual({
      state: 'approved'
    })
    expect(
      submissionProgress([{ id: 'sub-1', status: 'rejected', reviewNotes: 'fix it' }], 'sub-1')
    ).toEqual({ state: 'rejected', reviewNotes: 'fix it' })
    expect(submissionProgress([{ id: 'sub-1', status: 'pending' }], 'sub-1')).toEqual({
      state: 'waiting'
    })
  })
})

describe('publish command sign-in', () => {
  it('renews a saved expired sign-in without showing the popup banner first', async () => {
    const manifest = { plugin: { id: 'demo-plugin', version: '1.0.0' } }
    fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(manifest))
    await zip(path.join(pluginDir, 'demo-plugin-1.0.0.amcplugin'), {
      'manifest.json': JSON.stringify(manifest)
    })
    fs.mkdirSync(path.join(tmpHome, '.amc'), { recursive: true })
    fs.writeFileSync(
      path.join(tmpHome, '.amc', 'marketplace-token'),
      JSON.stringify({
        token: 'stale-id-token',
        refreshToken: 'refresh-123',
        uid: 'uid-1',
        github: 'janedoe',
        expiresAt: new Date(Date.now() - 60_000).toISOString()
      })
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = String(input)
        if (url.includes('securetoken.googleapis.com')) {
          return new Response(JSON.stringify({ id_token: 'renewed-id-token', expires_in: '3600' }), {
            status: 200
          })
        }
        if (url.includes('/uploadPlugin')) {
          return new Response(JSON.stringify({ submissionId: 'sub-1', status: 'pending' }), {
            status: 200
          })
        }
        throw new Error(`unexpected fetch ${url}`)
      })
    )
    vi.resetModules()
    const { publishCommand: command } = await import('../commands/publish.js')
    await command.parseAsync(
      ['--skip-preflight', '--yes', '--as', 'janedoe', '--package', 'demo-plugin-1.0.0.amcplugin'],
      { from: 'user' }
    )
    const output = logged.join('\n')
    expect(output).toContain('Submitted for review')
    expect(output).not.toContain('You are about to sign in')
    expect(process.exitCode ?? 0).toBe(0)
  })
})
