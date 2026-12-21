import type { WebContents } from 'electron'
import * as path from 'node:path'
import * as fs from 'node:fs'
import * as os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { validateSidebarItems, validateWidgetSpec } from '@omniscio/plugin-sdk'
import { createMockContext } from './mock-context.js'
import { callMockBridge, createMockBridge } from './mock-bridge.js'
import { BRIDGE_CHANNEL, buildPreloadSource, toastBannerScript } from './webview-guest.js'
import { startHotReload } from './hot-reload.js'
import { createPreviewState, widgetAccessProblem, widgetsFromManifest, type ManifestWidgetSource, type PreviewSnapshot, type PreviewState } from './preview-state.js'
import { renderPreviewScript, reloadPluginViewScript } from './shell-ui.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const pluginDir = process.argv[2] || process.cwd()
const manifestPath = path.join(pluginDir, 'manifest.json')

if (!fs.existsSync(manifestPath)) {
  console.error(`No manifest.json found at ${pluginDir}`)
  process.exit(1)
}

type ElectronModule = typeof import('electron')
type BrowserWindowType = import('electron').BrowserWindow

interface ShellManifest extends ManifestWidgetSource {
  plugin: { id: string; name?: string; version?: string }
  ui?: { entryPoint?: string; widgets?: unknown }
  backend?: { entryPoint?: string }
}

function readManifest(): ShellManifest {
  return JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))
}

function pluginVersionOf(source: ShellManifest): string {
  return source.plugin?.version ?? '0.0.0'
}

const manifest = readManifest()
let currentManifest = manifest
const pluginName = manifest.plugin?.name ?? manifest.plugin?.id ?? 'Unknown Plugin'
const pluginVersion = pluginVersionOf(manifest)

const PREVIEW_THROTTLE_MS = 250

let mainWindow: BrowserWindowType | null = null
let devSettings: Record<string, unknown> = {}
let deactivateBackend: (() => void) | null = null
let backendLoadId = 0

const preview: PreviewState = createPreviewState({
  widgets: widgetsFromManifest(manifest),
  validateWidgetSpec,
  validateSidebarItems,
  notify: drawPreview,
  throttleMs: PREVIEW_THROTTLE_MS,
  accessProblem: () => widgetAccessProblem(currentManifest),
})

function drawPreview(snapshot: PreviewSnapshot): void {
  mainWindow?.webContents.executeJavaScript(renderPreviewScript(snapshot)).catch(() => undefined)
}

function reloadDeclaredWidgets(): void {
  try {
    currentManifest = readManifest()
    preview.setDeclared(widgetsFromManifest(currentManifest))
  } catch (err) {
    console.error('[dev-shell] Manifest could not be read:', err)
  }
}

function loadDevSettings(): Record<string, unknown> {
  const settingsFile = path.join(pluginDir, 'amc-dev-settings.json')
  if (!fs.existsSync(settingsFile)) return {}
  try {
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'))
    console.log(`[dev-shell] Loaded dev settings from ${settingsFile}`)
    return settings
  } catch (err) {
    console.error(`[dev-shell] Failed to parse ${settingsFile}:`, err)
    return {}
  }
}

const PRELOAD_DIR_NAME = 'omniscio-dev-shell'

function writeWebviewPreload(): string {
  const dir = path.join(os.tmpdir(), PRELOAD_DIR_NAME)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'webview-preload.cjs')
  fs.writeFileSync(file, buildPreloadSource())
  return pathToFileURL(file).href
}

function serveMockBridge(ipcMain: ElectronModule['ipcMain']): void {
  let guest: WebContents | null = null
  const bridge = createMockBridge({
    settings: devSettings,
    preview,
    showToast: (opts) => {
      guest?.executeJavaScript(toastBannerScript(opts)).catch(() => undefined)
    },
  })
  ipcMain.handle(BRIDGE_CHANNEL, (event, namespace: string, method: string, args: unknown[]) => {
    guest = event.sender
    return callMockBridge(bridge, String(namespace), String(method), Array.isArray(args) ? args : [])
  })
}

function stopBackend(): void {
  const stop = deactivateBackend
  deactivateBackend = null
  if (!stop) return
  try {
    stop()
  } catch (err) {
    console.error('[dev-shell] Backend deactivation failed:', err)
  }
}

async function activateBackend(): Promise<void> {
  stopBackend()
  const entryPoint = currentManifest.backend?.entryPoint
  if (!entryPoint) return
  const backendPath = path.join(pluginDir, entryPoint)
  if (!fs.existsSync(backendPath)) return

  const loadId = ++backendLoadId
  const mockCtx = createMockContext({
    pluginId: currentManifest.plugin.id,
    pluginVersion: pluginVersionOf(currentManifest),
    logToConsole: true,
    dataDir: path.join(pluginDir, '.amc-dev'),
    settings: devSettings,
    preview,
  })

  try {
    const mod = await import(pathToFileURL(backendPath).href + '?v=' + Date.now())
    if (loadId !== backendLoadId) return
    const activateFn = mod.default || mod
    const backend = activateFn(mockCtx)
    deactivateBackend = typeof backend?.onDisable === 'function' ? () => backend.onDisable() : null
    if (backend?.onEnable) backend.onEnable()
    console.log(`[dev-shell] Backend activated for ${currentManifest.plugin.id}`)
  } catch (err) {
    console.error('[dev-shell] Backend activation failed:', err)
  }
}

async function loadElectron(): Promise<ElectronModule> {
  try {
    return await import('electron')
  } catch {
    console.error(
      '[dev-shell] Electron is not installed. It is an optional dependency of @omniscio/plugin-dev-shell.'
    )
    console.error('Install it beside the dev shell, then run the dev command again: npm install electron')
    process.exit(1)
  }
}

async function main(): Promise<void> {
  const { app, BrowserWindow, ipcMain } = await loadElectron()

  app.on('window-all-closed', () => app.quit())
  await app.whenReady()

  devSettings = loadDevSettings()
  serveMockBridge(ipcMain)
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: `Omniscio Plugin Dev Shell - ${pluginName} v${pluginVersion}`,
    webPreferences: {
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.webContents.on('did-finish-load', () => drawPreview(preview.snapshot()))

  const shellHtmlPath = path.join(__dirname, 'shell.html')
  mainWindow.loadFile(shellHtmlPath, {
    query: {
      pluginDir,
      pluginName,
      pluginVersion,
      entryPoint: manifest.ui?.entryPoint ?? '',
      preloadUrl: writeWebviewPreload(),
    },
  })

  await activateBackend()

  startHotReload(pluginDir, {
    onUiChange() {
      console.log('[dev-shell] UI changed - reloading webview')
      mainWindow?.webContents.executeJavaScript(reloadPluginViewScript()).catch(() => undefined)
    },
    onBackendChange() {
      console.log('[dev-shell] Backend changed - reactivating')
      void activateBackend()
    },
    onManifestChange() {
      console.log('[dev-shell] Manifest changed - refreshing the sidebar preview')
      reloadDeclaredWidgets()
      void activateBackend()
    },
  })
}

void main()
