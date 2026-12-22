import * as fs from 'node:fs'
import * as path from 'node:path'
import { isBuiltin } from 'node:module'
import { buildSync } from 'esbuild'
import { actionableError, warn } from './output.js'
import { copyNonTsFiles } from './project.js'
import { classicParseError, listHtmlFiles, resolvePageScripts } from './page-scripts.js'
import { runTypeScript, TypeScriptNotInstalledError } from './tsc.js'

const UI_SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']
const BACKEND_SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const UI_BUNDLE_TARGET = 'es2022'
const BACKEND_BUNDLE_TARGET = 'node18'
const BUILD_DIR = 'dist'
const MANIFEST_FILE = 'manifest.json'
const STAGING_PREFIX = '.omniscio-build-'
const BACKUP_PREFIX = '.omniscio-build-old-'
const AMCPLUGIN_RE = /\.amcplugin$/i
const UMD_GUARD_RE = /\btypeof\s+(?:exports|module|define|require)\b/
const CJS_REQUIRE_RE = /\brequire\s*\(\s*['"]/
const CJS_EXPORT_RE = /\bmodule\.exports\b|\bexports\.[A-Za-z_$][\w$]*\s*=|\bexports\[\s*['"][^'"]+['"]\s*\]\s*=|\bObject\.defineProperty\s*\(\s*exports\b/
const LINK_TAG_RE = /<link\b([^>]*)>/gi
const HREF_ATTR_RE = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
const NON_RELATIVE_HREF_RE = /^(?:[a-z][a-z0-9+.-]*:|\/)/i
const IMPORT_SPECIFIER_PATTERNS = [
  /\bimport\s+(?:[^;]*?\bfrom\s+)?["']([^"'\n]+)["']/g,
  /\bexport\s+[^;]*?\bfrom\s+["']([^"'\n]+)["']/g,
  /\bimport\s*\(\s*["']([^"'\n]+)["']\s*\)/g,
  /\b(?:require|__require)\s*\(\s*["']([^"'\n]+)["']\s*\)/g
]

export interface UiBundle {
  entry: string
  outfile: string
}

export type CompileRunner = (cwd: string, outDir?: string) => void

export interface CompileOptions {
  strict?: boolean
  onFallback?: () => void
}

function runTscWith(options: CompileOptions): CompileRunner {
  return (cwd, outDir) => {
    const args = outDir ? ['--outDir', outDir] : []
    runTypeScript(cwd, args, 'inherit', {
      ...options,
      onFallback:
        options.onFallback ??
        (() => {
          warn('Local TypeScript is not installed; using npx tsc (legacy fallback). Install typescript in your plugin and pass --strict to fail instead.')
        })
    })
  }
}

function uiSourceFor(srcUi: string, distUi: string, script: string): string | null {
  const stem = path.join(srcUi, path.relative(distUi, script)).replace(/\.m?js$/, '')
  const candidates = UI_SOURCE_EXTENSIONS.map((ext) => stem + ext)
  return candidates.find((file) => fs.existsSync(file)) ?? null
}

function isCommonJsScript(code: string): boolean {
  if (UMD_GUARD_RE.test(code)) return false
  return CJS_REQUIRE_RE.test(code) || CJS_EXPORT_RE.test(code)
}

function needsBundling(script: string): boolean {
  if (!fs.existsSync(script)) return true
  const code = fs.readFileSync(script, 'utf-8')
  return classicParseError(code, script) !== null || isCommonJsScript(code)
}

export function planUiBundles(cwd: string, distDir: string = path.join(cwd, BUILD_DIR)): UiBundle[] {
  const srcUi = path.join(cwd, 'src', 'ui')
  const distUi = path.join(distDir, 'ui')
  const scripts = new Set(listHtmlFiles(distUi).flatMap((page) => resolvePageScripts(distUi, page)))
  return [...scripts].filter(needsBundling).flatMap((outfile) => {
    const entry = uiSourceFor(srcUi, distUi, outfile)
    return entry ? [{ entry, outfile }] : []
  })
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

function pageAlreadyLinksStylesheet(html: string, page: string, cssFile: string): boolean {
  const expected = path.resolve(cssFile)
  for (const [, attrs] of html.matchAll(LINK_TAG_RE)) {
    const match = HREF_ATTR_RE.exec(attrs)
    const href = (match ? (match[1] ?? match[2] ?? match[3] ?? '') : '').trim()
    if (!href || NON_RELATIVE_HREF_RE.test(href)) continue
    const resolved = path.resolve(path.dirname(page), href.split(/[?#]/)[0])
    if (resolved === expected) return true
  }
  return false
}

function insertStylesheetLink(html: string, href: string): string {
  const link = `<link rel="stylesheet" href="${escapeAttribute(href)}">`
  const headEnd = /<\/head\s*>/i
  if (headEnd.test(html)) return html.replace(headEnd, (close) => `${link}\n${close}`)
  return `${link}\n${html}`
}

function linkStylesheetInPages(distDir: string, scriptOutfile: string, cssOutfile: string): void {
  for (const page of listHtmlFiles(distDir)) {
    if (!resolvePageScripts(distDir, page).includes(scriptOutfile)) continue
    const html = fs.readFileSync(page, 'utf-8')
    if (pageAlreadyLinksStylesheet(html, page, cssOutfile)) continue
    const href = path.relative(path.dirname(page), cssOutfile).split(path.sep).join('/')
    fs.writeFileSync(page, insertStylesheetLink(html, href))
  }
}

export function bundleUiScripts(cwd: string, distDir: string = path.join(cwd, BUILD_DIR)): UiBundle[] {
  const bundles = planUiBundles(cwd, distDir)
  for (const { entry, outfile } of bundles) {
    const result = buildSync({
      absWorkingDir: cwd,
      entryPoints: [entry],
      outfile,
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: UI_BUNDLE_TARGET,
      allowOverwrite: true,
      logLevel: 'error',
      metafile: true
    })
    const cssOutputs = Object.keys(result.metafile?.outputs ?? {})
      .filter((output) => output.endsWith('.css'))
      .map((output) => path.resolve(cwd, output))
    for (const cssOutfile of cssOutputs) linkStylesheetInPages(distDir, outfile, cssOutfile)
  }
  return bundles
}

function manifestBackendEntryPoint(cwd: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(cwd, MANIFEST_FILE), 'utf-8')) as {
      backend?: { entryPoint?: unknown }
    }
    const entryPoint = parsed?.backend?.entryPoint
    return typeof entryPoint === 'string' && entryPoint.trim() !== '' ? entryPoint.trim() : null
  } catch {
    return null
  }
}

function backendPaths(cwd: string, distDir: string, entryPoint: string): UiBundle | null {
  const segments = entryPoint.split(/[/\\]/).filter((segment) => segment !== '' && segment !== '.')
  if (segments[0] !== BUILD_DIR || segments.includes('..') || segments.length < 2) return null
  const inside = segments.slice(1)
  const outfile = path.join(distDir, ...inside)
  const relative = inside.join(path.sep)
  const ext = path.extname(relative)
  const stem = ext ? relative.slice(0, -ext.length) : relative
  const sourceBase = path.join(cwd, 'src', stem)
  const entry = BACKEND_SOURCE_EXTENSIONS.map((sourceExt) => sourceBase + sourceExt).find((file) =>
    fs.existsSync(file)
  )
  return entry ? { entry, outfile } : null
}

export function nonBuiltinImportsIn(code: string): string[] {
  const specifiers = new Set<string>()
  for (const pattern of IMPORT_SPECIFIER_PATTERNS) {
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(code)) !== null) {
      const specifier = match[1]
      if (specifier && !isBuiltin(specifier)) specifiers.add(specifier)
    }
  }
  return [...specifiers].sort()
}

export function assertOnlyBuiltinImports(code: string, relativeOutfile: string): void {
  const leftovers = nonBuiltinImportsIn(code)
  if (leftovers.length === 0) return
  const names = leftovers.map((specifier) => `"${specifier}"`).join(', ')
  const verb = leftovers.length === 1 ? 'is not a Node built-in module' : 'are not Node built-in modules'
  throw new Error(
    `Built backend ${relativeOutfile} still imports ${names}, which ${verb}. Only Node's own modules may stay outside the bundle, so the plugin would fail to start once installed.`
  )
}

function bundleBackend(cwd: string, distDir: string): UiBundle | null {
  const entryPoint = manifestBackendEntryPoint(cwd)
  if (!entryPoint) return null
  const paths = backendPaths(cwd, distDir, entryPoint)
  if (!paths) return null
  fs.mkdirSync(path.dirname(paths.outfile), { recursive: true })
  buildSync({
    absWorkingDir: cwd,
    entryPoints: [paths.entry],
    outfile: paths.outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: BACKEND_BUNDLE_TARGET,
    allowOverwrite: true,
    logLevel: 'error'
  })
  const code = fs.readFileSync(paths.outfile, 'utf-8')
  assertOnlyBuiltinImports(code, path.relative(cwd, paths.outfile))
  return paths
}

function lstatIfPresent(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

function isWithin(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

function distCanBeReplaced(cwd: string, distDir: string): boolean {
  const stat = lstatIfPresent(distDir)
  if (!stat) return true
  if (stat.isSymbolicLink()) return false
  try {
    return isWithin(fs.realpathSync(cwd), fs.realpathSync(distDir))
  } catch {
    return false
  }
}

function buildSuffix(): string {
  return `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function preserveAmcpluginFiles(fromDir: string, toDir: string, relative = ''): void {
  const current = relative ? path.join(fromDir, relative) : fromDir
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const entryRelative = relative ? path.join(relative, entry.name) : entry.name
    if (entry.isDirectory()) {
      preserveAmcpluginFiles(fromDir, toDir, entryRelative)
      continue
    }
    if (!entry.isFile() || !AMCPLUGIN_RE.test(entry.name)) continue
    const destination = path.join(toDir, entryRelative)
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.copyFileSync(path.join(fromDir, entryRelative), destination)
  }
}

function swapDist(cwd: string, distDir: string, stagingDir: string): void {
  const hadDist = lstatIfPresent(distDir) !== null
  const backup = hadDist ? path.join(cwd, `${BACKUP_PREFIX}${buildSuffix()}`) : null
  if (backup) fs.renameSync(distDir, backup)
  try {
    fs.renameSync(stagingDir, distDir)
  } catch (err) {
    if (backup) fs.renameSync(backup, distDir)
    throw err
  }
  if (!backup) return
  try {
    preserveAmcpluginFiles(backup, distDir)
  } finally {
    fs.rmSync(backup, { recursive: true, force: true })
  }
}

function compileInto(cwd: string, outputDir: string, runner: CompileRunner, outDirForRunner?: string): UiBundle[] {
  runner(cwd, outDirForRunner)
  const srcUi = path.join(cwd, 'src', 'ui')
  if (fs.existsSync(srcUi)) copyNonTsFiles(srcUi, path.join(outputDir, 'ui'))
  const uiBundles = bundleUiScripts(cwd, outputDir)
  const backend = bundleBackend(cwd, outputDir)
  return backend ? [...uiBundles, backend] : uiBundles
}

export function compilePlugin(cwd: string, run?: CompileRunner, options: CompileOptions = {}): UiBundle[] {
  const runner = run ?? runTscWith(options)
  const distDir = path.join(cwd, BUILD_DIR)
  if (!distCanBeReplaced(cwd, distDir)) return compileInto(cwd, distDir, runner)
  const stagingDir = fs.mkdtempSync(path.join(cwd, STAGING_PREFIX))
  try {
    const bundles = compileInto(cwd, stagingDir, runner, stagingDir)
    swapDist(cwd, distDir, stagingDir)
    return bundles.map((bundle) => ({
      ...bundle,
      outfile: path.join(distDir, path.relative(stagingDir, bundle.outfile))
    }))
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true })
    throw err
  }
}

export function compilePluginOrExit(cwd: string, options: CompileOptions = {}): UiBundle[] {
  try {
    return compilePlugin(cwd, undefined, options)
  } catch (err) {
    if (err instanceof TypeScriptNotInstalledError) {
      actionableError('TypeScript is not installed', err.message)
    } else {
      actionableError(err instanceof Error && err.message ? err.message : 'Build failed', 'Check the errors above and fix your source files.')
    }
    process.exit(1)
  }
}
