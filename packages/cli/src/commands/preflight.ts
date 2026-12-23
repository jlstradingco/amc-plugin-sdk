import { Command } from 'commander'
import * as path from 'node:path'
import * as fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import chalk from 'chalk'
import { validateManifest } from '@omniscio/plugin-sdk'
import { getRegistry } from '../lib/marketplace-api.js'
import { commandTablesPreflight } from '../lib/command-tables.js'
import {
  checkVersionAgainstRegistry,
  checkVersionNotChecked,
  checkChangelog,
  checkDeclaredPermissions,
  checkListingCompleteness,
  checkReadmeIsStoreText,
  checkBannedImports,
  checkPackageSize,
  summarizePreflight,
  type PreflightResult
} from '../lib/publish-preflight.js'
import { findRootReadme, resolveBannedScanDirs, assertSafeManifestPaths, ManifestPathError } from '../lib/project.js'
import { readPackageFiles, readPluginIdentity, selectPackage } from '../lib/package-selection.js'
import { findBannedImports, scanBannedImports } from '../lib/banned-imports.js'
import { pageScriptsResult } from '../lib/page-scripts.js'
import { packageSizeResult } from '../lib/package-size.js'
import { ok, fail, warn, info, heading, actionableError } from '../lib/output.js'
import { missingUiBlockMessage, readManifestOrExit } from '../lib/manifest.js'

const PACKAGE_README = /^readme\.md$/i
const PACKAGE_CODE = /\.(?:js|mjs|cjs)$/
const MAX_NAMED_MEMBERS = 3

export interface PreflightRunResult {
  results: PreflightResult[]
  hasFailure: boolean
}

interface FolderChecks {
  readme: string | null
  manifest: unknown
  bannedHits: string[]
  permissions: string[]
}

interface PackageInspection {
  label: string
  hasReadme: boolean
  readmeUnreadable: boolean
  readme: string | null
  manifest: unknown
  permissionsValid: boolean
  permissions: string[] | undefined
  bannedHits: string[]
  unreadableCode: string[]
  scanned: number
}

function folderBannedScan(cwd: string, manifest: unknown): { hits: string[]; scanned: number } {
  const scanDirs = resolveBannedScanDirs(cwd, manifest as Parameters<typeof resolveBannedScanDirs>[1])
  const hits = scanDirs.flatMap(scanBannedImports).map(hit => hit.split(cwd + path.sep).join(''))
  return { hits, scanned: scanDirs.length }
}

export function bannedImportsResult(cwd: string, manifest: unknown): PreflightResult {
  const { hits, scanned } = folderBannedScan(cwd, manifest)
  return checkBannedImports(hits, scanned)
}

export function readmeStoreTextResult(cwd: string): PreflightResult {
  const readme = findRootReadme(cwd)
  return checkReadmeIsStoreText(readme ? fs.readFileSync(path.join(cwd, readme), 'utf-8') : null)
}

function folderChecks(cwd: string, manifest: unknown, permissions: string[] | undefined): FolderChecks {
  const readme = findRootReadme(cwd)
  return {
    readme: readme ? fs.readFileSync(path.join(cwd, readme), 'utf-8') : null,
    manifest,
    bannedHits: folderBannedScan(cwd, manifest).hits,
    permissions: permissions ?? []
  }
}

function parseManifest(text: string): { value: unknown; permissions: string[] | undefined } | null {
  try {
    const value = JSON.parse(text) as { permissions?: unknown } | null
    const permissions = value?.permissions
    if (permissions === undefined) return { value, permissions: undefined }
    if (!Array.isArray(permissions) || permissions.some(item => typeof item !== 'string')) return null
    return { value, permissions: permissions as string[] }
  } catch {
    return null
  }
}

function packageScanTargets(names: readonly string[]): number {
  const folders = new Set<string>()
  let topLevelCode = 0
  for (const name of names) {
    const slash = name.indexOf('/')
    if (slash > 0) folders.add(name.slice(0, slash))
    else if (slash === -1 && PACKAGE_CODE.test(name)) topLevelCode += 1
  }
  return folders.size + topLevelCode
}

function inspectPackage(packagePath: string): PackageInspection {
  const files = readPackageFiles(packagePath)
  if (!files) throw new Error(`Could not read ${packagePath}`)
  const readmeName = files.names.find(name => PACKAGE_README.test(name))
  const readme = readmeName ? files.read(readmeName) : null
  const manifestText = files.read('manifest.json')
  const manifest = manifestText === null ? null : parseManifest(manifestText)
  const codeFiles = files.names.filter(name => PACKAGE_CODE.test(name))
  const bannedHits: string[] = []
  const unreadableCode: string[] = []
  for (const name of codeFiles) {
    const content = files.read(name)
    if (content === null) {
      unreadableCode.push(name)
      continue
    }
    for (const module of findBannedImports(content)) bannedHits.push(`${name}: ${module}`)
  }
  return {
    label: path.basename(packagePath),
    hasReadme: readmeName !== undefined,
    readmeUnreadable: readmeName !== undefined && readme === null,
    readme,
    manifest: manifest === null ? null : manifest.value,
    permissionsValid: manifest !== null,
    permissions: manifest?.permissions,
    bannedHits,
    unreadableCode,
    scanned: packageScanTargets(files.names)
  }
}

function packageReadmeResult(pkg: PackageInspection): PreflightResult {
  const name = 'README'
  if (pkg.readmeUnreadable) {
    return {
      name,
      status: 'fail',
      message: `Could not read README.md inside ${pkg.label}`,
      suggestion: "Run 'omniscio-plugin package' to rebuild it."
    }
  }
  const result = checkReadmeIsStoreText(pkg.readme)
  return result.status === 'fail' ? { ...result, message: `In ${pkg.label}: ${result.message}` } : result
}

function packagePermissionsResult(pkg: PackageInspection): PreflightResult {
  if (!pkg.permissionsValid) {
    return {
      name: 'Permissions',
      status: 'fail',
      message: `Could not read permissions from manifest.json inside ${pkg.label}`,
      suggestion: "Run 'omniscio-plugin package' to rebuild it."
    }
  }
  const result = checkDeclaredPermissions(pkg.permissions)
  return result.status === 'pass' ? result : { ...result, message: `In ${pkg.label}: ${result.message}` }
}

function packageBannedImportsResult(pkg: PackageInspection): PreflightResult {
  const name = 'Banned imports'
  if (pkg.unreadableCode.length > 0) {
    const named = pkg.unreadableCode.slice(0, MAX_NAMED_MEMBERS).join(', ')
    const rest = pkg.unreadableCode.length - MAX_NAMED_MEMBERS
    return {
      name,
      status: 'fail',
      message: `Could not read ${named}${rest > 0 ? ` (+${rest} more)` : ''} inside ${pkg.label} to check banned imports`,
      suggestion: "Run 'omniscio-plugin package' to rebuild it."
    }
  }
  const result = checkBannedImports(pkg.bannedHits, pkg.scanned)
  return result.status === 'fail' ? { ...result, message: `In ${pkg.label}: ${result.message}` } : result
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  const a = [...left].map(value => value.replace(/\\/g, '/')).sort()
  const b = [...right].map(value => value.replace(/\\/g, '/')).sort()
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function sameManifest(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right)
}

function packageDifferences(folder: FolderChecks, pkg: PackageInspection): string[] {
  const differences: string[] = []
  if (folder.readme !== pkg.readme) differences.push('README.md')
  if (pkg.manifest === null || !sameManifest(folder.manifest, pkg.manifest)) differences.push('manifest.json')
  if (!sameStrings(folder.permissions, pkg.permissions ?? [])) differences.push('permissions')
  if (!sameStrings(folder.bannedHits, pkg.bannedHits)) differences.push('banned-import results')
  return differences
}

function packageDifferenceResult(label: string, differences: string[]): PreflightResult {
  return {
    name: 'Package contents',
    status: 'warn',
    message: `${label} differs from the plugin folder (${differences.join(', ')}); preflight checked the copy inside ${label} because that is what publish sends`,
    suggestion: `Run 'omniscio-plugin package' to rebuild ${label} from the current folder, or make the folder match it.`
  }
}

function preflightPackageSize(packageOnDisk: string, strict: boolean): PreflightResult {
  if (strict) return packageSizeResult(packageOnDisk)
  const legacy = checkPackageSize(fs.statSync(packageOnDisk).size)
  if (legacy.status === 'fail') return legacy
  const current = packageSizeResult(packageOnDisk)
  if (current.status === 'fail') {
    return {
      ...current,
      status: 'warn',
      message: `${current.message} (pass --strict to enforce this as a failure)`
    }
  }
  if (legacy.status === 'warn') return legacy
  if (current.status === 'warn') return current
  return legacy
}

function pushFolderChecks(
  results: PreflightResult[],
  cwd: string,
  manifest: { permissions?: string[]; plugin?: { screenshots?: unknown; links?: unknown } }
): void {
  results.push(checkDeclaredPermissions(manifest.permissions))
  results.push(checkListingCompleteness({
    hasReadme: findRootReadme(cwd) !== null,
    screenshots: manifest.plugin?.screenshots,
    links: manifest.plugin?.links
  }))
  results.push(readmeStoreTextResult(cwd))
  results.push(bannedImportsResult(cwd, manifest))
}

function inspectPackageOrNull(packagePath: string): PackageInspection | null {
  try {
    return inspectPackage(packagePath)
  } catch {
    return null
  }
}

function pushPackageChecks(
  results: PreflightResult[],
  cwd: string,
  manifest: { permissions?: string[]; plugin?: { screenshots?: unknown; links?: unknown } },
  packageOnDisk: string,
  pkg: PackageInspection | null
): void {
  if (!pkg) {
    const label = path.basename(packageOnDisk)
    results.push({
      name: 'Package',
      status: 'fail',
      message: `Could not read ${label} to check its README, permissions and banned imports`,
      suggestion: "Run 'omniscio-plugin package' to rebuild it."
    })
    results.push(checkListingCompleteness({
      hasReadme: false,
      screenshots: manifest.plugin?.screenshots,
      links: manifest.plugin?.links
    }))
    return
  }
  const permissions = packagePermissionsResult(pkg)
  const readme = packageReadmeResult(pkg)
  const banned = packageBannedImportsResult(pkg)
  results.push(permissions)
  results.push(checkListingCompleteness({
    hasReadme: pkg.hasReadme,
    screenshots: manifest.plugin?.screenshots,
    links: manifest.plugin?.links
  }))
  results.push(readme)
  results.push(banned)
  if ([permissions, readme, banned].every(result => result.status !== 'fail')) {
    const differences = packageDifferences(folderChecks(cwd, manifest, manifest.permissions), pkg)
    if (differences.length > 0) results.push(packageDifferenceResult(pkg.label, differences))
  }
}

export async function runPreflight(
  cwd: string,
  opts: { changelog?: string; packagePath?: string; strict?: boolean } = {}
): Promise<PreflightRunResult> {
  const manifest = readManifestOrExit(cwd)
  const validation = validateManifest(manifest)
  if (!validation.valid) {
    return {
      hasFailure: true,
      results: [
        {
          name: 'Manifest',
          status: 'fail',
          message: `manifest.json is invalid: ${validation.errors[0] ?? 'unknown error'}`,
          suggestion: "Run 'omniscio-plugin validate' to see all manifest errors."
        }
      ]
    }
  }

  const missingUi = missingUiBlockMessage(manifest)
  if (missingUi !== null) {
    return {
      hasFailure: true,
      results: [
        {
          name: 'Manifest',
          status: 'fail',
          message: missingUi,
          suggestion: 'Add "ui": {} to manifest.json, then run preflight again.'
        }
      ]
    }
  }

  try {
    assertSafeManifestPaths(manifest)
  } catch (err) {
    if (err instanceof ManifestPathError) {
      return {
        hasFailure: true,
        results: [
          {
            name: 'Manifest paths',
            status: 'fail',
            message: err.message,
            suggestion: "Fix the path in manifest.json, then run 'omniscio-plugin validate'."
          }
        ]
      }
    }
    throw err
  }

  const pluginId = manifest.plugin?.id ?? ''
  const manifestVersion = manifest.plugin?.version ?? ''

  let publishedVersion: string | null = null
  let registryChecked = true
  try {
    const registry = await getRegistry()
    publishedVersion = registry.plugins.find(p => p.id === pluginId)?.version ?? null
  } catch {
    registryChecked = false
  }

  const results: PreflightResult[] = []
  results.push(
    registryChecked
      ? checkVersionAgainstRegistry(manifestVersion, publishedVersion)
      : checkVersionNotChecked(manifestVersion)
  )
  results.push(checkChangelog(opts.changelog ?? null))

  let packagePath = opts.packagePath
  let packageRefusal: PreflightResult | null = null
  if (!packagePath) {
    const selection = selectPackage(cwd, { id: pluginId, version: manifestVersion })
    if (selection.kind === 'refused') {
      packageRefusal = { name: 'Package', status: 'fail', message: selection.message, suggestion: selection.suggestion }
    }
    if (selection.kind === 'selected') packagePath = selection.path
  }
  const packageOnDisk = packagePath && fs.existsSync(packagePath) ? packagePath : undefined
  const pkg = packageOnDisk ? inspectPackageOrNull(packageOnDisk) : null

  results.push(commandTablesPreflight(pkg?.manifest ?? manifest))

  if (packageOnDisk) pushPackageChecks(results, cwd, manifest, packageOnDisk, pkg)
  else pushFolderChecks(results, cwd, manifest)
  if (packageRefusal) results.push(packageRefusal)

  results.push(pageScriptsResult(cwd, manifest, packageOnDisk))
  if (packageOnDisk) results.push(preflightPackageSize(packageOnDisk, opts.strict === true))

  const { hasFailure } = summarizePreflight(results)
  return { results, hasFailure }
}

export function renderPreflight(results: PreflightResult[]): void {
  heading('Publish Preflight')
  for (const r of results) {
    if (r.status === 'pass') ok(`${r.name}: ${r.message}`)
    else if (r.status === 'warn') warn(`${r.name}: ${r.message}`)
    else fail(`${r.name}: ${r.message}`)
    if (r.suggestion && r.status !== 'pass') console.log(chalk.dim(`  → ${r.suggestion}`))
  }
  console.log()
}

export function locatePackage(cwd: string, explicit?: string): string {
  const identity = readPluginIdentity(cwd)
  let selection = selectPackage(cwd, identity, explicit)
  if (selection.kind === 'none') {
    info('No .amcplugin found. Running `omniscio-plugin package` first...')
    execFileSync(process.execPath, [process.argv[1], 'package'], { cwd, stdio: 'inherit' })
    selection = selectPackage(cwd, identity)
  }
  if (selection.kind === 'selected') return selection.path
  if (selection.kind === 'refused') actionableError(selection.message, selection.suggestion)
  else fail('Could not find or create .amcplugin package')
  process.exit(1)
}

export const preflightCommand = new Command('preflight')
  .description('Run publish readiness checks without uploading')
  .option('--changelog <text>', 'Changelog for this version (checked for presence)')
  .option('--package <path>', 'The .amcplugin to check; required when the folder holds more than one')
  .option('--strict', 'Fail on the newer marketplace limits instead of warning')
  .action(async (opts: { changelog?: string; package?: string; strict?: boolean }) => {
    const cwd = process.cwd()
    const packagePath = locatePackage(cwd, opts.package)

    const { results, hasFailure } = await runPreflight(cwd, {
      changelog: opts.changelog,
      packagePath,
      strict: opts.strict === true
    })
    renderPreflight(results)

    if (hasFailure) {
      fail('Preflight failed — resolve the issues above before publishing.')
      process.exit(1)
    }
    ok('Preflight passed — ready to publish.')
  })
