import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')
const SDK_PACKAGE = path.resolve(__dirname, '../../../sdk')
const EXAMPLES_DIR = path.resolve(__dirname, '../../../../examples')
const GUIDE_PATH = path.resolve(__dirname, '../../../../docs/guide/commands.md')
const BUILD_TIMEOUT_MS = 120_000

const dirs: string[] = []

function tempPlugin(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-build-backend-'))
  dirs.push(dir)
  return dir
}

function writePluginFile(dir: string, relative: string, content: string): void {
  const file = path.join(dir, relative)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function setupPluginNodeModules(dir: string): void {
  const sdkTarget = path.join(dir, 'node_modules', '@omniscio', 'plugin-sdk')
  fs.mkdirSync(sdkTarget, { recursive: true })
  fs.cpSync(path.join(SDK_PACKAGE, 'dist'), path.join(sdkTarget, 'dist'), { recursive: true })
  fs.copyFileSync(path.join(SDK_PACKAGE, 'package.json'), path.join(sdkTarget, 'package.json'))
  const tsBin = createRequire(path.join(__dirname, '../../package.json')).resolve('typescript/bin/tsc')
  const tsSource = path.resolve(path.dirname(tsBin), '..')
  const tsTarget = path.join(dir, 'node_modules', 'typescript')
  if (!fs.existsSync(tsTarget)) {
    fs.symlinkSync(tsSource, tsTarget, process.platform === 'win32' ? 'junction' : 'dir')
  }
}

function manifestFor(id: string, backendEntry = 'dist/backend/index.js'): unknown {
  return {
    plugin: {
      id,
      name: 'Guide Sample',
      version: '1.0.0',
      author: 'Fixture Author',
      description: 'A plugin that builds and loads its backend',
      icon: 'puzzle',
      category: 'other',
      license: { type: 'free' }
    },
    sdkVersion: '4.0.0',
    settings: [],
    storage: { collections: {} },
    migrations: [],
    backend: { entryPoint: backendEntry }
  }
}

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    strict: true,
    skipLibCheck: true,
    outDir: 'dist',
    rootDir: 'src'
  },
  include: ['src']
})

function runBuild(dir: string) {
  return spawnSync(process.execPath, [CLI_ENTRY, 'build'], { cwd: dir, encoding: 'utf-8' })
}

async function loadBackend(dir: string): Promise<Record<string, unknown>> {
  const built = path.join(dir, 'dist', 'backend', 'index.js')
  return (await import(pathToFileURL(built).href)) as unknown as Record<string, unknown>
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('building a backend from the guide sample', { timeout: BUILD_TIMEOUT_MS }, () => {
  it('builds the commands guide sample and loads the bundled backend', async () => {
    const dir = tempPlugin()
    const blocks = [...fs.readFileSync(GUIDE_PATH, 'utf-8').matchAll(/```typescript\n([\s\S]*?)```/g)].map(
      (match) => match[1]
    )
    expect(blocks[0]).toContain('defineCommand')
    expect(blocks[1]).toContain('createCommandChannel')
    writePluginFile(dir, 'manifest.json', JSON.stringify(manifestFor('guide-sample'), null, 2))
    writePluginFile(dir, 'package.json', JSON.stringify({ name: 'guide-sample', version: '1.0.0', private: true, type: 'module' }))
    writePluginFile(dir, 'tsconfig.json', TSCONFIG)
    writePluginFile(dir, 'src/backend/commands.ts', blocks[0])
    writePluginFile(dir, 'src/backend/index.ts', blocks[1])
    setupPluginNodeModules(dir)

    const run = runBuild(dir)

    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0)
    expect(run.stdout).toContain('Build complete')
    const built = fs.readFileSync(path.join(dir, 'dist', 'backend', 'index.js'), 'utf-8')
    expect(built).not.toContain('@omniscio/plugin-sdk/commands')
    const loaded = await loadBackend(dir)
    expect(typeof loaded.default).toBe('function')
    const activate = loaded.default as (ctx: unknown) => unknown
    expect(activate({ log: { warn: () => undefined } })).toEqual({})
  })
})

describe('building the pocket-pm example', { timeout: BUILD_TIMEOUT_MS }, () => {
  it('builds the example and loads its bundled backend', async () => {
    const dir = tempPlugin()
    fs.cpSync(path.join(EXAMPLES_DIR, 'pocket-pm'), dir, {
      recursive: true,
      filter: (source) => !source.includes(`${path.sep}node_modules`) && !source.includes(`${path.sep}dist`)
    })
    setupPluginNodeModules(dir)

    const run = runBuild(dir)

    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0)
    expect(run.stdout).toContain('Build complete')
    const built = fs.readFileSync(path.join(dir, 'dist', 'backend', 'index.js'), 'utf-8')
    expect(built).not.toContain('@omniscio/plugin-sdk/commands')
    const loaded = await loadBackend(dir)
    expect(typeof loaded.default).toBe('function')
    const activate = loaded.default as (ctx: unknown) => unknown
    expect(activate({ log: { warn: () => undefined } })).toEqual({})
  })
})
