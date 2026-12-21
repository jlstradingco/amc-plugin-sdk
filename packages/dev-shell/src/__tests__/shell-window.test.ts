import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const mocks = vi.hoisted(() => {
  const hotCallbacks: Array<{ onManifestChange(): void }> = []
  const electron = {
    app: {
      on: () => undefined,
      whenReady: async () => undefined,
      quit: () => undefined
    },
    BrowserWindow: class {
      webContents = {
        on: () => undefined,
        executeJavaScript: async () => undefined
      }
      loadFile = () => undefined
    },
    ipcMain: {
      handle: () => undefined
    }
  }
  return { hotCallbacks, electron }
})

vi.mock('electron', () => mocks.electron)
vi.mock('../hot-reload.js', () => ({
  startHotReload: (_dir: string, callbacks: { onManifestChange(): void }) => {
    mocks.hotCallbacks.push(callbacks)
    return () => undefined
  }
}))

const BACKEND_SOURCE = [
  "import fs from 'node:fs'",
  'export default function activate(ctx) {',
  "  fs.appendFileSync(new URL('./contexts.jsonl', import.meta.url), JSON.stringify({ pluginId: ctx.pluginId, pluginVersion: ctx.pluginVersion }) + '\\n')",
  '  return {}',
  '}'
].join('\n')

function readContexts(dir: string): Array<{ pluginId: string; pluginVersion: string }> {
  const file = path.join(dir, 'contexts.jsonl')
  if (!fs.existsSync(file)) return []
  const text = fs.readFileSync(file, 'utf-8').trim()
  if (text === '') return []
  return text.split('\n').map((line) => {
    const parsed: unknown = JSON.parse(line)
    if (typeof parsed !== 'object' || parsed === null) throw new Error('the backend context was not an object')
    const id = Reflect.get(parsed, 'pluginId')
    const version = Reflect.get(parsed, 'pluginVersion')
    if (typeof id !== 'string' || typeof version !== 'string') throw new Error('the backend context had no identity')
    return { pluginId: id, pluginVersion: version }
  })
}

let dir: string
let originalArg: string | undefined

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-shell-window-'))
  originalArg = process.argv[2]
  process.argv[2] = dir
  mocks.hotCallbacks.length = 0
  vi.resetModules()
})

afterEach(() => {
  if (originalArg === undefined) process.argv.splice(2, 1)
  else process.argv[2] = originalArg
  fs.rmSync(dir, { recursive: true, force: true })
})

function writePlugin(manifest: Record<string, unknown>): void {
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest), 'utf-8')
}

describe('the dev shell backend context follows the manifest on reload', () => {
  it('hands a reloaded backend the new plugin id together with the version from the same manifest', async () => {
    writePlugin({ plugin: { id: 'alpha-plugin', name: 'Alpha', version: '1.0.0' }, backend: { entryPoint: 'backend.mjs' } })
    fs.writeFileSync(path.join(dir, 'backend.mjs'), BACKEND_SOURCE, 'utf-8')

    await import('../shell-window.js')

    await vi.waitFor(
      () => {
        expect(mocks.hotCallbacks).toHaveLength(1)
        expect(readContexts(dir)).toEqual([{ pluginId: 'alpha-plugin', pluginVersion: '1.0.0' }])
      },
      { timeout: 5000 }
    )

    writePlugin({ plugin: { id: 'beta-plugin', name: 'Beta', version: '2.0.0' }, backend: { entryPoint: 'backend.mjs' } })
    const callbacks = mocks.hotCallbacks[0]
    if (callbacks === undefined) throw new Error('the shell never registered its hot reload callbacks')
    callbacks.onManifestChange()

    await vi.waitFor(
      () => {
        expect(readContexts(dir)).toEqual([
          { pluginId: 'alpha-plugin', pluginVersion: '1.0.0' },
          { pluginId: 'beta-plugin', pluginVersion: '2.0.0' }
        ])
      },
      { timeout: 5000 }
    )
  })
})
