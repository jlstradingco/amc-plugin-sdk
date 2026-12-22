import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { copyNonTsFiles } from '../lib/project.js'
import { compilePlugin } from '../lib/compile.js'

let root: string
let srcUi: string
let destUi: string
let outside: string

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-build-links-'))
  srcUi = path.join(root, 'src', 'ui')
  destUi = path.join(root, 'dist', 'ui')
  outside = path.join(root, 'outside')
  fs.mkdirSync(srcUi, { recursive: true })
  fs.mkdirSync(outside, { recursive: true })
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('build non-TypeScript file copying', () => {
  it('stops on a link to a file instead of copying the linked target', () => {
    if (process.platform === 'win32') return
    writeFile(path.join(srcUi, 'index.html'), '<html></html>')
    const secret = path.join(outside, 'secret.txt')
    writeFile(secret, 'private')
    fs.symlinkSync(secret, path.join(srcUi, 'leak.txt'), 'file')

    expect(() => copyNonTsFiles(srcUi, destUi)).toThrow('leak.txt')
    expect(fs.existsSync(path.join(destUi, 'leak.txt'))).toBe(false)
  })

  it('stops on a link to a folder', () => {
    if (process.platform === 'win32') return
    writeFile(path.join(outside, 'nested.txt'), 'private')
    fs.symlinkSync(outside, path.join(srcUi, 'linked'), 'dir')

    expect(() => copyNonTsFiles(srcUi, destUi)).toThrow(/Cannot copy link.*linked/)
    expect(fs.existsSync(path.join(destUi, 'linked'))).toBe(false)
  })

  it('stops the plugin build when src/ui holds a link', () => {
    if (process.platform === 'win32') return
    writeFile(path.join(srcUi, 'index.html'), '<html></html>')
    writeFile(path.join(root, 'dist', 'ui', 'index.html'), '<script src="plugin.js"></script>')
    const secret = path.join(outside, 'secret.ts')
    writeFile(secret, 'const secret = 1')
    fs.symlinkSync(secret, path.join(srcUi, 'leak.txt'), 'file')

    expect(() => compilePlugin(root, () => undefined)).toThrow('leak.txt')
  })
})
