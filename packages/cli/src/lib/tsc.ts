import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { resolveInstalledPackageFile } from './node-modules-package.js'

const TYPESCRIPT_BIN = 'bin/tsc'

export interface TypeScriptRunOptions {
  strict?: boolean
  onFallback?: () => void
}

export interface NpxResolutionOptions {
  execPath?: string
  env?: NodeJS.ProcessEnv
}

export class TypeScriptNotInstalledError extends Error {
  constructor() {
    super("Run 'npm install' in the plugin folder first — the plugin's own TypeScript is the only compiler this runs.")
    this.name = 'TypeScriptNotInstalledError'
  }
}

export function resolveTypeScriptBinary(cwd: string): string {
  const binary = resolveInstalledPackageFile(cwd, 'typescript', TYPESCRIPT_BIN)
  if (binary === null) throw new TypeScriptNotInstalledError()
  return binary
}

function realExisting(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null
  return fs.realpathSync(filePath)
}

function addCandidate(candidates: string[], seen: Set<string>, candidate: string): void {
  const normalized = path.resolve(candidate)
  if (seen.has(normalized)) return
  seen.add(normalized)
  candidates.push(normalized)
}

function addNpxCandidatesFromNode(candidates: string[], seen: Set<string>, execPath: string): void {
  const realExec = realExisting(execPath)
  if (realExec === null) return
  const nodeDir = path.dirname(realExec)
  addCandidate(candidates, seen, path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npx-cli.js'))
  addCandidate(candidates, seen, path.resolve(nodeDir, '..', 'node_modules', 'npm', 'bin', 'npx-cli.js'))
  addCandidate(candidates, seen, path.resolve(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'))
}

function addNpxCandidatesFromEnv(candidates: string[], seen: Set<string>, env: NodeJS.ProcessEnv): void {
  if (env.npm_execpath) {
    addCandidate(candidates, seen, path.join(path.dirname(env.npm_execpath), 'npx-cli.js'))
  }
  const pathText = env.PATH ?? env.Path ?? env.path ?? ''
  for (const rawDir of String(pathText).split(path.delimiter)) {
    if (!rawDir) continue
    addCandidate(candidates, seen, path.join(rawDir, 'node_modules', 'npm', 'bin', 'npx-cli.js'))
    addCandidate(candidates, seen, path.resolve(rawDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'))
  }
}

export function resolveNpxCliScript(options: NpxResolutionOptions = {}): string | null {
  const execPath = options.execPath ?? process.execPath
  const env = options.env ?? process.env
  const candidates: string[] = []
  const seen = new Set<string>()
  addNpxCandidatesFromNode(candidates, seen, execPath)
  addNpxCandidatesFromEnv(candidates, seen, env)
  for (const candidate of candidates) {
    const real = realExisting(candidate)
    if (real !== null) return real
  }
  const pathText = env.PATH ?? env.Path ?? env.path ?? ''
  for (const rawDir of String(pathText).split(path.delimiter)) {
    if (!rawDir) continue
    const real = realExisting(path.join(rawDir, 'npx'))
    if (real !== null && /\.(?:[cm]?js)$/i.test(real)) return real
  }
  return null
}

function runNpxTypeScript(cwd: string, args: string[], stdio: 'inherit' | 'pipe'): void {
  const npxCli = resolveNpxCliScript()
  if (npxCli === null) {
    throw new Error("TypeScript is not installed in the plugin folder and npm's npx CLI could not be found for this Node installation.")
  }
  execFileSync(process.execPath, [npxCli, 'tsc', ...args], { cwd, stdio, windowsHide: true })
}

export function runTypeScript(
  cwd: string,
  args: string[],
  stdio: 'inherit' | 'pipe',
  options: TypeScriptRunOptions = {}
): void {
  try {
    const binary = resolveTypeScriptBinary(cwd)
    execFileSync(process.execPath, [binary, ...args], { cwd, stdio, windowsHide: true })
  } catch (err) {
    if (!(err instanceof TypeScriptNotInstalledError) || options.strict === true) throw err
    options.onFallback?.()
    runNpxTypeScript(cwd, args, stdio)
  }
}
