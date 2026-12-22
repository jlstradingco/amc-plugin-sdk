import * as fs from 'node:fs'
import * as path from 'node:path'

export interface PackagingProblem {
  message: string
  suggestion: string
}

const BUILD_DIR = 'dist'
const SOURCE_DIR = 'src'
const PACKAGE_JSON = 'package.json'
const NODE_MODULES = 'node_modules'
const TSCONFIG_RE = /^tsconfig.*\.json$/i
const LOCKFILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb']
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const BUILD_SUGGESTION =
  "Run 'omniscio-plugin build', then package again. Packing now would ship code that does not match your sources."

interface NewestFile {
  relative: string
  mtimeMs: number
}

function newestFile(dir: string, root: string): NewestFile | null {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return null
  }
  let newest: NewestFile | null = null
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = newestFile(full, root)
      if (nested && (!newest || nested.mtimeMs > newest.mtimeMs)) newest = nested
      continue
    }
    let mtimeMs: number
    try {
      mtimeMs = fs.statSync(full).mtimeMs
    } catch {
      continue
    }
    if (!newest || mtimeMs > newest.mtimeMs) {
      newest = { relative: path.relative(root, full).split(path.sep).join('/'), mtimeMs }
    }
  }
  return newest
}

function considerFile(cwd: string, file: string, current: NewestFile | null): NewestFile | null {
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile()) return current
    if (current && current.mtimeMs >= stat.mtimeMs) return current
    return { relative: path.relative(cwd, file).split(path.sep).join('/'), mtimeMs: stat.mtimeMs }
  } catch {
    return current
  }
}

function newestInput(cwd: string, sourceNewest: NewestFile): NewestFile {
  let newest: NewestFile | null = sourceNewest
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(cwd, { withFileTypes: true })
  } catch {
    entries = []
  }
  for (const entry of entries) {
    if (entry.isFile() && TSCONFIG_RE.test(entry.name)) {
      newest = considerFile(cwd, path.join(cwd, entry.name), newest)
    }
  }
  for (const lockfile of LOCKFILES) {
    newest = considerFile(cwd, path.join(cwd, lockfile), newest)
  }
  const modulesDir = path.join(cwd, NODE_MODULES)
  if (fs.existsSync(modulesDir)) {
    const library = newestFile(modulesDir, cwd)
    if (library && (!newest || library.mtimeMs > newest.mtimeMs)) newest = library
  }
  return newest ?? sourceNewest
}

function listRelativeFiles(dir: string, base: string, files: string[] = []): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return files
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) listRelativeFiles(full, base, files)
    else if (entry.isFile()) files.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return files
}

function sourceCandidatesFor(outputRelative: string): string[] {
  const candidates = new Set<string>([outputRelative])
  const withoutMap = outputRelative.replace(/\.map$/i, '')
  candidates.add(withoutMap)
  const base = /\.d\.[cm]?ts$/i.test(withoutMap)
    ? withoutMap.replace(/\.d\.[cm]?ts$/i, '')
    : withoutMap.replace(/\.[^./]+$/, '')
  if (base !== withoutMap) {
    for (const ext of SOURCE_EXTENSIONS) candidates.add(base + ext)
  }
  return [...candidates]
}

function findOrphanOutput(buildDir: string, sourceDir: string): string | null {
  for (const relative of listRelativeFiles(buildDir, buildDir)) {
    const candidates = sourceCandidatesFor(relative)
    const hasSource = candidates.some((candidate) => fs.existsSync(path.join(sourceDir, candidate)))
    if (!hasSource) return relative
  }
  return null
}

function orphanProblem(relative: string): PackagingProblem {
  return {
    message: `${BUILD_DIR}/${relative} has no matching file in ${SOURCE_DIR}/, so the build still carries output from a deleted source`,
    suggestion: BUILD_SUGGESTION
  }
}

export function staleBuild(cwd: string): PackagingProblem | null {
  const buildDir = path.join(cwd, BUILD_DIR)
  const sourceDir = path.join(cwd, SOURCE_DIR)
  if (!fs.existsSync(buildDir) || !fs.existsSync(sourceDir)) return null

  const sourceNewest = newestFile(sourceDir, cwd)
  const output = newestFile(buildDir, cwd)
  if (!sourceNewest) {
    if (!output) return null
    const orphan = findOrphanOutput(buildDir, sourceDir)
    return orphan ? orphanProblem(orphan) : null
  }
  const newest = newestInput(cwd, sourceNewest)
  if (output && output.mtimeMs < newest.mtimeMs) {
    return {
      message: `${BUILD_DIR}/ is older than ${newest.relative}, so the build no longer matches your sources`,
      suggestion: BUILD_SUGGESTION
    }
  }
  if (!output) {
    return {
      message: `${BUILD_DIR}/ is empty although ${sourceNewest.relative} exists, so there is no build output to package`,
      suggestion: BUILD_SUGGESTION
    }
  }
  const orphan = findOrphanOutput(buildDir, sourceDir)
  return orphan ? orphanProblem(orphan) : null
}

function packageJsonVersion(cwd: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(cwd, PACKAGE_JSON), 'utf-8'))
    return typeof parsed?.version === 'string' ? parsed.version : null
  } catch {
    return null
  }
}

export function versionMismatch(cwd: string, manifestVersion: string): PackagingProblem | null {
  const packageVersion = packageJsonVersion(cwd)
  if (!packageVersion || !manifestVersion || packageVersion === manifestVersion) return null
  return {
    message: `${PACKAGE_JSON} is version ${packageVersion} but manifest.json declares ${manifestVersion}`,
    suggestion: `Set package.json and manifest.json to the same version, rebuild, then package again.`
  }
}

export function packagingProblems(cwd: string, manifestVersion: string): PackagingProblem[] {
  return [versionMismatch(cwd, manifestVersion), staleBuild(cwd)].filter(
    (problem): problem is PackagingProblem => problem !== null
  )
}
