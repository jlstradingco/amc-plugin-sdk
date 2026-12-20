import { existsSync, realpathSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'

const TOOL_ENTRIES = Object.freeze({
  npm: Object.freeze({ packageDir: 'npm', scripts: Object.freeze(['bin/npm-cli.js']) }),
  npx: Object.freeze({ packageDir: 'npm', scripts: Object.freeze(['bin/npx-cli.js']) }),
  pnpm: Object.freeze({
    packageDir: 'pnpm',
    scripts: Object.freeze(['bin/pnpm.mjs', 'bin/pnpm.cjs', 'dist/pnpm.cjs', 'pnpm.cjs'])
  })
})

function realExisting(filePath) {
  if (!filePath || !existsSync(filePath)) return null
  return realpathSync(filePath)
}

function addCandidate(roots, seen, candidate) {
  const normalized = resolve(candidate)
  if (seen.has(normalized)) return
  seen.add(normalized)
  roots.push(normalized)
}

function localPackageRoots(cwd, packageDir) {
  const roots = []
  const seen = new Set()
  let current = resolve(cwd)
  for (;;) {
    addCandidate(roots, seen, join(current, 'node_modules', packageDir))
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return { roots, seen }
}

function addNodeAndEnvironmentRoots(roots, seen, packageDir, options) {
  const execPath = options.execPath ?? process.execPath
  const realExec = realExisting(execPath)
  if (realExec) {
    const nodeDir = dirname(realExec)
    addCandidate(roots, seen, join(nodeDir, 'node_modules', packageDir))
    addCandidate(roots, seen, resolve(nodeDir, '..', 'lib', 'node_modules', packageDir))
    addCandidate(roots, seen, resolve(nodeDir, '..', 'node_modules', packageDir))
  }
  const env = options.env ?? process.env
  const prefixes = [env.npm_config_prefix, env.NPM_CONFIG_PREFIX, env.PNPM_HOME].filter(Boolean)
  for (const prefix of prefixes) {
    addCandidate(roots, seen, join(prefix, 'node_modules', packageDir))
    addCandidate(roots, seen, join(prefix, 'lib', 'node_modules', packageDir))
  }
  const pathText = env.PATH ?? env.Path ?? env.path ?? ''
  for (const rawDir of String(pathText).split(delimiter)) {
    if (!rawDir) continue
    addCandidate(roots, seen, join(rawDir, 'node_modules', packageDir))
    addCandidate(roots, seen, resolve(rawDir, '..', 'lib', 'node_modules', packageDir))
  }
}

function pathLinkScript(command, options) {
  const env = options.env ?? process.env
  const pathText = env.PATH ?? env.Path ?? env.path ?? ''
  for (const rawDir of String(pathText).split(delimiter)) {
    if (!rawDir) continue
    const real = realExisting(join(rawDir, command))
    if (real && /\.(?:[cm]?js)$/i.test(real)) return real
  }
  return null
}

function packageScriptTarget(packageRoot, entries) {
  if (!entries || !existsSync(join(packageRoot, 'package.json'))) return null
  for (const script of entries.scripts) {
    const real = realExisting(join(packageRoot, script))
    if (real) return { kind: 'node', script: real }
  }
  return null
}

export function resolveNodeToolEntry(command, options = {}) {
  const spec = TOOL_ENTRIES[command]
  if (!spec) return null
  const cwd = options.cwd ?? process.cwd()
  const { roots, seen } = localPackageRoots(cwd, spec.packageDir)
  addNodeAndEnvironmentRoots(roots, seen, spec.packageDir, options)
  for (const root of roots) {
    const target = packageScriptTarget(root, spec)
    if (target) return target
  }
  const linked = pathLinkScript(command, options)
  if (linked) return { kind: 'node', script: linked }
  return null
}

export function toolLaunchPlan(command, args, options = {}) {
  const target = resolveNodeToolEntry(command, options)
  if (target?.kind === 'node') {
    return {
      file: options.execPath ?? process.execPath,
      argv: [target.script, ...args],
      resolved: true
    }
  }
  return { file: command, argv: [...args], resolved: false }
}
