import * as fs from 'node:fs'
import * as path from 'node:path'
import { collectPackageEntries, manifestPathSegments } from './project.js'
import { resolvePluginsDirForInstall, type PluginsDirLookupOptions } from './amc-host.js'

interface ManifestLike {
  ui?: { entryPoint?: string }
  backend?: { entryPoint?: string }
}

export interface InstallTarget {
  destDir: string
  source: 'app' | 'fallback'
  reason?: string
}

const RESERVED_ENTRY_NAMES = new Set(['data', '.amc-install'])
const MANIFEST_NAME = 'manifest.json'

function normalizeEntryName(entry: string): string {
  return entry.replace(/[. ]+$/, '').toLowerCase()
}

export function isWithin(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function relativeLabel(root: string, target: string): string {
  const relative = path.relative(root, target).split(path.sep).join('/')
  return relative === '' ? target : relative
}

export function lstatIfPresent(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

function assertPluginId(pluginId: string): void {
  const segments = manifestPathSegments(pluginId)
  if (segments.length !== 1 || segments[0] !== pluginId) {
    throw new Error(`Cannot install plugin "${pluginId}": its id must be a single folder name.`)
  }
}

function assertNoLinksInSource(root: string, target: string): void {
  const stat = lstatIfPresent(target)
  if (stat === null) return
  if (stat.isSymbolicLink()) {
    throw new Error(
      `Cannot install "${relativeLabel(root, target)}": it is a link. Replace it with a real file or folder and install again.`
    )
  }
  if (!stat.isDirectory()) return
  for (const name of fs.readdirSync(target)) {
    assertNoLinksInSource(root, path.join(target, name))
  }
}

function assertSafeEntryName(entry: string): void {
  if (entry === '' || entry === '.' || entry === '..' || /[/\\:\0]/.test(entry)) {
    throw new Error(`Cannot install entry "${entry}": it must be a single folder or file name inside the plugin.`)
  }
}

function assertDestinationEntrySafe(entry: string, dest: string): void {
  const stat = lstatIfPresent(dest)
  if (stat?.isSymbolicLink()) {
    throw new Error(`Cannot install "${entry}": ${dest} is a link. Remove it and install again.`)
  }
}

/**
 * Copy a built plugin into the folder the RUNNING Omniscio says it loads plugins
 * from — the whole call site of `install`, so a test can prove the plugin lands
 * in the app's own profile folder rather than only proving the resolver in
 * isolation.
 */
export async function installPluginToApp(
  cwd: string,
  manifest: ManifestLike,
  pluginId: string,
  opts: PluginsDirLookupOptions = {},
): Promise<InstallTarget> {
  assertPluginId(pluginId)
  const target = await resolvePluginsDirForInstall(opts)
  const destDir = path.join(target.dir, pluginId)
  copyPluginToDir(cwd, manifest, destDir)
  return { destDir, source: target.source, reason: target.reason }
}

/**
 * Copy a built plugin's payload (manifest.json + its package entries) into an
 * Omniscio plugins directory (`<userData>/plugins/<id>`), overwriting prior code.
 *
 * A re-copied entry directory is cleared first so a file the developer deleted
 * in source doesn't linger in the installed copy. The plugin's runtime `data/`
 * dir — where Omniscio persists the plugin's ctx.fs state — is NOT part of the
 * package payload, so it is left untouched and survives every re-install.
 *
 * Returns the top-level entry names that were copied.
 */
export function copyPluginToDir(cwd: string, manifest: ManifestLike, destDir: string): string[] {
  const sourceRoot = path.resolve(cwd)
  const targetRoot = path.resolve(destDir)
  const entries = collectPackageEntries(cwd, manifest)

  const manifestSource = path.join(sourceRoot, MANIFEST_NAME)
  if (!isWithin(sourceRoot, manifestSource) || lstatIfPresent(manifestSource) === null) {
    throw new Error(`Cannot install: ${MANIFEST_NAME} was not found in "${cwd}".`)
  }
  assertNoLinksInSource(sourceRoot, manifestSource)

  const plans: Array<{ entry: string; src: string; dest: string; directory: boolean }> = []
  for (const entry of entries) {
    assertSafeEntryName(entry)
    if (RESERVED_ENTRY_NAMES.has(normalizeEntryName(entry))) {
      throw new Error(`Cannot install "${entry}": that folder is reserved by Omniscio and must not be replaced.`)
    }
    const src = path.join(sourceRoot, entry)
    if (!isWithin(sourceRoot, src) || lstatIfPresent(src) === null) continue
    assertNoLinksInSource(sourceRoot, src)
    const srcStat = lstatIfPresent(src)
    if (srcStat === null) continue
    const dest = path.join(targetRoot, entry)
    if (!isWithin(targetRoot, dest)) {
      throw new Error(`Cannot install "${entry}": it would land outside "${destDir}".`)
    }
    plans.push({ entry, src, dest, directory: srcStat.isDirectory() })
  }

  const targetStat = lstatIfPresent(targetRoot)
  if (targetStat?.isSymbolicLink()) {
    throw new Error(`Cannot install into "${destDir}": it is a link.`)
  }
  if (targetStat !== null && !targetStat.isDirectory()) {
    throw new Error(`Cannot install into "${destDir}": it is not a folder.`)
  }
  for (const plan of plans) assertDestinationEntrySafe(plan.entry, plan.dest)
  const manifestDest = path.join(targetRoot, MANIFEST_NAME)
  assertDestinationEntrySafe(MANIFEST_NAME, manifestDest)

  fs.mkdirSync(targetRoot, { recursive: true })
  fs.copyFileSync(manifestSource, manifestDest)
  for (const plan of plans) {
    if (plan.directory) {
      fs.rmSync(plan.dest, { recursive: true, force: true })
      fs.cpSync(plan.src, plan.dest, { recursive: true })
    } else {
      fs.copyFileSync(plan.src, plan.dest)
    }
  }

  return entries
}
