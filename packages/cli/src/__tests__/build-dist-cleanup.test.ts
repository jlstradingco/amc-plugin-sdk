import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { compilePlugin } from '../lib/compile.js'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')

let dir: string
let outside: string | null = null

function write(label: string, rel: string, content: string): void {
  const file = path.join(label, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function writeStagedOutput(cwd: string, outDir?: string): void {
  const target = outDir ?? path.join(cwd, 'dist')
  fs.mkdirSync(path.join(target, 'backend'), { recursive: true })
  fs.writeFileSync(path.join(target, 'backend', 'index.js'), 'export default function activate() { return {} }\n')
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-build-clean-'))
  write(dir, 'src/ui/index.html', '<!doctype html><html><body>hi</body></html>\n')
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
  if (outside) {
    fs.rmSync(outside, { recursive: true, force: true })
    outside = null
  }
})

describe('build output cleanup', () => {
  it('removes outputs from the previous build that the new build did not produce', () => {
    write(dir, 'dist/old/removed.js', 'export const stale = 1\n')
    write(dir, 'dist/ui/removed.js', 'stale\n')

    compilePlugin(dir, writeStagedOutput)

    expect(fs.existsSync(path.join(dir, 'dist', 'old', 'removed.js'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'dist', 'ui', 'removed.js'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'dist', 'ui', 'index.html'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'dist', 'backend', 'index.js'))).toBe(true)
  })

  it('keeps .amcplugin files that were in dist', () => {
    write(dir, 'dist/demo-1.0.0.amcplugin', 'zip bytes')
    write(dir, 'dist/nested/other.amcplugin', 'nested zip')
    write(dir, 'dist/old.js', 'stale\n')

    compilePlugin(dir, writeStagedOutput)

    expect(fs.readFileSync(path.join(dir, 'dist', 'demo-1.0.0.amcplugin'), 'utf-8')).toBe('zip bytes')
    expect(fs.readFileSync(path.join(dir, 'dist', 'nested', 'other.amcplugin'), 'utf-8')).toBe('nested zip')
    expect(fs.existsSync(path.join(dir, 'dist', 'old.js'))).toBe(false)
  })

  it('leaves the previous dist intact when the build fails', () => {
    write(dir, 'dist/keep.js', 'good build\n')
    const failing = (cwd: string, outDir?: string): void => {
      const target = outDir ?? path.join(cwd, 'dist')
      fs.mkdirSync(target, { recursive: true })
      fs.writeFileSync(path.join(target, 'partial.js'), 'partial\n')
      throw new Error('compile exploded')
    }

    expect(() => compilePlugin(dir, failing)).toThrow(/compile exploded/)

    expect(fs.readFileSync(path.join(dir, 'dist', 'keep.js'), 'utf-8')).toBe('good build\n')
    expect(fs.existsSync(path.join(dir, 'dist', 'partial.js'))).toBe(false)
    expect(fs.readdirSync(dir).filter((name) => name.startsWith('.omniscio-build-'))).toEqual([])
  })

  it('leaves no dist or staging folder when a first build fails', () => {
    const failing = (cwd: string, outDir?: string): void => {
      fs.mkdirSync(outDir ?? path.join(cwd, 'dist'), { recursive: true })
      throw new Error('compile exploded')
    }

    expect(() => compilePlugin(dir, failing)).toThrow(/compile exploded/)

    expect(fs.existsSync(path.join(dir, 'dist'))).toBe(false)
    expect(fs.readdirSync(dir).filter((name) => name.startsWith('.omniscio-build-'))).toEqual([])
  })

  it('never removes a dist that is a link to a folder outside the plugin', () => {
    if (process.platform === 'win32') return
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-build-outside-'))
    write(outside, 'marker.js', 'outside data\n')
    write(outside, 'ui/old.js', 'outside output\n')
    fs.symlinkSync(outside, path.join(dir, 'dist'), 'dir')

    compilePlugin(dir, () => undefined)

    expect(fs.lstatSync(path.join(dir, 'dist')).isSymbolicLink()).toBe(true)
    expect(fs.readFileSync(path.join(outside, 'marker.js'), 'utf-8')).toBe('outside data\n')
    expect(fs.readFileSync(path.join(outside, 'ui', 'old.js'), 'utf-8')).toBe('outside output\n')
  })

  it('leaves a flat plugin folder alone', () => {
    const flat = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-flat-cleanup-'))
    try {
      write(flat, 'manifest.json', JSON.stringify({
        plugin: {
          id: 'flat-cleanup',
          name: 'Flat Cleanup',
          version: '1.0.0',
          author: 'Fixture Author',
          description: 'A flat plugin',
          icon: 'puzzle',
          category: 'other',
          license: { type: 'free' }
        },
        sdkVersion: '4.0.0',
        settings: [],
        storage: { collections: {} },
        ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Flat Cleanup', icon: 'puzzle' } }
      }))
      write(flat, 'ui/index.html', '<!doctype html><html><body>hi</body></html>\n')
      write(flat, 'dist/kept.txt', 'left alone\n')

      const run = spawnSync(process.execPath, [CLI_ENTRY, 'build'], { cwd: flat, encoding: 'utf-8' })

      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0)
      expect(fs.readFileSync(path.join(flat, 'dist', 'kept.txt'), 'utf-8')).toBe('left alone\n')
      expect(fs.readdirSync(flat).filter((name) => name.startsWith('.omniscio-build-'))).toEqual([])
    } finally {
      fs.rmSync(flat, { recursive: true, force: true })
    }
  })
})
