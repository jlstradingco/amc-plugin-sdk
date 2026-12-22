import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { copyPluginToDir, installPluginToApp } from '../lib/install.js'

let root: string
let projectDir: string
let destDir: string
let pluginsDir: string

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function writeManifest(manifest: unknown): void {
  writeFile(path.join(projectDir, 'manifest.json'), JSON.stringify(manifest))
}

function writeSavedData(): void {
  writeFile(path.join(destDir, 'data', 'state.json'), '{"keep":true}')
  writeFile(path.join(destDir, 'manifest.json'), 'old-manifest')
}

function seedSiblingPlugin(): string {
  const keep = path.join(pluginsDir, 'other-plugin', 'keep.txt')
  writeFile(keep, 'sibling-plugin')
  return keep
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-install-safety-'))
  projectDir = path.join(root, 'workspace', 'plugin')
  pluginsDir = path.join(root, 'plugins')
  destDir = path.join(pluginsDir, 'my-plugin')
  fs.mkdirSync(projectDir, { recursive: true })
  fs.mkdirSync(pluginsDir, { recursive: true })
  writeSavedData()
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('copyPluginToDir path safety', () => {
  it('refuses a manifest path that climbs out before touching the plugins folder or saved data', () => {
    writeManifest({ ui: { entryPoint: '../x' } })
    const sibling = seedSiblingPlugin()

    expect(() => copyPluginToDir(projectDir, { ui: { entryPoint: '../x' } }, destDir)).toThrow('../x')

    expect(fs.readFileSync(sibling, 'utf-8')).toBe('sibling-plugin')
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
    expect(fs.readFileSync(path.join(destDir, 'manifest.json'), 'utf-8')).toBe('old-manifest')
  })

  it('drops dot and empty segments so a ./ui entry installs only ui and keeps saved data', () => {
    writeManifest({ ui: { entryPoint: './ui/index.html' } })
    writeFile(path.join(projectDir, 'ui', 'index.html'), '<html>v2</html>')
    writeFile(path.join(projectDir, 'private.env'), 'SECRET=1')
    writeFile(path.join(destDir, 'ui', 'stale.js'), 'stale')

    const entries = copyPluginToDir(projectDir, { ui: { entryPoint: './ui/index.html' } }, destDir)

    expect(entries).toEqual(['ui'])
    expect(fs.readFileSync(path.join(destDir, 'ui', 'index.html'), 'utf-8')).toBe('<html>v2</html>')
    expect(fs.existsSync(path.join(destDir, 'ui', 'stale.js'))).toBe(false)
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
    expect(fs.existsSync(path.join(destDir, 'private.env'))).toBe(false)
  })

  it('refuses absolute paths, drive paths and UNC paths before deleting anything', () => {
    const badPaths = ['/etc/passwd', 'C:\\Users\\evil\\index.html', '\\\\server\\share\\index.html']
    for (const bad of badPaths) {
      writeManifest({ ui: { entryPoint: bad } })
      expect(() => copyPluginToDir(projectDir, { ui: { entryPoint: bad } }, destDir)).toThrow(bad)
      expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
    }
  })

  it('refuses a path that climbs out after a first folder', () => {
    writeManifest({ ui: { entryPoint: 'ui/../../secret.txt' } })
    writeFile(path.join(projectDir, 'ui', 'index.html'), '<html></html>')

    expect(() => copyPluginToDir(projectDir, { ui: { entryPoint: 'ui/../../secret.txt' } }, destDir)).toThrow(
      'ui/../../secret.txt'
    )
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
  })

  it('refuses a link in the source plugin before copying', () => {
    if (process.platform === 'win32') return
    writeManifest({ ui: { entryPoint: 'ui/index.html' } })
    writeFile(path.join(projectDir, 'ui', 'index.html'), '<html></html>')
    const secret = path.join(root, 'outside', 'secret.txt')
    writeFile(secret, 'private')
    fs.symlinkSync(secret, path.join(projectDir, 'ui', 'leak.txt'), 'file')

    expect(() => copyPluginToDir(projectDir, { ui: { entryPoint: 'ui/index.html' } }, destDir)).toThrow('leak.txt')
    expect(fs.existsSync(path.join(destDir, 'ui', 'leak.txt'))).toBe(false)
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
  })

  it('refuses a link in the destination before overwriting the linked file', () => {
    if (process.platform === 'win32') return
    writeManifest({ ui: { entryPoint: 'index.html' } })
    writeFile(path.join(projectDir, 'index.html'), '<html>source</html>')
    const outside = path.join(root, 'outside', 'target.txt')
    writeFile(outside, 'keep')
    fs.symlinkSync(outside, path.join(destDir, 'index.html'), 'file')

    expect(() => copyPluginToDir(projectDir, { ui: { entryPoint: 'index.html' } }, destDir)).toThrow('index.html')
    expect(fs.readFileSync(outside, 'utf-8')).toBe('keep')
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
  })

  it.each(['data', 'Data', 'data.', 'data ', '.amc-install'])(
    'refuses reserved entry %s and keeps saved data',
    (name) => {
      const manifest = { ui: { entryPoint: `${name}/index.html` } }
      writeManifest(manifest)
      writeFile(path.join(projectDir, name, 'index.html'), '<html></html>')

      expect(() => copyPluginToDir(projectDir, manifest, destDir)).toThrow(name)
      expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
      expect(fs.existsSync(path.join(destDir, name, 'index.html'))).toBe(false)
    }
  )

  it('refuses a linked destination manifest before writing anything', () => {
    if (process.platform === 'win32') return
    const manifest = { ui: { entryPoint: 'ui/index.html' } }
    writeManifest(manifest)
    writeFile(path.join(projectDir, 'ui', 'index.html'), '<html></html>')
    const outside = path.join(root, 'outside', 'target-manifest.json')
    writeFile(outside, 'keep')
    fs.rmSync(path.join(destDir, 'manifest.json'))
    fs.symlinkSync(outside, path.join(destDir, 'manifest.json'), 'file')

    expect(() => copyPluginToDir(projectDir, manifest, destDir)).toThrow('manifest.json')
    expect(fs.readFileSync(outside, 'utf-8')).toBe('keep')
    expect(fs.existsSync(path.join(destDir, 'ui'))).toBe(false)
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
  })

  it.each([
    ['././', '././ui/index.html', '././backend/index.js', '././assets/icon.png'],
    ['.//', './/ui/index.html', './/backend/index.js', './/assets/icon.png'],
    ['.\\', '.\\ui\\index.html', '.\\backend\\index.js', 'assets/icon.png'],
  ])('keeps only direct children for %s page, backend and icon paths', (_spelling, page, backend, icon) => {
    const manifest = { ui: { entryPoint: page }, backend: { entryPoint: backend }, plugin: { icon } }
    writeManifest(manifest)
    writeFile(path.join(projectDir, 'ui', 'index.html'), '<html></html>')
    writeFile(path.join(projectDir, 'backend', 'index.js'), 'export {}')
    writeFile(path.join(projectDir, 'assets', 'icon.png'), 'png')
    writeFile(path.join(projectDir, 'private.txt'), 'secret')

    const entries = copyPluginToDir(projectDir, manifest, destDir).sort()

    expect(entries).toEqual(['assets', 'backend', 'ui'])
    expect(fs.existsSync(path.join(destDir, 'private.txt'))).toBe(false)
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
  })

  it('drops a bare dot instead of selecting the project folder', () => {
    const manifest = { ui: { entryPoint: '.' } }
    writeManifest(manifest)
    writeFile(path.join(projectDir, 'private.txt'), 'secret')

    const entries = copyPluginToDir(projectDir, manifest, destDir)

    expect(entries).toEqual([])
    expect(fs.existsSync(path.join(destDir, 'private.txt'))).toBe(false)
    expect(fs.readFileSync(path.join(destDir, 'data', 'state.json'), 'utf-8')).toBe('{"keep":true}')
  })

  it('refuses a plugin id that is not a single folder name', async () => {
    writeManifest({ ui: { entryPoint: 'ui/index.html' } })
    writeFile(path.join(projectDir, 'ui', 'index.html'), '<html></html>')
    let asked = false
    const fetchImpl = (async () => {
      asked = true
      return new Response(JSON.stringify({ ok: true, data: { path: path.join(root, 'profile') } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch

    await expect(
      installPluginToApp(projectDir, { ui: { entryPoint: 'ui/index.html' } }, '../escape', {
        token: 'cli-token',
        port: 19531,
        fetchImpl,
      })
    ).rejects.toThrow('../escape')
    expect(asked).toBe(false)
  })
})
