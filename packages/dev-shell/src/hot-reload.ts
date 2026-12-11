import chokidar from 'chokidar'
import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'

const PLUGIN_CLI_ENTRY_ENV = 'AMC_PLUGIN_CLI_ENTRY'

function runCommand(command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd: options.cwd, env: options.env, stdio: 'pipe' }, (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

export async function runPluginBuild(pluginDir: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const cliEntry = env[PLUGIN_CLI_ENTRY_ENV]
  if (cliEntry) {
    await runCommand(process.execPath, [cliEntry, 'build'], {
      cwd: pluginDir,
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' }
    })
    return
  }
  const command = process.platform === 'win32' ? 'cmd' : 'npx'
  const args =
    process.platform === 'win32'
      ? ['/c', 'npx', '--no-install', 'amc-plugin', 'build']
      : ['--no-install', 'amc-plugin', 'build']
  await runCommand(command, args, { cwd: pluginDir, env })
}

export interface HotReloadCallbacks {
  onUiChange(): void
  onBackendChange(): void
  onManifestChange(): void
}

export type ChangeKind = 'ui' | 'backend' | 'manifest'

const IGNORED_SEGMENTS = ['node_modules', 'dist']
const REBUILD_DEBOUNCE_MS = 300
const MANIFEST_FILE = 'manifest.json'

interface UiManifest {
  ui?: { entryPoint?: unknown; widget?: { entryPoint?: unknown } }
  backend?: { entryPoint?: unknown }
}

function segmentsOf(relativePath: string): string[] {
  return relativePath.split(/[\\/]+/).filter((segment) => segment.length > 0)
}

export function isIgnoredPath(relativePath: string): boolean {
  return segmentsOf(relativePath).some((segment) => IGNORED_SEGMENTS.includes(segment))
}

function hasSegmentPair(segments: string[], first: string, second: string): boolean {
  return segments.some((segment, i) => segment === first && segments[i + 1] === second)
}

function isInside(relativePath: string, uiPath: string): boolean {
  const target = segmentsOf(relativePath).join('/')
  return target === uiPath || target.startsWith(`${uiPath}/`)
}

export function classifyChange(
  relativePath: string,
  uiPaths: readonly string[] = [],
): ChangeKind | null {
  if (isIgnoredPath(relativePath)) return null
  const segments = segmentsOf(relativePath)
  if (segments.join('/') === MANIFEST_FILE) return 'manifest'
  if (uiPaths.some((uiPath) => isInside(relativePath, uiPath))) return 'ui'
  if (hasSegmentPair(segments, 'src', 'backend')) return 'backend'
  return 'ui'
}

function uiWatchPath(entry: unknown): string | null {
  if (typeof entry !== 'string' || entry.length === 0) return null
  const normalised = path.posix.normalize(entry.replace(/\\/g, '/'))
  if (normalised.startsWith('..') || path.posix.isAbsolute(normalised)) return null
  const dir = path.posix.dirname(normalised)
  const target = dir === '.' ? normalised : dir
  const first = segmentsOf(target)[0]
  return first === 'src' || isIgnoredPath(target) ? null : target
}

export function uiWatchPaths(manifest: UiManifest): string[] {
  const entries = [manifest.ui?.entryPoint, manifest.ui?.widget?.entryPoint]
  const paths = entries.map(uiWatchPath).filter((p): p is string => p !== null)
  return [...new Set(paths)]
}

function readUiManifest(manifestPath: string): UiManifest {
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as UiManifest
  } catch {
    return {}
  }
}

function newestMtime(root: string, pluginDir: string): number {
  if (!fs.existsSync(root)) return 0
  let newest = 0
  const stack = [root]
  while (stack.length > 0) {
    const current = stack.pop()
    if (!current) continue
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (!isIgnoredPath(path.relative(pluginDir, full))) stack.push(full)
        continue
      }
      try {
        newest = Math.max(newest, fs.statSync(full).mtimeMs)
      } catch {
        continue
      }
    }
  }
  return newest
}

export function needsStartupBuild(pluginDir: string): boolean {
  const src = path.join(pluginDir, 'src')
  if (!fs.existsSync(src)) return false
  const dist = path.join(pluginDir, 'dist')
  if (!fs.existsSync(dist)) return true
  return newestMtime(src, pluginDir) > newestMtime(dist, pluginDir)
}

async function rebuild(
  pluginDir: string,
  callbacks: HotReloadCallbacks,
  type: ChangeKind
): Promise<void> {
  try {
    console.log(`[hot-reload] Recompiling (${type} change)...`)
    await runPluginBuild(pluginDir)
    if (type === 'manifest') callbacks.onManifestChange()
    else if (type === 'ui') callbacks.onUiChange()
    else callbacks.onBackendChange()
  } catch (err) {
    console.error('[hot-reload] Build failed:', err)
  }
}

function createRebuilder(pluginDir: string, callbacks: HotReloadCallbacks): (type: ChangeKind) => void {
  let rebuildTimeout: ReturnType<typeof setTimeout> | null = null
  let pending: ChangeKind | null = null
  return (type) => {
    pending = type
    if (rebuildTimeout) clearTimeout(rebuildTimeout)
    rebuildTimeout = setTimeout(() => {
      rebuildTimeout = null
      const next = pending
      pending = null
      if (next) void rebuild(pluginDir, callbacks, next)
    }, REBUILD_DEBOUNCE_MS)
  }
}

function startupKind(manifestPath: string): ChangeKind {
  const manifest = readUiManifest(manifestPath)
  return typeof manifest.backend?.entryPoint === 'string' ? 'backend' : 'ui'
}

export function startHotReload(pluginDir: string, callbacks: HotReloadCallbacks) {
  const manifestPath = path.join(pluginDir, MANIFEST_FILE)
  const uiPaths = uiWatchPaths(readUiManifest(manifestPath))
  const scheduleRebuild = createRebuilder(pluginDir, callbacks)
  const watched = [
    path.join(pluginDir, 'src'),
    manifestPath,
    ...uiPaths.map((uiPath) => path.join(pluginDir, uiPath)),
  ]

  const watcher = chokidar.watch(watched, {
    ignoreInitial: true,
    ignored: (candidate: string) => isIgnoredPath(path.relative(pluginDir, candidate)),
  })

  const onFileEvent = (filePath: string): void => {
    const kind = classifyChange(path.relative(pluginDir, filePath), uiPaths)
    if (kind) scheduleRebuild(kind)
  }

  watcher.on('change', onFileEvent)
  watcher.on('add', onFileEvent)
  watcher.on('unlink', onFileEvent)

  if (needsStartupBuild(pluginDir)) {
    console.log('[hot-reload] Build output is older than the source - rebuilding before watching')
    void rebuild(pluginDir, callbacks, startupKind(manifestPath))
  }

  return () => watcher.close()
}
