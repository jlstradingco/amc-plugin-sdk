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
  it('rebuilds synchronously with the same CLI that launched the dev shell, in the plugin folder', () => {
    const fakeCli = path.join(dir, 'fake-cli.mjs')
    fs.writeFileSync(
      fakeCli,
      [
        "import fs from 'node:fs'",
        "fs.appendFileSync('order.log', 'build-start\\n')",
        "fs.writeFileSync('ran.json', JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }))",
        "fs.appendFileSync('order.log', 'build-end\\n')"
      ].join('\n')
    )
    const plugin = path.join(dir, 'plugin')
    fs.mkdirSync(plugin)
    const returned = runPluginBuild(plugin, { ...process.env, AMC_PLUGIN_CLI_ENTRY: fakeCli })
    fs.appendFileSync(path.join(plugin, 'order.log'), 'after-return\n')
    expect(returned).toBeUndefined()
    const ran = JSON.parse(fs.readFileSync(path.join(plugin, 'ran.json'), 'utf-8'))
    expect(ran).toEqual({ args: ['build'], cwd: fs.realpathSync(plugin) })
    expect(fs.readFileSync(path.join(plugin, 'order.log'), 'utf-8').trim().split('\n')).toEqual([
      'build-start',
      'build-end',
      'after-return'
    ])
  })

  it('throws synchronously when the build fails, after the failed build has exited and before any later call', () => {
    const failingCli = path.join(dir, 'failing-cli.mjs')
    fs.writeFileSync(
      failingCli,
      ["import fs from 'node:fs'", "fs.appendFileSync('fail-order.log', 'build-start\\n')", 'process.exit(1)'].join('\n')
    )
    const plugin = path.join(dir, 'failing-plugin')
    fs.mkdirSync(plugin)
    expect(() => runPluginBuild(plugin, { ...process.env, AMC_PLUGIN_CLI_ENTRY: failingCli })).toThrow()
    fs.appendFileSync(path.join(plugin, 'fail-order.log'), 'after-throw\n')
    expect(fs.readFileSync(path.join(plugin, 'fail-order.log'), 'utf-8').trim().split('\n')).toEqual([
      'build-start',
      'after-throw'
    ])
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
