import { Command } from 'commander'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { validateManifest } from '@omniscio/plugin-sdk'
import { ok, fail, info, warn, filePath, manifestNotFound, actionableError } from '../lib/output.js'
import { readManifestFile, reportUnreadableManifest } from '../lib/manifest.js'
import { isTypeScriptProject, assertSafeManifestPaths, ManifestPathError } from '../lib/project.js'
import { compilePlugin } from '../lib/compile.js'
import { installPluginToApp } from '../lib/install.js'
import { readCliToken, reloadPluginInAmc } from '../lib/amc-host.js'

interface InstallOptions {
  build: boolean
  reload: boolean
  watch?: boolean
}

const WATCH_IGNORE = new Set(['node_modules', '.git', 'dist', '.amcplugin'])

const WATCH_DEBOUNCE_MS = 150

export interface WatchRunner {
  request(): void
  stop(): void
}

export function createWatchRunner(
  task: () => Promise<void>,
  delayMs = WATCH_DEBOUNCE_MS
): WatchRunner {
  let timer: NodeJS.Timeout | null = null
  let running = false
  let rerunPending = false

  const start = (): void => {
    if (running) {
      rerunPending = true
      return
    }
    running = true
    void task().finally(() => {
      running = false
      if (rerunPending) {
        rerunPending = false
        start()
      }
    })
  }

  return {
    request() {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        start()
      }, delayMs)
    },
    stop() {
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}

export const installCommand = new Command('install')
  .description('Build and install this plugin into your local Omniscio, then hot-reload it')
  .option('--no-build', 'Skip the build (install files as-authored)')
  .option('--no-reload', 'Copy files only; do not hot-reload the running Omniscio')
  .option('-w, --watch', 'Re-install + hot-reload on every source change')
  .action(async (opts: InstallOptions) => {
    const cwd = process.cwd()
    const manifestPath = path.join(cwd, 'manifest.json')
    if (!fs.existsSync(manifestPath)) manifestNotFound()

    const runOnce = async (): Promise<boolean> => {
      const loaded = readManifestFile(cwd)
      if (loaded.kind === 'missing') {
        manifestNotFound()
      }
      if (loaded.kind === 'unreadable') {
        reportUnreadableManifest(loaded.error)
        return false
      }
      const manifest = loaded.manifest
      const result = validateManifest(manifest)
      if (!result.valid) {
        fail('Manifest validation failed:')
        result.errors.forEach((e) => console.error(`  - ${e}`))
        return false
      }
      try {
        assertSafeManifestPaths(manifest)
      } catch (err) {
        if (err instanceof ManifestPathError) {
          fail(err.message)
          return false
        }
        throw err
      }
      const pluginId = manifest.plugin?.id ?? ''

      if (opts.build && isTypeScriptProject(cwd)) {
        info('Building plugin...')
        try {
          compilePlugin(cwd)
        } catch {
          actionableError('Build failed', 'Fix the errors above and re-run.')
          return false
        }
      }

      const token = readCliToken()
      const target = await installPluginToApp(cwd, manifest, pluginId, { token }).catch((err: unknown) => {
        fail(err instanceof Error ? err.message : String(err))
        return null
      })
      if (target === null) return false
      ok(`Installed ${filePath(pluginId)} → ${filePath(target.destDir)}`)
      if (target.source === 'fallback') {
        warn(`Could not ask a running Omniscio for its plugins folder (${target.reason}).`)
        warn(`Copied into ${filePath(path.dirname(target.destDir))} — start Omniscio and re-run install so the plugin lands in the folder it reads.`)
      }

      if (!opts.reload) return true

      if (!token) {
        warn('Omniscio control token not found (~/.amc/cli-token or $AMC_CLI_TOKEN).')
        warn(
          target.source === 'app'
            ? 'Skipping hot-reload — restart Omniscio to pick up the changes.'
            : 'Skipping hot-reload — start Omniscio and re-run install.',
        )
        return true
      }
      const reload = await reloadPluginInAmc(pluginId, {
        token,
        sourceSessionId: process.env.AMC_SESSION_ID,
      })
      if (reload.ok) {
        if (target.source === 'app') {
          ok('Hot-reloaded in Omniscio')
        } else {
          warn('Reloaded the running Omniscio, but the files went to the fallback folder — re-run install once Omniscio answers so the plugin lands in the folder it reads.')
        }
      } else {
        warn(
          `Could not hot-reload (${reload.error}). ${target.source === 'app' ? 'Files are installed — restart Omniscio to pick them up.' : 'Start Omniscio and re-run install.'}`,
        )
      }
      return true
    }

    const first = await runOnce()

    if (!opts.watch) {
      if (!first) process.exit(1)
      return
    }

    info('Watching for changes — press Ctrl+C to stop')
    const runner = createWatchRunner(async () => {
      info('Change detected — reinstalling...')
      await runOnce()
    })

    fs.watch(cwd, { recursive: true }, (_event, filename) => {
      if (!filename) return
      const top = filename.split(/[/\\]/)[0]
      if (WATCH_IGNORE.has(top) || filename.endsWith('.amcplugin')) return
      runner.request()
    })
  })
