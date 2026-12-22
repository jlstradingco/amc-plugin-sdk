import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { buildManifest } from '../commands/create.js'
import { readManifestFile } from '../lib/manifest.js'

const cliDist = path.resolve(__dirname, '../../dist/index.js')
const TMP_ROOT = os.tmpdir()

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for the condition')
    await sleep(20)
  }
}

const MANIFEST_COMMANDS: string[][] = [
  ['build'],
  ['validate'],
  ['package'],
  ['dev', '--no-build'],
  ['info'],
  ['preflight'],
  ['install', '--no-build', '--no-reload'],
]

describe('manifest.json reading', () => {
  let dir = ''

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-manifest-guard-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function writeValidManifest(): void {
    const manifest = buildManifest({
      id: 'watch-plugin',
      displayName: 'Watch Plugin',
      author: 'Test Author',
      description: 'A test plugin',
      icon: 'puzzle',
      category: 'other',
      tags: ['other'],
      template: 'webview',
    })
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
  }

  it('reports a missing, malformed, non-object and valid manifest distinctly', () => {
    expect(readManifestFile(dir)).toEqual({ kind: 'missing' })

    fs.writeFileSync(path.join(dir, 'manifest.json'), '{"plugin":')
    expect(readManifestFile(dir)).toEqual({
      kind: 'unreadable',
      error: 'manifest.json is not valid JSON.',
    })

    fs.writeFileSync(path.join(dir, 'manifest.json'), '[]')
    expect(readManifestFile(dir)).toEqual({
      kind: 'unreadable',
      error: 'manifest.json must contain a JSON object.',
    })

    writeValidManifest()
    const loaded = readManifestFile(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') expect(loaded.manifest.plugin?.id).toBe('watch-plugin')
  })

  for (const args of MANIFEST_COMMANDS) {
    it(`${args[0]} explains a half-saved manifest without a stack trace`, () => {
      fs.writeFileSync(path.join(dir, 'manifest.json'), '{"plugin":')
      const result = spawnSync(process.execPath, [cliDist, ...args], {
        cwd: dir,
        encoding: 'utf-8',
      })
      const output = `${result.stdout}\n${result.stderr}`

      expect(result.status).toBe(1)
      expect(output).toContain('manifest.json is not valid JSON.')
      expect(output).toContain('Fix the JSON in manifest.json')
      expect(output).not.toContain('SyntaxError')
    }, 20000)
  }

  it('install --watch survives a half-saved manifest and installs once it becomes valid', async () => {
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{"plugin":')
    const homeDir = fs.mkdtempSync(path.join(TMP_ROOT, 'amc-manifest-watch-home-'))
    const env = {
      ...process.env,
      HOME: homeDir,
      USERPROFILE: homeDir,
      XDG_CONFIG_HOME: path.join(homeDir, '.config'),
      AMC_CLI_TOKEN: '',
      AMC_CLI_TOKEN_FILE: '',
      AMC_CLI_TOKEN_FILE_OVERRIDE: '',
      AMC_INSTANCE_ID: '',
    }
    const child = spawn(process.execPath, [cliDist, 'install', '--no-build', '--no-reload', '--watch'], {
      cwd: dir,
      env,
    })
    let output = ''
    child.stdout?.setEncoding('utf-8')
    child.stderr?.setEncoding('utf-8')
    child.stdout?.on('data', (chunk: string) => {
      output += chunk
    })
    child.stderr?.on('data', (chunk: string) => {
      output += chunk
    })

    try {
      await waitFor(() => output.includes('manifest.json is not valid JSON.'))
      expect(child.exitCode).toBeNull()
      await waitFor(() => output.includes('Watching for changes'))
      await sleep(200)
      writeValidManifest()
      await waitFor(() => output.includes('Installed'))
      expect(output).not.toContain('SyntaxError')
    } finally {
      child.kill()
      fs.rmSync(homeDir, { recursive: true, force: true })
    }
  }, 20000)
})
