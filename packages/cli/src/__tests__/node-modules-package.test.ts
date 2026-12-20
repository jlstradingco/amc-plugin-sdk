import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { findInstalledPackageDir, resolveInstalledPackageFile } from '../lib/node-modules-package.js'
import { resolveNpxCliScript, resolveTypeScriptBinary, runTypeScript, TypeScriptNotInstalledError } from '../lib/tsc.js'

const HELPER = path.resolve(__dirname, '../lib/node-modules-package.ts')
const createdDirs: string[] = []

afterEach(() => {
  for (const dir of createdDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  createdDirs.push(dir)
  return dir
}

function writePackage(nodeModulesDir: string, packageName: string, files: Record<string, string>): string {
  const packageDir = path.join(nodeModulesDir, ...packageName.split('/'))
  fs.mkdirSync(packageDir, { recursive: true })
  fs.writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: packageName }))
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(packageDir, relative)), { recursive: true })
    fs.writeFileSync(path.join(packageDir, relative), content)
  }
  return packageDir
}

function runNode(script: string, cwd: string, nodePath?: string): { status: number | null; stdout: string; stderr: string } {
  const env = { ...process.env }
  if (nodePath === undefined) delete env.NODE_PATH
  else env.NODE_PATH = nodePath
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd,
    env,
    encoding: 'utf8'
  })
}

describe('installed package resolution', () => {
  it('finds a plugin-local package and a package hoisted to an ancestor', () => {
    const repoRoot = tempDir('amc-node-modules-hoisted-')
    const pluginDir = path.join(repoRoot, 'packages', 'plugin')
    fs.mkdirSync(pluginDir, { recursive: true })
    const hoisted = writePackage(path.join(repoRoot, 'node_modules'), 'typescript', { 'bin/tsc': '{}' })
    expect(findInstalledPackageDir(pluginDir, 'typescript')).toBe(fs.realpathSync(hoisted))
    expect(resolveInstalledPackageFile(pluginDir, 'typescript', 'bin', 'tsc')).toBe(
      fs.realpathSync(path.join(hoisted, 'bin', 'tsc'))
    )

    const local = writePackage(path.join(pluginDir, 'node_modules'), 'typescript', { 'bin/tsc': '{}' })
    expect(findInstalledPackageDir(pluginDir, 'typescript')).toBe(fs.realpathSync(local))
  })

  it('resolves the TypeScript binary and refuses when no package is installed', () => {
    const pluginDir = tempDir('amc-typescript-binary-')
    fs.writeFileSync(path.join(pluginDir, 'package.json'), JSON.stringify({ name: 'demo' }))
    expect(() => resolveTypeScriptBinary(pluginDir)).toThrow(TypeScriptNotInstalledError)

    const installed = writePackage(path.join(pluginDir, 'node_modules'), 'typescript', { 'bin/tsc': '{}' })
    expect(resolveTypeScriptBinary(pluginDir)).toBe(fs.realpathSync(path.join(installed, 'bin', 'tsc')))
  })

  it('resolves vitest and typescript from the plugin node_modules only, never from NODE_PATH', () => {
    const root = tempDir('amc-node-path-')
    const externalNodeModules = path.join(root, 'external', 'node_modules')
    const externalVitest = writePackage(externalNodeModules, 'vitest', { 'vitest.mjs': 'export {}\n' })
    const externalTypeScript = writePackage(externalNodeModules, 'typescript', { 'bin/tsc': '{}' })
    const pluginDir = path.join(root, 'plugin')
    fs.mkdirSync(pluginDir, { recursive: true })
    fs.writeFileSync(path.join(pluginDir, 'package.json'), JSON.stringify({ name: 'demo' }))

    const positive = runNode(
      [
        "import { createRequire } from 'node:module'",
        'const req = createRequire(process.cwd() + "/package.json")',
        'console.log(JSON.stringify({ vitest: req.resolve("vitest/package.json"), tsc: req.resolve("typescript/bin/tsc") }))'
      ].join('\n'),
      pluginDir,
      externalNodeModules
    )
    expect(positive.status, positive.stderr).toBe(0)
    const resolvedByRequire: { vitest: string; tsc: string } = JSON.parse(positive.stdout)
    expect(resolvedByRequire.vitest).toContain(externalVitest)
    expect(resolvedByRequire.tsc).toContain(externalTypeScript)

    const lookup = [
      `import { resolveInstalledPackageFile } from ${JSON.stringify(pathToFileURL(HELPER).href)}`,
      'console.log(JSON.stringify({',
      '  vitest: resolveInstalledPackageFile(process.cwd(), "vitest", "vitest.mjs"),',
      '  tsc: resolveInstalledPackageFile(process.cwd(), "typescript", "bin", "tsc")',
      '}))'
    ].join('\n')
    const ignored = runNode(lookup, pluginDir, externalNodeModules)
    expect(ignored.status, ignored.stderr).toBe(0)
    expect(JSON.parse(ignored.stdout)).toEqual({ vitest: null, tsc: null })

    const localVitest = writePackage(path.join(pluginDir, 'node_modules'), 'vitest', { 'vitest.mjs': 'export {}\n' })
    const localTypeScript = writePackage(path.join(pluginDir, 'node_modules'), 'typescript', { 'bin/tsc': '{}' })
    const local = runNode(lookup, pluginDir, externalNodeModules)
    expect(local.status, local.stderr).toBe(0)
    expect(JSON.parse(local.stdout)).toEqual({
      vitest: fs.realpathSync(path.join(localVitest, 'vitest.mjs')),
      tsc: fs.realpathSync(path.join(localTypeScript, 'bin', 'tsc'))
    })
  })

  it('passes arguments with spaces and cmd metacharacters intact to the plugin-local TypeScript binary', () => {
    const root = tempDir('amc-tsc-argv-')
    const specialName =
      process.platform === 'win32' ? 'plugin & ^ % ( ) spaces' : 'plugin & ^ % " ( ) spaces'
    const pluginDir = path.join(root, specialName)
    fs.mkdirSync(pluginDir, { recursive: true })
    fs.writeFileSync(path.join(pluginDir, 'package.json'), JSON.stringify({ name: 'demo' }))
    const outFile = path.join(root, 'observed-argv.json')
    const script = [
      "const fs = require('node:fs')",
      `fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }))`
    ].join('\n')
    writePackage(path.join(pluginDir, 'node_modules'), 'typescript', { 'bin/tsc': script })
    const argument = '--flag & ^ % " ( ) value'
    runTypeScript(pluginDir, ['--noEmit', argument], 'pipe')
    const observed = JSON.parse(fs.readFileSync(outFile, 'utf8'))
    expect(observed.argv).toEqual(['--noEmit', argument])
    expect(fs.realpathSync(observed.cwd)).toBe(fs.realpathSync(pluginDir))
  })

  it('resolves the npx CLI script next to the Node installation for the fallback runner', () => {
    const root = tempDir('amc-npx-resolution-')
    const binDir = path.join(root, 'bin')
    const npxCli = path.join(root, 'node_modules', 'npm', 'bin', 'npx-cli.js')
    fs.mkdirSync(binDir, { recursive: true })
    fs.mkdirSync(path.dirname(npxCli), { recursive: true })
    fs.writeFileSync(path.join(binDir, 'node'), '')
    fs.writeFileSync(npxCli, '')
    expect(resolveNpxCliScript({ execPath: path.join(binDir, 'node'), env: {} })).toBe(fs.realpathSync(npxCli))
  })
})
