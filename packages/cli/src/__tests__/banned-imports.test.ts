import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { findBannedImports, scanBannedImports, scannableFiles } from '../lib/banned-imports.js'

describe('findBannedImports', () => {
  it.each([
    [`const e = require('electron')`, 'electron'],
    [`import Database from 'better-sqlite3'`, 'better-sqlite3'],
    [`export { Worker } from 'worker_threads'`, 'worker_threads'],
    [`import 'electron'`, 'electron'],
    [`await import('electron')`, 'electron'],
    [`import { Worker } from 'node:worker_threads'`, 'node:worker_threads'],
    [`import { spawn } from 'node:child_process'`, 'node:child_process'],
    [`import { execFile } from 'child_process'`, 'child_process'],
    [`const { spawn } = require('child_process')`, 'child_process'],
    [`import 'node:child_process'`, 'node:child_process'],
    [`await import('node:child_process')`, 'node:child_process'],
    ['const r=Ye("child_process")', 'child_process'],
    ['const e=(0,Ye)("electron")', 'electron'],
    ['var d=__require("child_process")', 'child_process'],
    ['import{spawn}from"node:child_process"', 'node:child_process'],
    ['import e from"worker_threads"', 'worker_threads'],
    ['import"electron"', 'electron'],
    ['export{Worker}from"worker_threads"', 'worker_threads'],
    ['import*as n from"better-sqlite3"', 'better-sqlite3'],
  ])('flags %s as a banned import', (source, expectedModule) => {
    expect(findBannedImports(source)).toEqual([expectedModule])
  })

  it('reports the two child_process spellings as distinct modules, each once', () => {
    const src = [
      `const { spawn } = require('child_process')`,
      `import { execFile } from 'node:child_process'`,
    ].join('\n')
    expect(findBannedImports(src).sort()).toEqual(['child_process', 'node:child_process'])
  })

  it('does not false-match child_process-promise, a real npm package', () => {
    expect(findBannedImports(`import cp from 'child_process-promise'`)).toEqual([])
  })

  it('does not flag benign SDK / third-party imports', () => {
    const clean = [
      `import { PluginActivate } from '@omniscio/plugin-sdk'`,
      `const lodash = require('lodash')`,
      `import fetch from 'node-fetch'`,
    ].join('\n')
    expect(findBannedImports(clean)).toEqual([])
  })

  it('does not false-match a substring in an unrelated module name', () => {
    expect(findBannedImports(`import Store from 'electron-store'`)).toEqual([])
  })

  it('does not flag a minified line that only mentions a banned name', () => {
    const clean = [
      'Ye("child_process-promise")',
      'log("electron-store")',
      'const n=["electron"]',
      'var m="child_process"',
      'import{a}from"@omniscio/plugin-sdk"',
    ].join('\n')
    expect(findBannedImports(clean)).toEqual([])
  })

  it('reports each distinct banned module once', () => {
    const src = [
      `const e = require('electron')`,
      `import Database from 'better-sqlite3'`,
      `import { Worker } from 'worker_threads'`,
    ].join('\n')
    expect(findBannedImports(src).sort()).toEqual(['better-sqlite3', 'electron', 'worker_threads'])
  })
})

describe('scanBannedImports', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banned-scan-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('returns nothing for a clean tree', () => {
    fs.writeFileSync(path.join(dir, 'index.js'), `import { thing } from '@omniscio/plugin-sdk'`)
    expect(scanBannedImports(dir)).toEqual([])
  })

  it('finds banned imports in nested .js files and names the file + module', () => {
    const nested = path.join(dir, 'backend')
    fs.mkdirSync(nested)
    const offending = path.join(nested, 'db.js')
    fs.writeFileSync(offending, `import Database from 'better-sqlite3'`)
    const hits = scanBannedImports(dir)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('better-sqlite3')
    expect(hits[0]).toContain(offending)
  })

  it('ignores non-.js files (source .ts is compiled away before shipping)', () => {
    fs.writeFileSync(path.join(dir, 'notes.ts'), `import x from 'electron'`)
    expect(scanBannedImports(dir)).toEqual([])
  })

  it('scans .mjs and .cjs files, which are the same runtime code as .js', () => {
    fs.writeFileSync(path.join(dir, 'a.mjs'), `import { spawn } from 'node:child_process'`)
    fs.writeFileSync(path.join(dir, 'b.cjs'), `const e = require('electron')`)
    const hits = scanBannedImports(dir).sort()
    expect(hits).toHaveLength(2)
    expect(hits[0]).toContain('a.mjs')
    expect(hits[1]).toContain('b.cjs')
  })

  it('scans a single FILE target directly, not only directories', () => {
    const file = path.join(dir, 'server.js')
    fs.writeFileSync(file, `const cp = require('child_process')`)
    const hits = scanBannedImports(file)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain(file)
    expect(hits[0]).toContain('child_process')
  })

  it('ignores a single file target that is not JavaScript', () => {
    const file = path.join(dir, 'notes.txt')
    fs.writeFileSync(file, `require('child_process')`)
    expect(scanBannedImports(file)).toEqual([])
  })

  it('reads only files whose extension is .js, .mjs or .cjs — not x.njs, nor a file merely named xjs', () => {
    for (const name of ['a.js', 'b.mjs', 'c.cjs', 'x.njs', 'xjs']) {
      fs.writeFileSync(path.join(dir, name), `const e = require('electron')`)
    }
    expect(scannableFiles(dir).map((file) => path.basename(file)).sort()).toEqual(['a.js', 'b.mjs', 'c.cjs'])
    expect(scanBannedImports(dir)).toHaveLength(3)
    expect(scanBannedImports(path.join(dir, 'x.njs'))).toEqual([])
    expect(scanBannedImports(path.join(dir, 'xjs'))).toEqual([])
  })

  it('scans a missing directory to an empty result', () => {
    expect(scanBannedImports(path.join(dir, 'does-not-exist'))).toEqual([])
  })

  it('names the file and the module for a nested child_process import', () => {
    const nested = path.join(dir, 'backend', 'gh')
    fs.mkdirSync(nested, { recursive: true })
    const offending = path.join(nested, 'gh-run.js')
    fs.writeFileSync(offending, `import { spawn } from 'node:child_process'\nexport const x = 1\n`)
    const hits = scanBannedImports(dir)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('node:child_process')
    expect(hits[0]).toContain(offending)
  })
})
