import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { needsStartupBuild, runPluginBuild } from '../hot-reload.js'

let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-hot-reload-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('runPluginBuild', () => {
  it('rebuilds with the same CLI that launched the dev shell, in the plugin folder', async () => {
    const fakeCli = path.join(dir, 'fake-cli.mjs')
    fs.writeFileSync(
      fakeCli,
      "import fs from 'node:fs'\nfs.writeFileSync('ran.json', JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }))\n"
    )
    const plugin = path.join(dir, 'plugin')
    fs.mkdirSync(plugin)
    await runPluginBuild(plugin, { ...process.env, AMC_PLUGIN_CLI_ENTRY: fakeCli })
    const ran = JSON.parse(fs.readFileSync(path.join(plugin, 'ran.json'), 'utf-8'))
    expect(ran).toEqual({ args: ['build'], cwd: fs.realpathSync(plugin) })
  })

  it('rejects when the build fails, so hot reload reports it instead of reloading a stale page', async () => {
    const failingCli = path.join(dir, 'failing-cli.mjs')
    fs.writeFileSync(failingCli, 'process.exit(1)\n')
    await expect(
      runPluginBuild(dir, { ...process.env, AMC_PLUGIN_CLI_ENTRY: failingCli })
    ).rejects.toThrow()
  })
})

describe('needsStartupBuild', () => {
  function writeAt(relativePath: string, mtimeMs: number): void {
    const full = path.join(dir, relativePath)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, 'x')
    fs.utimesSync(full, mtimeMs / 1000, mtimeMs / 1000)
  }

  it('answers true when there is no dist yet', () => {
    writeAt('src/backend/index.ts', Date.now())
    expect(needsStartupBuild(dir)).toBe(true)
  })

  it('answers true when the source is newer than the built output', () => {
    writeAt('src/backend/index.ts', 2_000_000)
    writeAt('dist/backend/index.js', 1_000_000)
    expect(needsStartupBuild(dir)).toBe(true)
  })

  it('answers false when the built output is at least as new as the source', () => {
    writeAt('src/backend/index.ts', 1_000_000)
    writeAt('dist/backend/index.js', 2_000_000)
    expect(needsStartupBuild(dir)).toBe(false)
  })

  it('answers false for a plugin with no source folder', () => {
    writeAt('dist/backend/index.js', 1_000_000)
    expect(needsStartupBuild(dir)).toBe(false)
  })
})
