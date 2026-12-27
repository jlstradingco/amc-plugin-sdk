import { Command } from 'commander'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { info, actionableError, manifestNotFound } from '../lib/output.js'
import { resolveInstalledPackageFile } from '../lib/node-modules-package.js'

const PLUGIN_CONFIG_FILENAMES = [
  'vitest.config.ts',
  'vitest.config.mts',
  'vitest.config.cts',
  'vitest.config.js',
  'vitest.config.mjs',
  'vitest.config.cjs',
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.cts',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.cjs',
]

export const FALLBACK_CONFIG_SOURCE = 'export default {}\n'

const FALLBACK_CONFIG_NAME = 'vitest.config.mjs'
const FALLBACK_TEMP_PREFIX = 'omniscio-plugin-test-'
const HELD_SIGNALS: NodeJS.Signals[] = ['SIGINT', 'SIGTERM']

export interface VitestInvocation {
  args: string[]
  tempDir: string | null
}

function findLocalVitest(cwd: string): string | null {
  const bin = process.platform === 'win32' ? 'vitest.CMD' : 'vitest'
  let dir = path.resolve(cwd)
  for (;;) {
    const candidate = path.join(dir, 'node_modules', '.bin', bin)
    if (fs.existsSync(candidate)) return candidate
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

export function resolveVitestEntrypoint(cwd: string): string | null {
  return resolveInstalledPackageFile(cwd, 'vitest', 'vitest.mjs')
}

export function hasInstalledVitest(cwd: string): boolean {
  return resolveVitestEntrypoint(cwd) !== null || findLocalVitest(cwd) !== null
}

function windowsCmdQuote(value: string): string {
  if (value === '') return '""'
  return /[\s"&|<>^]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export interface VitestExecutable {
  command: string
  args: string[]
}

export function resolveVitestExecutable(cwd: string, invocation: VitestInvocation): VitestExecutable {
  const entry = resolveVitestEntrypoint(cwd)
  if (entry) return { command: process.execPath, args: [entry, ...invocation.args] }

  const shim = findLocalVitest(cwd)
  if (!shim) {
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
    return { command: npx, args: ['vitest', ...invocation.args] }
  }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(shim)) {
    const line = [shim, ...invocation.args].map(windowsCmdQuote).join(' ')
    return { command: 'cmd.exe', args: ['/c', line] }
  }
  return { command: shim, args: invocation.args }
}

export function findPluginConfig(pluginDir: string): string | null {
  for (const name of PLUGIN_CONFIG_FILENAMES) {
    const candidate = path.join(pluginDir, name)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

interface ConfigSource {
  configPath: string
  tempDir: string | null
}

function createFallbackConfig(): ConfigSource {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), FALLBACK_TEMP_PREFIX))
  const configPath = path.join(tempDir, FALLBACK_CONFIG_NAME)
  try {
    fs.writeFileSync(configPath, FALLBACK_CONFIG_SOURCE)
    return { configPath, tempDir }
  } catch (error) {
    removeTempDir(tempDir)
    throw error
  }
}

export function buildVitestInvocation(
  pluginDir: string,
  mode: 'run' | 'watch',
  patterns: string[]
): VitestInvocation {
  const ownConfig = findPluginConfig(pluginDir)
  const source = ownConfig ? { configPath: ownConfig, tempDir: null } : createFallbackConfig()
  const args = [mode, '--root', pluginDir, '--config', source.configPath, ...patterns]
  return { args, tempDir: source.tempDir }
}

export function cleanupInvocation(invocation: VitestInvocation): void {
  if (invocation.tempDir) removeTempDir(invocation.tempDir)
}

function removeTempDir(tempDir: string): void {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true })
  } catch {
    return
  }
}

function holdTermination(): () => void {
  const ignore = () => undefined
  for (const signal of HELD_SIGNALS) process.on(signal, ignore)
  return () => {
    for (const signal of HELD_SIGNALS) process.off(signal, ignore)
  }
}

function exitCodeFor(result: { status: number | null; signal: NodeJS.Signals | null }): number {
  if (result.status !== null) return result.status
  if (!result.signal) return 1
  return 128 + (os.constants.signals[result.signal] ?? 0)
}

export function buildTestCommand(): Command {
  return new Command('test')
    .description('Run the plugin test suite with vitest')
    .option('--watch', 'Run vitest in watch mode')
    .option('--strict', 'Fail when vitest is not installed locally instead of falling back to npx')
    .argument('[patterns...]', 'Optional test file patterns to filter')
    .action((patterns: string[], opts: { watch?: boolean; strict?: boolean }) => {
      const cwd = process.cwd()

      if (!fs.existsSync(path.join(cwd, 'manifest.json'))) {
        manifestNotFound()
      }

      const mode = opts.watch ? 'watch' : 'run'

      let invocation: VitestInvocation
      try {
        invocation = buildVitestInvocation(cwd, mode, patterns)
      } catch {
        actionableError(
          'Could not create a temporary vitest config',
          "Make sure your system temp folder is writable, then run 'omniscio-plugin test' again."
        )
        process.exit(1)
      }

      if (opts.strict === true && !hasInstalledVitest(cwd)) {
        cleanupInvocation(invocation)
        actionableError(
          'Vitest is not installed locally',
          "Add it as a devDependency ('pnpm add -D vitest'), or re-run without --strict to use npx."
        )
        process.exit(1)
      }

      const executable = resolveVitestExecutable(cwd, invocation)

      info(`Running tests (${mode})...`)
      const releaseTermination = holdTermination()
      const result = spawnSync(executable.command, executable.args, { cwd, stdio: 'inherit' })
      cleanupInvocation(invocation)
      releaseTermination()

      if (result.error) {
        actionableError(
          'Could not run vitest',
          "Add it to your plugin: 'pnpm add -D vitest', then re-run 'omniscio-plugin test'."
        )
        process.exit(1)
      }

      process.exit(exitCodeFor(result))
    })
}
