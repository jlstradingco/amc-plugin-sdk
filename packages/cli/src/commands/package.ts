import { Command } from 'commander'
import * as path from 'node:path'
import * as fs from 'node:fs'
import { validateManifest } from '@omniscio/plugin-sdk'
import { ok, fail, info, warn, actionableError, manifestNotFound } from '../lib/output.js'
import {
  isTypeScriptProject,
  assertSafeManifestPaths,
  collectPackageEntries,
  missingPackagedEntryPoints,
  unshippedTopLevelEntries,
  ManifestPathError
} from '../lib/project.js'
import { compilePluginOrExit } from '../lib/compile.js'
import { pageScriptsResult } from '../lib/page-scripts.js'
import { packageSizeResult } from '../lib/package-size.js'
import { packagingProblems } from '../lib/build-freshness.js'

export const packageCommand = new Command('package')
  .description('Bundle plugin into a .amcplugin archive')
  .option('--strict', 'Fail on stale builds, version mismatches, missing package entries and source maps')
  .action(async (opts: { strict?: boolean }) => {
    const cwd = process.cwd()

    const manifestPath = path.join(cwd, 'manifest.json')
    if (!fs.existsSync(manifestPath)) {
      manifestNotFound()
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))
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

    const problems = packagingProblems(cwd, manifest.plugin.version)
    if (problems.length) {
      problems.forEach(problem => {
        if (opts.strict === true) actionableError(problem.message, problem.suggestion)
        else warn(`${problem.message}. ${problem.suggestion}`)
      })
      if (opts.strict === true) process.exit(1)
    }

    const flat = !isTypeScriptProject(cwd)

    if (!flat && !fs.existsSync(path.join(cwd, 'dist'))) {
      info('No dist/ found, building first...')
      compilePluginOrExit(cwd, { strict: opts.strict === true })
    }

    const pageScripts = pageScriptsResult(cwd, manifest)
    if (pageScripts.status === 'fail') {
      actionableError(`${pageScripts.name}: ${pageScripts.message}`, pageScripts.suggestion ?? '')
      process.exit(1)
    }

    const collectedEntries = collectPackageEntries(cwd, manifest)
    const rootEntries = opts.strict === true
      ? collectedEntries.filter((entry) => !entry.endsWith('.js.map'))
      : collectedEntries

    for (const name of unshippedTopLevelEntries(cwd, manifest)) {
      warn(
        `${name} is not in the package: neither a manifest entry point nor its icon names it. ` +
          `Move it under a shipped folder, or point the manifest at it, if the plugin needs it.`
      )
    }

    const missing = missingPackagedEntryPoints(cwd, manifest)
    if (missing.length > 0) {
      missing.forEach((entryPoint) => {
        const message = `manifest.json declares ${entryPoint.label} ${entryPoint.path}, but it is not in the package`
        const suggestion = `Create ${entryPoint.path} (or run 'omniscio-plugin build' if the build produces it), then package again.`
        if (opts.strict === true) actionableError(message, suggestion)
        else warn(`${message}. ${suggestion}`)
      })
      if (opts.strict === true) process.exit(1)
    }

    const pluginId = manifest.plugin.id
    const version = manifest.plugin.version
    const outputName = `${pluginId}-${version}.amcplugin`
    const outputPath = path.join(cwd, outputName)

    const archiverMod = await import('archiver').catch(() => null) as
      | { ZipArchive: new (opts: { zlib: { level: number } }) => import('archiver').Archiver }
      | null

    if (!archiverMod) {
      actionableError(
        'The packaging library is missing',
        "Reinstall the CLI ('npm install -g @omniscio/plugin-cli') and run 'omniscio-plugin package' again."
      )
      process.exit(1)
    }

    const archive = new archiverMod.ZipArchive({ zlib: { level: 9 } })
    const output = fs.createWriteStream(outputPath)

    await new Promise<void>((resolve, reject) => {
      output.on('close', resolve)
      archive.on('error', reject)
      archive.pipe(output)
      archive.file(manifestPath, { name: 'manifest.json' })
      for (const entry of rootEntries) {
        const full = path.join(cwd, entry)
        if (fs.statSync(full).isDirectory()) {
          archive.directory(full, entry, (entryData) =>
            opts.strict === true && entryData.name.endsWith('.js.map') ? false : entryData
          )
        } else {
          archive.file(full, { name: entry })
        }
      }
      archive.finalize()
    })

    const stats = fs.statSync(outputPath)
    const sizeMB = (stats.size / 1024 / 1024).toFixed(2)

    ok(`Packaged: ${outputName} (${sizeMB} MB)`)

    const size = packageSizeResult(outputPath)
    if (size.status === 'fail') {
      if (opts.strict === true) {
        actionableError(`${size.name}: ${size.message}`, size.suggestion ?? '')
        process.exit(1)
      }
      warn(`${size.name}: ${size.message}`)
    }
  })
