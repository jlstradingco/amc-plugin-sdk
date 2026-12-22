import * as fs from 'node:fs'
import * as path from 'node:path'
import { classifyPluginIcon } from '@omniscio/plugin-sdk'
import { isBannedScanTarget } from './banned-imports.js'

export function isTypeScriptProject(cwd: string): boolean {
  return fs.existsSync(path.join(cwd, 'tsconfig.json'))
}

export interface ManifestEntryPoint {
  label: string
  path: string
}

const CONVENTIONAL_DIRS = ['assets', 'prompts']

const README_RE = /^readme\.md$/i

const MANIFEST_MEMBER = 'manifest.json'

const INDEX_SEGMENT_RE = /^\d+$/

const DRIVE_PREFIX_RE = /^[A-Za-z]:/

export class ManifestPathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ManifestPathError'
  }
}

export function manifestPathSegments(raw: string): string[] {
  const value = raw.trim()
  if (value.length === 0) return []
  if (value.includes('\0')) {
    throw new ManifestPathError(`Manifest path "${raw}" contains a null character.`)
  }
  if (value.startsWith('/') || value.startsWith('\\')) {
    throw new ManifestPathError(
      `Manifest path "${raw}" must stay inside the plugin folder; it cannot be an absolute path.`
    )
  }
  if (DRIVE_PREFIX_RE.test(value)) {
    throw new ManifestPathError(
      `Manifest path "${raw}" must stay inside the plugin folder; it cannot name a drive.`
    )
  }
  const segments = value.split(/[/\\]/).filter((segment) => segment !== '' && segment !== '.')
  if (segments.includes('..')) {
    throw new ManifestPathError(
      `Manifest path "${raw}" must stay inside the plugin folder; it cannot climb out with "..".`
    )
  }
  if (segments.some((segment) => segment.includes(':'))) {
    throw new ManifestPathError(
      `Manifest path "${raw}" must stay inside the plugin folder; it cannot contain ":".`
    )
  }
  return segments
}

export function findRootReadme(cwd: string): string | null {
  for (const entry of fs.readdirSync(cwd, { withFileTypes: true })) {
    if (entry.isFile() && README_RE.test(entry.name)) return entry.name
  }
  return null
}

function entryPointLabel(trail: string[]): string {
  const named = trail.filter((segment) => !INDEX_SEGMENT_RE.test(segment))
  return named.length === 0 ? 'entry point' : `${named.join('.')} entry point`
}

function collectEntryPoints(
  node: unknown,
  trail: string[],
  found: ManifestEntryPoint[]
): ManifestEntryPoint[] {
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectEntryPoints(item, [...trail, String(index)], found))
    return found
  }
  if (!node || typeof node !== 'object') return found
  for (const [key, value] of Object.entries(node)) {
    if (key === 'entryPoint' && typeof value === 'string') {
      found.push({ label: entryPointLabel(trail), path: value })
    } else {
      collectEntryPoints(value, [...trail, key], found)
    }
  }
  return found
}

export function manifestEntryPoints(manifest: unknown): ManifestEntryPoint[] {
  return collectEntryPoints(manifest, [], [])
}

function topSegment(entryPoint: string): string {
  return manifestPathSegments(entryPoint)[0] ?? ''
}

function manifestIconSegment(manifest: unknown): string | null {
  const icon = (manifest as { plugin?: { icon?: unknown } } | null)?.plugin?.icon
  if (typeof icon !== 'string' || classifyPluginIcon(icon) !== 'packaged-path') return null
  const segment = topSegment(icon)
  return segment && segment !== MANIFEST_MEMBER ? segment : null
}

function manifestTopSegments(manifest: unknown): string[] {
  const names = new Set<string>()
  for (const { path: entryPoint } of manifestEntryPoints(manifest)) {
    const segment = topSegment(entryPoint)
    if (segment && segment !== MANIFEST_MEMBER) names.add(segment)
  }
  const iconSegment = manifestIconSegment(manifest)
  if (iconSegment) names.add(iconSegment)
  return [...names]
}

export function assertSafeManifestPaths(manifest: unknown): void {
  manifestTopSegments(manifest)
}

export function collectFlatPackageEntries(cwd: string, manifest: unknown): string[] {
  const names = new Set([...manifestTopSegments(manifest), ...CONVENTIONAL_DIRS])
  return [...names].filter((name) => fs.existsSync(path.join(cwd, name)))
}

export function collectPackageEntries(cwd: string, manifest: unknown): string[] {
  const names = new Set<string>()
  if (isTypeScriptProject(cwd)) names.add('dist')
  for (const name of manifestTopSegments(manifest)) names.add(name)
  for (const dir of CONVENTIONAL_DIRS) names.add(dir)
  const entries = [...names].filter((name) => fs.existsSync(path.join(cwd, name)))
  const readme = findRootReadme(cwd)
  if (readme) entries.push(readme)
  return entries
}

const BUILD_INPUTS = new Set([
  'node_modules',
  'src',
  'tsconfig.json',
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
])

const AMCPLUGIN_RE = /\.amcplugin$/i

export function unshippedTopLevelEntries(cwd: string, manifest: unknown): string[] {
  const shipped = new Set(collectPackageEntries(cwd, manifest))
  const left: string[] = []
  for (const entry of fs.readdirSync(cwd, { withFileTypes: true })) {
    const name = entry.name
    if (shipped.has(name) || name === MANIFEST_MEMBER) continue
    if (BUILD_INPUTS.has(name) || name.startsWith('.')) continue
    if (entry.isFile() && AMCPLUGIN_RE.test(name)) continue
    left.push(name)
  }
  return left
}

export function entryPointShips(
  cwd: string,
  manifest: unknown,
  entryPoint: string
): { ships: boolean; entries: string[] } {
  const entries = collectPackageEntries(cwd, manifest)
  return { ships: entries.includes(topSegment(entryPoint)), entries }
}

export function missingPackagedEntryPoints(cwd: string, manifest: unknown): ManifestEntryPoint[] {
  const entries = collectPackageEntries(cwd, manifest)
  return manifestEntryPoints(manifest).filter(
    ({ path: entryPoint }) =>
      !entries.includes(topSegment(entryPoint)) || !fs.existsSync(path.join(cwd, entryPoint))
  )
}

export type EntryPointState = 'built' | 'unbuilt' | 'stale' | 'missing'

export function entryPointState(
  cwd: string,
  entryPoint: string,
  compiledFromTs = false
): { state: EntryPointState; source: string; buildDir: string } {
  const segments = manifestPathSegments(entryPoint)
  const buildDir = segments[0] ?? ''
  const sourceSegments = buildDir === 'dist' ? segments.slice(1) : segments
  const mapped = ['src', ...sourceSegments].join('/')
  const source = compiledFromTs ? mapped.replace(/\.js$/, '.ts') : mapped
  const exists = (rel: string) => fs.existsSync(path.join(cwd, rel))
  if (exists(entryPoint)) return { state: 'built', source, buildDir }
  if (!exists(source)) return { state: 'missing', source, buildDir }
  return { state: exists(buildDir) ? 'stale' : 'unbuilt', source, buildDir }
}

export function resolveBannedScanDirs(cwd: string, manifest: unknown): string[] {
  return collectPackageEntries(cwd, manifest)
    .map((entry) => path.join(cwd, entry))
    .filter(isBannedScanTarget)
}

export function copyNonTsFiles(src: string, dest: string): void {
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    if (entry.isSymbolicLink()) {
      throw new Error(
        `Cannot copy link "${srcPath}" into the build. Replace it with a real file or folder and build again.`
      )
    }
    if (entry.isDirectory()) {
      copyNonTsFiles(srcPath, destPath)
    } else if (!entry.name.endsWith('.ts')) {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}
