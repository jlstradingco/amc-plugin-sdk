import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')

function manifestWithCommand(fields: Record<string, unknown>) {
  return {
    plugin: {
      id: 'biz-reads',
      name: 'Reads',
      version: '1.0.0',
      author: 'Fixture Author',
      description: 'A business module for business command validate checks',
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
      commands: {
        'reads.build': { version: '1', risk: 'reversible', ...fields },
      },
    },
  }
}

function validCommandFields() {
  return {
    summary: 'Builds the reads',
    params: [
      { name: 'amount', kind: 'integer', required: true, note: 'Gross amount' },
      { name: 'label', kind: 'text', required: false },
    ],
  }
}

let dirs: string[] = []

afterEach(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  dirs = []
})

function writePlugin(manifest: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-validate-business-commands-'))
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

describe('omniscio-plugin validate checks business command summary and params through the SDK', () => {
  it('passes a valid business command with summary and params', () => {
    const dir = writePlugin(manifestWithCommand(validCommandFields()))
    const { status, output } = runValidate(dir)
    expect(status, output).toBe(0)
    expect(output).toContain('All checks passed')
  })

  it.each([
    [
      { summary: 'Builds', params: [{ name: 'amount', kind: 'blob', required: true }] },
      'business.commands.reads.build.params.0.kind:',
    ],
    [
      {
        summary: 'Builds',
        params: [{ name: 'amount', kind: 'integer', required: true, extra: true }],
      },
      'business.commands.reads.build.params.0:',
    ],
    [
      { summary: 'Builds', params: [{ key: 'amount', kind: 'text', required: true }] },
      'business.commands.reads.build.params.0.name:',
    ],
    [
      { summary: 'Builds', params: [{ name: 'amount', kind: 'number', required: true }] },
      'business.commands.reads.build.params.0.kind:',
    ],
  ])('fails a manifest whose business command is %j', (fields, message) => {
    const dir = writePlugin(manifestWithCommand(fields))
    const { status, output } = runValidate(dir)
    expect(status).toBe(1)
    expect(output).toContain(message)
    expect(output).not.toContain('All checks passed')
  })
})
