import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')

const MANIFEST = {
  plugin: {
    id: 'flat-demo',
    name: 'Flat Demo',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A flat plugin for build output checks',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' }
  },
  sdkVersion: '3.6.0',
  settings: [],
  storage: { collections: {} },
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Flat Demo', icon: 'puzzle' } }
}

let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-build-flat-'))
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(MANIFEST, null, 2))
  fs.mkdirSync(path.join(dir, 'ui'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ui', 'index.html'), '<!doctype html><html><body>hi</body></html>\n')
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

function runBuild(): { status: number | null; output: string } {
  const run = spawnSync(process.execPath, [CLI_ENTRY, 'build'], { cwd: dir, encoding: 'utf-8' })
  return { status: run.status, output: `${run.stdout}\n${run.stderr}` }
}

describe('build output for a flat plugin', () => {
  it('does not claim Build complete with its own build script and names what it did not run', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'flat-demo', scripts: { build: 'node scripts/custom-build.mjs' } })
    )

    const { status, output } = runBuild()

    expect(status).toBe(0)
    expect(output).not.toContain('Build complete')
    expect(output).toContain('Manifest validated')
    expect(output).toMatch(/nothing was compiled or bundled/i)
    expect(output).toContain('node scripts/custom-build.mjs')
    expect(output).toMatch(/did not run/i)
  })

  it('says nothing was compiled or bundled when a flat plugin has no build script', () => {
    const { status, output } = runBuild()

    expect(status).toBe(0)
    expect(output).not.toContain('Build complete')
    expect(output).toMatch(/nothing was compiled or bundled/i)
  })
})
