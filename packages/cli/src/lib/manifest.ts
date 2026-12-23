import * as fs from 'node:fs'
import * as path from 'node:path'
import { actionableError, manifestNotFound } from './output.js'

export interface ManifestData {
  plugin?: {
    id?: string
    name?: string
    version?: string
    icon?: string
    author?: string
    category?: string
    tags?: string[]
    license?: { type?: string }
    screenshots?: unknown
    links?: unknown
  }
  sdkVersion?: string
  permissions?: string[]
  storage?: {
    collections?: Record<string, { columns?: Record<string, unknown>; indexes?: unknown[] }>
  }
  backend?: { entryPoint?: string }
  cron?: { jobs?: Array<{ id?: string; schedule?: string }> }
  cli?: { endpoints?: unknown[] }
  settings?: unknown[]
  ui?: {
    entryPoint?: string
    widget?: { entryPoint?: string }
    overlay?: { entryPoint?: string }
    trayPopup?: { entryPoint?: string }
    settingsPanel?: { entryPoint?: string }
    windows?: Record<string, { entryPoint?: string }>
  }
  [key: string]: unknown
}

export type ManifestReadResult =
  | { kind: 'ok'; manifest: ManifestData }
  | { kind: 'missing' }
  | { kind: 'unreadable'; error: string }

const MANIFEST_FILE = 'manifest.json'
const FIX_JSON_SUGGESTION = 'Fix the JSON in manifest.json, then run this command again.'

function isManifestObject(value: unknown): value is ManifestData {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readManifestFile(cwd: string): ManifestReadResult {
  const manifestPath = path.join(cwd, MANIFEST_FILE)
  if (!fs.existsSync(manifestPath)) return { kind: 'missing' }
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))
  } catch {
    return { kind: 'unreadable', error: 'manifest.json is not valid JSON.' }
  }
  if (!isManifestObject(parsed)) {
    return { kind: 'unreadable', error: 'manifest.json must contain a JSON object.' }
  }
  return { kind: 'ok', manifest: parsed }
}

export function missingUiBlockMessage(manifest: ManifestData): string | null {
  const ui = manifest.ui
  if (ui !== null && typeof ui === 'object' && !Array.isArray(ui)) return null
  return 'manifest.json is missing the required "ui" block. Add "ui": {} to manifest.json.'
}

export function reportUnreadableManifest(error: string): void {
  actionableError(error, FIX_JSON_SUGGESTION)
}

export function readManifestOrExit(cwd: string): ManifestData {
  const result = readManifestFile(cwd)
  if (result.kind === 'missing') manifestNotFound()
  if (result.kind === 'unreadable') {
    reportUnreadableManifest(result.error)
    process.exit(1)
  }
  return result.manifest
}
