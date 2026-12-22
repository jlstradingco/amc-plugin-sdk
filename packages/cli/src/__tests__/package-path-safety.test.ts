import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { readPackageFiles } from '../lib/package-selection.js'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')
const PACKAGE_NAME = 'safe-plugin-1.0.0.amcplugin'

const MANIFEST = {
  plugin: {
    id: 'safe-plugin',
    name: 'Safe Plugin',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A flat plugin for path safety tests',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' },
  },
  sdkVersion: '3.6.0',
  permissions: ['storage'],
  settings: [],
  storage: { collections: {} },
  migrations: [],
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Safe Plugin', icon: 'puzzle' } },
}

function writePlugin(files: Record<string, string>, extraManifest: Record<string, unknown> = {}): {
  workspace: string
  pluginDir: string
} {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-package-safety-'))
  const pluginDir = path.join(workspace, 'plugin')
  fs.mkdirSync(pluginDir, { recursive: true })
  fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify({ ...MANIFEST, ...extraManifest }, null, 2))
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(pluginDir, relative)), { recursive: true })
    fs.writeFileSync(path.join(pluginDir, relative), content)
  }
  return { workspace, pluginDir }
}

function packagePlugin(pluginDir: string) {
  return spawnSync(process.execPath, [CLI_ENTRY, 'package'], {
    cwd: pluginDir,
    encoding: 'utf-8',
    timeout: 10_000
  })
}

describe('packaging path safety', () => {
  it('packages only the ui folder when the entry point starts with ./ and leaves private root files out', () => {
    const manifest = { ...MANIFEST, ui: { ...MANIFEST.ui, entryPoint: './ui/index.html' } }
    const { workspace, pluginDir } = writePlugin(
      {
        'ui/index.html': '<!doctype html><html><body>ok</body></html>\n',
        'private.txt': 'do not ship',
        '.env': 'TOKEN=secret',
      }
    )
    fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
    try {
      const run = packagePlugin(pluginDir)
      expect(run.status).toBe(0)
      expect(run.stdout).toContain(`Packaged: ${PACKAGE_NAME}`)
      const archive = readPackageFiles(path.join(pluginDir, PACKAGE_NAME))
      expect(archive?.names).toContain('ui/index.html')
      expect(archive?.names).not.toContain('private.txt')
      expect(archive?.names).not.toContain('.env')
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true })
    }
  })

  it('packages only direct children for ././ and .// page, backend and icon paths', () => {
    const manifest = {
      ...MANIFEST,
      plugin: { ...MANIFEST.plugin, icon: '././assets/icon.png' },
      ui: { ...MANIFEST.ui, entryPoint: '././ui/index.html' },
      backend: { entryPoint: './/backend/index.js' },
    }
    const { workspace, pluginDir } = writePlugin({
      'ui/index.html': '<!doctype html><html><body>ok</body></html>\n',
      'backend/index.js': 'export {}\n',
      'assets/icon.png': 'png',
      'private.txt': 'do not ship',
      '.env': 'TOKEN=secret',
    })
    fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
    try {
      const run = packagePlugin(pluginDir)
      expect(run.status).toBe(0)
      const archive = readPackageFiles(path.join(pluginDir, PACKAGE_NAME))
      expect(archive?.names).toEqual(
        expect.arrayContaining(['assets/icon.png', 'backend/index.js', 'ui/index.html'])
      )
      expect(archive?.names).not.toContain('private.txt')
      expect(archive?.names).not.toContain('.env')
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true })
    }
  })

  it('packages only the ui folder for a dot-backslash page path', () => {
    const manifest = { ...MANIFEST, ui: { ...MANIFEST.ui, entryPoint: '.\\ui\\index.html' } }
    const { workspace, pluginDir } = writePlugin({
      'ui/index.html': '<!doctype html><html><body>ok</body></html>\n',
      'private.txt': 'do not ship',
    })
    fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
    try {
      const run = packagePlugin(pluginDir)
      expect(run.status).toBe(0)
      const archive = readPackageFiles(path.join(pluginDir, PACKAGE_NAME))
      expect(archive?.names).toContain('ui/index.html')
      expect(archive?.names).not.toContain('private.txt')
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true })
    }
  })

  it('drops a bare dot entry point instead of packaging the whole project folder', () => {
    const manifest = { ...MANIFEST, ui: { ...MANIFEST.ui, entryPoint: '.' } }
    const { workspace, pluginDir } = writePlugin({
      'ui/index.html': '<!doctype html><html><body>ok</body></html>\n',
      'private.txt': 'do not ship',
      '.env': 'TOKEN=secret',
    })
    fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
    try {
      const run = packagePlugin(pluginDir)
      expect(run.status).toBe(0)
      const archive = readPackageFiles(path.join(pluginDir, PACKAGE_NAME))
      expect(archive?.names).toEqual(['manifest.json'])
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true })
    }
  })

  it('refuses a ../ entry point in an unchecked block with a plain message naming the value', () => {
    const { workspace, pluginDir } = writePlugin(
      { 'ui/index.html': '<!doctype html><html><body>ok</body></html>\n' },
      { extra: { entryPoint: '../x' } }
    )
    try {
      const run = packagePlugin(pluginDir)
      expect(run.status).toBe(1)
      expect(run.stderr).toContain('../x')
      expect(run.stderr).toContain('inside the plugin folder')
      expect(fs.existsSync(path.join(pluginDir, PACKAGE_NAME))).toBe(false)
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true })
    }
  })
})
