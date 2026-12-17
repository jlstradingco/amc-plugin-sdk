import * as fs from 'node:fs'
import * as path from 'node:path'

const BANNED_MODULES = [
  'electron',
  'better-sqlite3',
  'worker_threads',
  'node:worker_threads',
  'child_process',
  'node:child_process',
]

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

interface BannedModuleMatcher {
  module: string
  patterns: RegExp[]
}

export const BANNED_MODULE_MATCHERS: BannedModuleMatcher[] = BANNED_MODULES.map((module) => {
  const mod = escapeRegExp(module)
  return {
    module,
    patterns: [
      new RegExp(`\\(\\s*['"]${mod}['"]\\s*\\)`),
      new RegExp(`from\\s*['"]${mod}['"]`),
      new RegExp(`import\\s*['"]${mod}['"]`),
    ],
  }
})

export function findBannedImports(content: string): string[] {
  const hits: string[] = []
  for (const { module, patterns } of BANNED_MODULE_MATCHERS) {
    if (patterns.some((pattern) => pattern.test(content))) hits.push(module)
  }
  return hits
}

const SCANNABLE_FILE = /\.(js|mjs|cjs)$/

export function isBannedScanTarget(target: string): boolean {
  if (!fs.existsSync(target)) return false
  return fs.statSync(target).isDirectory() || SCANNABLE_FILE.test(target)
}

export function scannableFiles(target: string): string[] {
  if (!isBannedScanTarget(target)) return []
  if (!fs.statSync(target).isDirectory()) return [target]
  return fs
    .readdirSync(target)
    .flatMap((name) => scannableFiles(path.join(target, name)))
}

export function scanBannedImports(target: string): string[] {
  return scannableFiles(target).flatMap((file) =>
    findBannedImports(fs.readFileSync(file, 'utf-8')).map((module) => `${file}: ${module}`)
  )
}
