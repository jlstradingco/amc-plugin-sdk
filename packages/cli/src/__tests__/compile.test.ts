import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import * as vm from 'node:vm'
import { pathToFileURL } from 'node:url'
import { assertOnlyBuiltinImports, bundleUiScripts, compilePlugin, nonBuiltinImportsIn, planUiBundles } from '../lib/compile.js'
import { pageScriptsResult } from '../lib/page-scripts.js'

const PAGE = '<!DOCTYPE html><html><body><script src="plugin.js"></script></body></html>'
const ESBUILD_TEST_TIMEOUT_MS = 60_000

let dir: string

function write(rel: string, content: string): void {
  const file = path.join(dir, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function runAsPlainScript(rel: string): Record<string, unknown> {
  const body: Record<string, string> = {}
  const window = { Omniscio: { id: 'bridge' } }
  const document = { body: { setAttribute: (k: string, v: string) => { body[k] = v } } }
  vm.runInNewContext(fs.readFileSync(path.join(dir, rel), 'utf-8'), { window, document })
  return body
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-compile-'))
  write('src/ui/plugin.ts', [
    "import type { Omniscio } from '@omniscio/plugin-sdk/browser'",
    "import { greet } from './helper'",
    'const amc = (window as unknown as { Omniscio: Omniscio }).Omniscio',
    "document.body.setAttribute('data-greeting', greet((amc as unknown as { id: string }).id))",
    ''
  ].join('\n'))
  write('src/ui/helper.ts', 'export const greet = (who: string): string => `hello ${who}`\n')
  write('tsconfig.json', '{}')
  write('dist/ui/index.html', PAGE)
  write('dist/ui/plugin.js', "import { greet } from './helper';\nexport {};\n")
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('bundleUiScripts', { timeout: ESBUILD_TEST_TIMEOUT_MS }, () => {
  it('turns a two-file TypeScript UI into one script that runs as the page declares it', () => {
    const bundles = bundleUiScripts(dir)
    expect(bundles.map(b => path.relative(dir, b.outfile))).toEqual([path.join('dist', 'ui', 'plugin.js')])
    expect(runAsPlainScript('dist/ui/plugin.js')).toEqual({ 'data-greeting': 'hello bridge' })
    expect(pageScriptsResult(dir, { ui: { entryPoint: 'dist/ui/index.html' } }).status).toBe('pass')
  })

  it('bundles a script shared by two pages once', () => {
    write('dist/ui/widget.html', PAGE)
    expect(planUiBundles(dir)).toHaveLength(1)
  })

  it('leaves alone a page script with no source in src/ui and a module script', () => {
    write('dist/ui/index.html', '<script src="vendor.js"></script><script type="module" src="plugin.js"></script>')
    write('dist/ui/vendor.js', 'window.v = 1\n')
    expect(bundleUiScripts(dir)).toEqual([])
    expect(fs.readFileSync(path.join(dir, 'dist/ui/vendor.js'), 'utf-8')).toBe('window.v = 1\n')
  })

  it('ships a vendored plain-JS library byte for byte instead of rewrapping it', () => {
    const umd = "(function (root, factory) { if (typeof exports === 'object') module.exports = factory(); else root.Chart = factory() })(this, function () { return 1 })\n"
    write('src/ui/chart.umd.js', umd)
    write('dist/ui/chart.umd.js', umd)
    write('dist/ui/index.html', '<script src="chart.umd.js"></script><script src="plugin.js"></script>')
    expect(bundleUiScripts(dir).map(b => path.basename(b.outfile))).toEqual(['plugin.js'])
    expect(fs.readFileSync(path.join(dir, 'dist/ui/chart.umd.js'), 'utf-8')).toBe(umd)
  })

  it('maps a page in a subfolder to the matching source subfolder', () => {
    write('src/ui/settings/page.ts', "document.body.setAttribute('data-page', 'settings')\n")
    write('dist/ui/settings/index.html', '<script src="page.js"></script>')
    const outfiles = bundleUiScripts(dir).map(b => path.relative(dir, b.outfile)).sort()
    expect(outfiles).toEqual([path.join('dist', 'ui', 'plugin.js'), path.join('dist', 'ui', 'settings', 'page.js')])
    expect(runAsPlainScript('dist/ui/settings/page.js')).toEqual({ 'data-page': 'settings' })
  })

  it('throws when a UI import cannot be resolved, so build fails instead of shipping', () => {
    write('src/ui/plugin.ts', "import { gone } from './missing'\nconsole.log(gone)\n")
    expect(() => bundleUiScripts(dir)).toThrow(/missing/)
  })
})

describe('compilePlugin', { timeout: ESBUILD_TEST_TIMEOUT_MS }, () => {
  beforeEach(() => {
    fs.rmSync(path.join(dir, 'dist'), { recursive: true, force: true })
    write('src/ui/index.html', '<h1>hi</h1>')
  })

  it('throws when the compiler reports errors and copies nothing', () => {
    const failing = (): void => {
      throw new Error('Command failed: npx tsc')
    }
    expect(() => compilePlugin(dir, failing)).toThrow(/npx tsc/)
    expect(fs.existsSync(path.join(dir, 'dist', 'ui', 'index.html'))).toBe(false)
  })

  it('copies the UI html beside the compiled output once the compiler succeeds', () => {
    expect(compilePlugin(dir, () => undefined)).toEqual([])
    expect(fs.readFileSync(path.join(dir, 'dist', 'ui', 'index.html'), 'utf-8')).toBe('<h1>hi</h1>')
    expect(fs.existsSync(path.join(dir, 'dist', 'ui', 'plugin.ts'))).toBe(false)
  })

  it('runs the compiler in the plugin folder', () => {
    let ranIn = ''
    compilePlugin(dir, (cwd) => {
      ranIn = cwd
    })
    expect(ranIn).toBe(dir)
  })

  it('refuses to fall back to npx when --strict is requested', () => {
    expect(() => compilePlugin(dir, undefined, { strict: true })).toThrow(/npm install/)
  })
})

function setupSdkInPlugin(): void {
  const sdkPackage = path.resolve(__dirname, '../../../sdk')
  const target = path.join(dir, 'node_modules', '@omniscio', 'plugin-sdk')
  fs.mkdirSync(target, { recursive: true })
  fs.cpSync(path.join(sdkPackage, 'dist'), path.join(target, 'dist'), { recursive: true })
  fs.copyFileSync(path.join(sdkPackage, 'package.json'), path.join(target, 'package.json'))
}

describe('backend bundling', { timeout: ESBUILD_TEST_TIMEOUT_MS }, () => {
  it('bundles the backend from source and keeps only Node built-ins as imports', async () => {
    setupSdkInPlugin()
    write('package.json', JSON.stringify({ type: 'module' }))
    write('manifest.json', JSON.stringify({ backend: { entryPoint: 'dist/backend/index.js' } }))
    write(
      'src/backend/index.ts',
      [
        "import * as fs from 'node:fs'",
        "import { createCommandChannel, defineCommand } from '@omniscio/plugin-sdk/commands'",
        'export default function activate() { return { channel: createCommandChannel, command: defineCommand, read: fs.readFileSync } }',
        ''
      ].join('\n')
    )

    const bundles = compilePlugin(dir, () => undefined)
    const backendOut = path.join(dir, 'dist', 'backend', 'index.js')

    expect(bundles.map((bundle) => path.relative(dir, bundle.outfile))).toContain(path.join('dist', 'backend', 'index.js'))
    expect(fs.existsSync(backendOut)).toBe(true)
    const code = fs.readFileSync(backendOut, 'utf-8')
    expect(code).not.toContain('@omniscio/plugin-sdk/commands')
    expect(code).toMatch(/from ["']node:fs["']/)
    const loaded = await import(pathToFileURL(backendOut).href)
    expect(typeof loaded.default).toBe('function')
    expect(loaded.default()).toMatchObject({ channel: expect.any(Function), command: expect.any(Function) })
  })

  it('names a leftover non-built-in import', () => {
    const code = [
      'import value from "leftover-pkg";',
      'export * from "another-pkg";',
      'import fs from "node:fs";',
      'const later = import("lazy-pkg");',
      'const req = require("required-pkg");',
      'export default [value, fs, later, req];'
    ].join('\n')
    expect(nonBuiltinImportsIn(code)).toEqual(['another-pkg', 'lazy-pkg', 'leftover-pkg', 'required-pkg'])
  })

  it('fails the build and names the file and the leftover import', () => {
    const code = 'import value from "leftover-pkg";\nimport fs from "node:fs";\nexport default [value, fs];\n'
    expect(() => assertOnlyBuiltinImports(code, 'dist/backend/index.js')).toThrow(/dist\/backend\/index\.js.*leftover-pkg/)
  })
})

describe('imported stylesheets', { timeout: ESBUILD_TEST_TIMEOUT_MS }, () => {
  it('links a stylesheet a panel script imports into every page that loads it', () => {
    write('src/ui/plugin.ts', "import './styles.css'\ndocument.body.setAttribute('data-ready', 'yes')\n")
    write('src/ui/styles.css', 'body { color: red; }\n')
    write('dist/ui/index.html', '<!DOCTYPE html><html><head><title>x</title></head><body><script src="plugin.js"></script></body></html>')
    write('dist/ui/widget.html', '<!DOCTYPE html><html><head></head><body><script src="plugin.js"></script></body></html>')

    bundleUiScripts(dir)

    expect(fs.existsSync(path.join(dir, 'dist', 'ui', 'plugin.css'))).toBe(true)
    for (const page of ['index.html', 'widget.html']) {
      const html = fs.readFileSync(path.join(dir, 'dist', 'ui', page), 'utf-8')
      expect(html.match(/<link rel="stylesheet" href="plugin\.css">/g)).toHaveLength(1)
    }
  })
})

describe('CommonJS panel scripts', { timeout: ESBUILD_TEST_TIMEOUT_MS }, () => {
  it('bundles a CommonJS page script that parses as a classic script', () => {
    fs.rmSync(path.join(dir, 'src', 'ui', 'plugin.ts'))
    write('src/ui/plugin.js', "const { greet } = require('./helper')\ndocument.body.setAttribute('data-greeting', greet('cjs'))\n")
    write('src/ui/helper.js', "exports.greet = function (who) { return 'hello ' + who }\n")
    write('dist/ui/plugin.js', "const { greet } = require('./helper')\ndocument.body.setAttribute('data-greeting', greet('cjs'))\n")

    expect(classicParseErrorOf('dist/ui/plugin.js')).toBeNull()
    const bundles = bundleUiScripts(dir)

    expect(bundles.map((bundle) => path.basename(bundle.outfile))).toEqual(['plugin.js'])
    expect(runAsPlainScript('dist/ui/plugin.js')).toEqual({ 'data-greeting': 'hello cjs' })
  })
})

function classicParseErrorOf(rel: string): string | null {
  try {
    new vm.Script(fs.readFileSync(path.join(dir, rel), 'utf-8'))
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}
