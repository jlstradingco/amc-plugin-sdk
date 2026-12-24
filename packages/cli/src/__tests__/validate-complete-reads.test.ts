import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')

function manifestWith(completeReads: unknown) {
  return {
    plugin: {
      id: 'biz-reads',
      name: 'Reads',
      version: '1.0.0',
      author: 'Fixture Author',
      description: 'A business module for completeReads validate checks',
      icon: 'puzzle',
      category: 'other',
      license: { type: 'free' },
    },
    sdkVersion: '4.0.0',
    settings: [],
    storage: { collections: {} },
    ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Reads', icon: 'puzzle' } },
    business: {
      schema: 1,
      namespace: 'reads',
      requires: { item: '1' },
      requests: { read: ['purchase.order'] },
      types: {
        source: { kind: 'master', version: '1' },
        derived: {
          kind: 'document',
          version: '1',
          commitment: ['draft', 'issued'],
          completeReads,
        },
      },
      commands: { 'reads.build': { version: '1', risk: 'reversible' } },
    },
  }
}

let dirs: string[] = []

afterEach(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  dirs = []
})

function writePlugin(manifest: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-validate-complete-reads-'))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  fs.mkdirSync(path.join(dir, 'ui'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ui', 'index.html'), '<!doctype html><html><body>hi</body></html>\n')
  return dir
}

function runValidate(cwd: string): { status: number | null; output: string } {
  const run = spawnSync(process.execPath, [CLI_ENTRY, 'validate'], { cwd, encoding: 'utf-8' })
  return { status: run.status, output: `${run.stdout}\n${run.stderr}` }
}

describe('omniscio-plugin validate checks completeReads through the SDK', () => {
  it('passes a valid business manifest', () => {
    const dir = writePlugin(
      manifestWith({ command: 'reads.build', types: ['source', 'purchase.order'] })
    )
    const { status, output } = runValidate(dir)
    expect(status).toBe(0)
    expect(output).toContain('All checks passed')
  })

  it.each([
    [
      { command: 'reads.other', types: ['source'] },
      'type "reads.derived" completeReads names command "reads.other", which the manifest does not declare',
    ],
    [
      { command: 'reads.build', types: ['other.thing'] },
      'type "reads.derived" completeReads names "other.thing", which is neither a declared type, a requested type nor a required contract',
    ],
  ])('fails a manifest whose completeReads is %j', (completeReads, message) => {
    const dir = writePlugin(manifestWith(completeReads))
    const { status, output } = runValidate(dir)
    expect(status).toBe(1)
    expect(output).toContain(message)
    expect(output).not.toContain('All checks passed')
  })
})
