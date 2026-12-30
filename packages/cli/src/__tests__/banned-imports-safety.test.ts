import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { findBannedImports, scanBannedImports } from '../lib/banned-imports.js'

const HARMLESS_CASES: ReadonlyArray<readonly [string, string]> = [
  ['named call with electron as its only argument', 'notify("electron")'],
  ['named call with worker_threads as its only argument', 'console.log("worker_threads")'],
  ['single-quoted named call', "notify('electron')"],
  ['console.warn with child_process', 'console.warn("child_process")'],
  ['line comment holding a require', '// require("child_process")'],
  ['block comment holding a dynamic import', '/* await import("electron") */'],
  ['single-quoted string holding a require', "const text = 'require(\"child_process\")'"],
  ['double-quoted string holding an import', 'const text = "import(\\"electron\\")"'],
  ['template text mentioning import of fs', 'const text = `import("fs")`'],
  ['template text mentioning require of electron', 'const text = `require("electron")`'],
  ['template text with notify', 'const text = `notify("electron")`'],
  ['regex literal holding require', 'const pattern = /require\\("electron"\\)/'],
  ['array of module names', 'const names = ["electron", "worker_threads"]'],
  ['object property holding a module name', 'const urls = { module: "better-sqlite3" }'],
  ['variable holding an electron name', 'const name = "electron"'],
  ['clean SDK import', 'import { x } from "@omniscio/plugin-sdk"'],
  ['clean electron-store package', 'import Store from "electron-store"'],
  ['clean child_process-promise package', 'import cp from "child_process-promise"'],
  ['log of electron-store', 'log("electron-store")'],
  ['minified promise package', 'Ye("child_process-promise")'],
  ['property call on an object', 'formatter.import("electron")'],
]

const BANNED_IMPORT_CASES: ReadonlyArray<readonly [string, string, string]> = [
  ['default import of electron', 'import x from "electron"', 'electron'],
  ['single-quoted default import', "import x from 'electron'", 'electron'],
  ['side-effect import of electron', 'import "electron"', 'electron'],
  ['single-quoted side-effect import', "import 'electron'", 'electron'],
  ['export from child_process', 'export * from "child_process"', 'child_process'],
  ['named re-export from node child_process', 'export { spawn } from "node:child_process"', 'node:child_process'],
  ['require child_process', 'require("child_process")', 'child_process'],
  ['single-quoted require worker_threads', "require('worker_threads')", 'worker_threads'],
  ['require node:worker_threads', 'require("node:worker_threads")', 'node:worker_threads'],
  ['require better-sqlite3', "require('better-sqlite3')", 'better-sqlite3'],
  ['dynamic import electron', 'await import("electron")', 'electron'],
  ['dynamic import node:child_process', "await import('node:child_process')", 'node:child_process'],
  ['import node:worker_threads', 'import x from "node:worker_threads"', 'node:worker_threads'],
  ['import node:child_process', 'import { execFile } from "node:child_process"', 'node:child_process'],
  ['side-effect import node:child_process', 'import "node:child_process"', 'node:child_process'],
  ['export from node:worker_threads', 'export * from "node:worker_threads"', 'node:worker_threads'],
  ['dynamic import node:worker_threads', "await import('node:worker_threads')", 'node:worker_threads'],
  ['require with spaces', 'require ( "child_process" )', 'child_process'],
  ['require with comment', 'require(/* load */ "electron")', 'electron'],
  ['import with comment', 'import/* load */x from "electron"', 'electron'],
  ['multiline require', 'const cp = require(\n  "child_process"\n)', 'child_process'],
  ['multiline dynamic import', 'const cp = await import(\n  "electron"\n)', 'electron'],
  ['minified mangled require', 'const r=Ye("child_process")', 'child_process'],
  ['minified sequence require', 'const e=(0,Ye)("electron")', 'electron'],
  ['minified esbuild require', 'var d=__require("child_process")', 'child_process'],
  ['minified static import', 'import{spawn}from"node:child_process"', 'node:child_process'],
  ['minified default import', 'import e from"worker_threads"', 'worker_threads'],
  ['minified side-effect import', 'import"electron"', 'electron'],
  ['minified re-export', 'export{Worker}from"worker_threads"', 'worker_threads'],
  ['minified star import', 'import*as n from"better-sqlite3"', 'better-sqlite3'],
]

const HOST_RUNTIME_RESTRICTED = new Set([
  'child_process',
  'node:child_process',
  'worker_threads',
  'node:worker_threads',
  'better-sqlite3',
  'electron',
])

describe('banned import safety and host parity', () => {
  it.each(HARMLESS_CASES)('does not flag harmless code: %s', (_label, source) => {
    expect(findBannedImports(source)).toEqual([])
  })

  it.each(BANNED_IMPORT_CASES)('still flags banned import: %s', (_label, source, expectedModule) => {
    expect(findBannedImports(source)).toEqual([expectedModule])
  })

  it('covers every module the host blocks or withholds', () => {
    for (const source of [
      'require("child_process")',
      'require("node:child_process")',
      'require("worker_threads")',
      'require("node:worker_threads")',
      'require("better-sqlite3")',
      'require("electron")',
    ]) {
      const [hit] = findBannedImports(source)
      expect(HOST_RUNTIME_RESTRICTED.has(hit)).toBe(true)
    }
  })

  it('reports each module once in banned-list order', () => {
    const source = [
      `import { execFile } from 'node:child_process'`,
      `const { spawn } = require('child_process')`,
      `import Database from 'better-sqlite3'`,
      `import 'electron'`,
    ].join('\n')
    expect(findBannedImports(source)).toEqual(['electron', 'better-sqlite3', 'child_process', 'node:child_process'])
  })

  it('finds a banned import inside nested template expressions', () => {
    const source = 'const value = `outer ${`inner ${require("electron")}`}`'
    expect(findBannedImports(source)).toEqual(['electron'])
  })

  it('scans a template expression with 200,000 tokens without overflowing the stack', () => {
    const source = '`${' + 'a '.repeat(200_000) + '}`'
    expect(findBannedImports(source)).toEqual([])
  })

  it('scans a file with 5,000 backticks without overflowing the stack', () => {
    expect(findBannedImports('`${'.repeat(5_000))).toEqual([])
  })

  it('keeps comments, template text and benign strings clean through a directory scan', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banned-safety-'))
    try {
      fs.writeFileSync(
        path.join(dir, 'backend.js'),
        [
          '// require("child_process")',
          '/* import("electron") */',
          'const note = `import("node:child_process")`',
          'notify("electron")',
          'console.log("worker_threads")',
          'import { PluginActivate } from "@omniscio/plugin-sdk"',
        ].join('\n')
      )
      expect(scanBannedImports(dir)).toEqual([])
      fs.writeFileSync(path.join(dir, 'bad.mjs'), 'const cp = await import("node:child_process")')
      const hits = scanBannedImports(dir)
      expect(hits).toHaveLength(1)
      expect(hits[0]).toContain('bad.mjs')
      expect(hits[0]).toContain('node:child_process')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
