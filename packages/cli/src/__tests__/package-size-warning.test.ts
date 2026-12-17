import { afterEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { MARKETPLACE_LIMITS } from '@omniscio/plugin-sdk'
import { readPackageFiles } from '../lib/package-selection.js'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')
const PACKAGE_NAME = 'size-warning-fixture-1.0.0.amcplugin'

const MANIFEST = {
  plugin: {
    id: 'size-warning-fixture',
    name: 'Size Warning Fixture',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A flat plugin used to check the package size warning',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' },
  },
  sdkVersion: '3.6.0',
  settings: [],
  storage: { collections: {} },
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Size Warning Fixture', icon: 'puzzle' } },
}

const BASE_FILES: Record<string, string | Buffer> = {
  'package.json': '{ "name": "size-warning-fixture", "version": "1.0.0", "private": true }\n',
  'ui/index.html': '<!doctype html>\n<html><body><p>Hello.</p></body></html>\n',
}

const fixtureDirs: string[] = []

function packagePlugin(extraFiles: Record<string, string | Buffer>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-size-warning-'))
  fixtureDirs.push(dir)
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(MANIFEST, null, 2))
  for (const [relative, content] of Object.entries({ ...BASE_FILES, ...extraFiles })) {
    fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true })
    fs.writeFileSync(path.join(dir, relative), content)
  }
  const run = spawnSync(process.execPath, [CLI_ENTRY, 'package'], {
    cwd: dir,
    encoding: 'utf-8',
    windowsHide: true
  })
  return { dir, run }
}

afterEach(() => {
  for (const dir of fixtureDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('packaging a plugin against the marketplace size limits', () => {
  it('warns about an unpacked file over the per-file limit even though the archive is tiny, and still packages', () => {
    const { dir, run } = packagePlugin({ 'ui/big.bin': Buffer.alloc(MARKETPLACE_LIMITS.maxFileBytes + 1) })
    const archivePath = path.join(dir, PACKAGE_NAME)
    expect(run.status).toBe(0)
    expect(run.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
    expect(readPackageFiles(archivePath)?.names).toContain('ui/big.bin')
    expect(fs.statSync(archivePath).size).toBeLessThan(MARKETPLACE_LIMITS.maxFileBytes)
    expect(run.stderr).toContain('Package size: Over the marketplace limits')
    expect(run.stderr).toContain('ui/big.bin')
  })

  it('stays silent about size for a package inside the limits', () => {
    const { run } = packagePlugin({})
    expect(run.status).toBe(0)
    expect(run.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
    expect(run.stderr).not.toContain('Package size')
  })
})
