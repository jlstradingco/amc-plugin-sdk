import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { readPackageFiles } from '../lib/package-selection.js'
import { scanBannedImports } from '../lib/banned-imports.js'
import { resolveBannedScanDirs } from '../lib/project.js'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')
const PACKAGE_NAME = 'ts-page-fixture-1.0.0.amcplugin'

const MANIFEST = {
  plugin: {
    id: 'ts-page-fixture',
    name: 'TS Page Fixture',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A TypeScript plugin whose page lives outside the build output',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' },
  },
  sdkVersion: '3.6.0',
  permissions: ['storage'],
  settings: [],
  storage: { collections: {} },
  migrations: [],
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'TS Page Fixture', icon: 'puzzle' } },
  backend: { entryPoint: 'dist/backend/index.js' },
}

const FIXTURE_FILES: Record<string, string> = {
  'package.json': '{ "name": "ts-page-fixture", "version": "1.0.0", "private": true }\n',
  'tsconfig.json': '{ "compilerOptions": { "outDir": "dist" }, "include": ["src"] }\n',
  'ui/index.html':
    '<!doctype html>\n<html><body><p>A page the build never touches.</p></body></html>\n',
  'ui/panel.css': 'body { margin: 0; }\n',
  'dist/backend/index.js': 'export default function activate() {}\n',
}

function writePluginDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-package-'))
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(MANIFEST, null, 2))
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true })
    fs.writeFileSync(path.join(dir, relative), content)
  }
  return dir
}

function packagePlugin(dir: string, args: string[] = []) {
  return spawnSync(process.execPath, [CLI_ENTRY, 'package', ...args], { cwd: dir, encoding: 'utf-8' })
}

function withoutFile(relative: string): Record<string, string> {
  const files: Record<string, string> = { ...FIXTURE_FILES }
  delete files[relative]
  return files
}

describe('packaging a TypeScript plugin whose pages live outside dist/', () => {
  it('ships the manifest page folder next to the build output', () => {
    const dir = writePluginDir(FIXTURE_FILES)
    try {
      const run = packagePlugin(dir)
      expect(run.status).toBe(0)
      expect(run.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
      const archive = readPackageFiles(path.join(dir, PACKAGE_NAME))
      expect(archive?.names).toEqual(
        expect.arrayContaining([
          'manifest.json',
          'ui/index.html',
          'ui/panel.css',
          'dist/backend/index.js',
        ])
      )
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('warns, but packages, when the manifest page is missing unless --strict is passed', () => {
    const dir = writePluginDir(withoutFile('ui/index.html'))
    try {
      const warned = packagePlugin(dir)
      expect(warned.status).toBe(0)
      expect(warned.stderr).toContain(
        'manifest.json declares ui entry point ui/index.html, but it is not in the package'
      )
      expect(warned.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
      const strict = packagePlugin(dir, ['--strict'])
      expect(strict.status).toBe(1)
      expect(strict.stderr).toContain(
        'manifest.json declares ui entry point ui/index.html, but it is not in the package'
      )
      expect(strict.stdout).not.toContain('Packaged:')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('scans the page folder it ships for banned imports, not only dist/', () => {
    const files = {
      ...FIXTURE_FILES,
      'ui/panel.js': "import { exec } from 'node:child_process'\n",
    }
    const dir = writePluginDir(files)
    try {
      const banned = resolveBannedScanDirs(dir, MANIFEST).flatMap((target) =>
        scanBannedImports(target)
      )
      const lines = banned.join('\n')
      expect(lines).toContain('ui/panel.js')
      expect(lines).toContain('child_process')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('warns, but packages, when the manifest page folder is absent unless --strict is passed', () => {
    const files = withoutFile('ui/index.html')
    delete files['ui/panel.css']
    const dir = writePluginDir(files)
    try {
      const warned = packagePlugin(dir)
      expect(warned.status).toBe(0)
      expect(warned.stderr).toContain(
        'manifest.json declares ui entry point ui/index.html, but it is not in the package'
      )
      expect(warned.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
      const strict = packagePlugin(dir, ['--strict'])
      expect(strict.status).toBe(1)
      expect(strict.stderr).toContain(
        'manifest.json declares ui entry point ui/index.html, but it is not in the package'
      )
      expect(strict.stdout).not.toContain('Packaged:')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
