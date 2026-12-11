import { Command } from 'commander'
import * as path from 'node:path'
import * as fs from 'node:fs'
import { validateManifest, MARKETPLACE_LIMITS } from '@omniscio/plugin-sdk'
import { ok, fail, info, warn, actionableError, manifestNotFound } from '../lib/output.js'
import {
  isTypeScriptProject,
  collectPackageEntries,
  missingPackagedEntryPoints,
  unshippedTopLevelEntries
} from '../lib/project.js'
import { compilePluginOrExit } from '../lib/compile.js'
import { pageScriptsResult } from '../lib/page-scripts.js'
import { packagingProblems } from '../lib/build-freshness.js'

export const packageCommand = new Command('package')
  .description('Bundle plugin into a .amcplugin archive')
  .action(async () => {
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

    const problems = packagingProblems(cwd, manifest.plugin.version)
    if (problems.length) {
      problems.forEach(problem => actionableError(problem.message, problem.suggestion))
      process.exit(1)
    }

    const flat = !isTypeScriptProject(cwd)

    if (!flat && !fs.existsSync(path.join(cwd, 'dist'))) {
      info('No dist/ found, building first...')
      compilePluginOrExit(cwd)
    }

    const pageScripts = pageScriptsResult(cwd, manifest)
    if (pageScripts.status === 'fail') {
      actionableError(`${pageScripts.name}: ${pageScripts.message}`, pageScripts.suggestion ?? '')
      process.exit(1)
    }

    const rootEntries = collectPackageEntries(cwd, manifest).filter(
      (entry) => !entry.endsWith('.js.map')
    )

    for (const name of unshippedTopLevelEntries(cwd, manifest)) {
      warn(
        `${name} is not in the package: neither a manifest entry point nor its icon names it. ` +
          `Move it under a shipped folder, or point the manifest at it, if the plugin needs it.`
      )
    }

    const missing = missingPackagedEntryPoints(cwd, manifest)
    if (missing.length > 0) {
      missing.forEach((entryPoint) =>
        actionableError(
          `manifest.json declares ${entryPoint.label} ${entryPoint.path}, but it is not in the package`,
          `Create ${entryPoint.path} (or run 'omniscio-plugin build' if the build produces it), then package again.`
        )
      )
      process.exit(1)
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
            entryData.name.endsWith('.js.map') ? false : entryData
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

    if (stats.size > MARKETPLACE_LIMITS.maxPackageBytes) {
      const limitMB = Math.round(MARKETPLACE_LIMITS.maxPackageBytes / 1024 / 1024)
      warn(`Package exceeds the ${limitMB} MB marketplace limit and will be refused at upload`)
    }
  })
