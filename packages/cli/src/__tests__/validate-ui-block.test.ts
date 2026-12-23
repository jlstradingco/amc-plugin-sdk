import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')

const MANIFEST = {
  plugin: {
    id: 'ui-checks',
    name: 'UI Checks',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A flat plugin for validate checks',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' }
  },
  sdkVersion: '3.6.0',
  permissions: ['chrome'],
  settings: [],
  storage: { collections: {} },
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'UI Checks', icon: 'puzzle' } }
}

let dirs: string[] = []

afterEach(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  dirs = []
})

function writePlugin(manifest: unknown, files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-validate-ui-'))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  fs.mkdirSync(path.join(dir, 'ui'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ui', 'index.html'), '<!doctype html><html><body>hi</body></html>\n')
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true })
    fs.writeFileSync(path.join(dir, relative), content)
  }
  return dir
}

function runValidate(cwd: string): { status: number | null; output: string } {
  const run = spawnSync(process.execPath, [CLI_ENTRY, 'validate'], { cwd, encoding: 'utf-8' })
  return { status: run.status, output: `${run.stdout}\n${run.stderr}` }
}

describe('validate checks the manifest ui block and every named page', () => {
  it('fails a manifest with no ui block and names the cure instead of passing', () => {
    const withoutUi = Object.fromEntries(
      Object.entries(MANIFEST).filter(([key]) => key !== 'ui')
    )
    const dir = writePlugin(withoutUi)

    const { status, output } = runValidate(dir)

    expect(status).toBe(1)
    expect(output).toContain('missing the required "ui" block')
    expect(output).toContain('"ui": {}')
    expect(output).not.toContain('All checks passed')
  })

  it('fails when a page outside dist that the manifest names is missing', () => {
    const manifest = {
      ...MANIFEST,
      ui: {
        ...MANIFEST.ui,
        trayPopup: { entryPoint: 'ui/card.html' }
      }
    }
    const dir = writePlugin(manifest, { 'src/ui/card.html': '<!doctype html><html><body>old</body></html>\n' })

    const { status, output } = runValidate(dir)

    expect(status).toBe(1)
    expect(output).toContain('Tray popup entry point not found: ui/card.html')
    expect(output).not.toContain('All checks passed')
  })
})
