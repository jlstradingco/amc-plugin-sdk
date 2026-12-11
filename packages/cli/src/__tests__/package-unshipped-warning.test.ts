import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { readPackageFiles } from '../lib/package-selection.js'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')
const PACKAGE_NAME = 'unshipped-warning-fixture-1.0.0.amcplugin'

const MANIFEST = {
  plugin: {
    id: 'unshipped-warning-fixture',
    name: 'Unshipped Warning Fixture',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A flat plugin with a folder no manifest key names',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' },
  },
  sdkVersion: '3.6.0',
  settings: [],
  storage: { collections: {} },
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Unshipped Warning Fixture', icon: 'puzzle' } },
}

const FIXTURE_FILES: Record<string, string> = {
  'package.json': '{ "name": "unshipped-warning-fixture", "version": "1.0.0", "private": true }\n',
  'ui/index.html': '<!doctype html>\n<html><body><p>Hello.</p></body></html>\n',
  'locales/en.json': '{ "hello": "Hello" }\n',
}

function writePluginDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-unshipped-'))
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(MANIFEST, null, 2))
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true })
    fs.writeFileSync(path.join(dir, relative), content)
  }
  return dir
}

describe('packaging a plugin with an unreferenced top-level folder', () => {
  it('warns naming the folder, instead of dropping it in silence, and still packages', () => {
    const dir = writePluginDir(FIXTURE_FILES)
    try {
      const run = spawnSync(process.execPath, [CLI_ENTRY, 'package'], { cwd: dir, encoding: 'utf-8' })
      expect(run.status).toBe(0)
      expect(run.stderr).toContain('locales is not in the package')
      expect(run.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
      const archive = readPackageFiles(path.join(dir, PACKAGE_NAME))
      expect(archive?.names).not.toContain('locales/en.json')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
