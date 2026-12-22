import { Command } from 'commander'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { validateManifest } from '@omniscio/plugin-sdk'
import { ok, fail, warn, info } from '../lib/output.js'
import { readManifestOrExit } from '../lib/manifest.js'
import { isTypeScriptProject, resolveBannedScanDirs, assertSafeManifestPaths, ManifestPathError } from '../lib/project.js'
import { compilePluginOrExit } from '../lib/compile.js'
import { scanBannedImports } from '../lib/banned-imports.js'

const PACKAGE_JSON = 'package.json'
const SELF_BUILD_SCRIPT = /\b(?:omniscio-plugin|amc-plugin)\s+build\b/

function ownBuildScript(cwd: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(cwd, PACKAGE_JSON), 'utf-8')) as {
      scripts?: Record<string, unknown>
    }
    const build = parsed.scripts?.build
    if (typeof build !== 'string' || build.trim() === '' || SELF_BUILD_SCRIPT.test(build)) return null
    return build.trim()
  } catch {
    return null
  }
}

function validatedManifestOrExit(cwd: string) {
  const manifest = readManifestOrExit(cwd)
  const result = validateManifest(manifest)
  if (!result.valid) {
    fail('Manifest validation failed:')
    result.errors.forEach(e => console.error(`  - ${e}`))
    process.exit(1)
  }
  try {
    assertSafeManifestPaths(manifest)
  } catch (err) {
    if (err instanceof ManifestPathError) {
      fail(err.message)
      process.exit(1)
    }
    throw err
  }
  ok('Manifest validated')
  return manifest
}

export function runBuild(cwd: string, opts: { strict?: boolean } = {}): void {
  const manifest = validatedManifestOrExit(cwd)

  if (!isTypeScriptProject(cwd)) {
    info('No tsconfig.json - flat plugin: nothing was compiled or bundled')
    const own = ownBuildScript(cwd)
    if (own) warn(`package.json defines its own build script (${own}), and this command did not run it`)
    warnBannedImports(resolveBannedScanDirs(cwd, manifest))
    ok('Flat plugin: manifest validated and banned imports scanned; no build was run')
    return
  }

  info('Compiling TypeScript and bundling panel scripts...')
  const bundles = compilePluginOrExit(cwd, { strict: opts.strict === true })
  bundles.forEach(b => ok(`Bundled ${path.relative(cwd, b.outfile)}`))

  warnBannedImports(resolveBannedScanDirs(cwd, manifest))
  ok('Build complete')
}

export const buildCommand = new Command('build')
  .description('Compile plugin TypeScript, bundle each panel script, and validate manifest')
  .option('--strict', 'Fail when local TypeScript is missing instead of falling back to npx')
  .action(async (opts: { strict?: boolean }) => {
    runBuild(process.cwd(), { strict: opts.strict === true })
  })

function warnBannedImports(dirs: string[]): void {
  const warnings = dirs.flatMap(scanBannedImports)
  if (warnings.length > 0) {
    warn('Banned import warnings:')
    warnings.forEach(w => warn(`  ${w}`))
  }
}
