import { Command } from 'commander'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { validateManifest } from '@omniscio/plugin-sdk'
import {
  MAX_MANIFEST_BYTES,
  archiveEntryProblems,
  archiveFileSizeProblem,
  openArchive,
  readMember,
  type ArchiveEntry,
  type OpenedArchive
} from '../lib/archive.js'
import { fail } from '../lib/output.js'

interface InspectionReport {
  file: string
  manifest: {
    id: string | null
    name: string | null
    version: string | null
    sdkVersion: string | null
    permissions: string[]
  }
  files: Array<{ path: string; bytes: number }>
  signature: { embedded: boolean; note: string }
  valid: boolean
  validation: string
}

function manifestFileEntry(entries: ArchiveEntry[]): ArchiveEntry | null {
  return entries.find((entry) => entry.name === 'manifest.json') ?? null
}

const CONTROL_CHARACTERS_RE = /[\u0000-\u001f\u007f-\u009f]/g

function printable(value: string): string {
  return value.replace(CONTROL_CHARACTERS_RE, '')
}

function renderInspection(report: InspectionReport): string {
  const id = report.manifest.id === null ? 'null' : printable(report.manifest.id)
  const version = report.manifest.version === null ? 'null' : printable(report.manifest.version)
  const name = report.manifest.name === null ? 'null' : printable(report.manifest.name)
  const sdkVersion = report.manifest.sdkVersion === null ? 'not declared' : printable(report.manifest.sdkVersion)
  const permissions = report.manifest.permissions.map(printable).join(', ') || 'none'
  const lines = [
    `${id} ${version} — ${name}`,
    `  sdkVersion  ${sdkVersion}`,
    `  permissions ${permissions}`,
    `  signature   ${report.signature.embedded ? 'embedded' : 'unsigned'} — ${report.signature.note}`,
    `  manifest    ${report.valid ? "valid under the app's manifest schema" : "REFUSED by the app's manifest schema"}`,
    ...(report.valid ? [] : report.validation.split('\n').map((line) => `    ${printable(line)}`)),
    `  files       ${report.files.length}`,
    ...report.files.map((file) => `    ${printable(file.path).padEnd(32)} ${file.bytes} bytes`)
  ]
  return `${lines.join('\n')}\n`
}

export const inspectCommand = new Command('inspect')
  .description('Read a .amcplugin without extracting it: manifest, files, signature and the app verdict')
  .argument('<file>', 'The .amcplugin file to inspect')
  .option('--json', 'Print the report as JSON')
  .action(async (file: string, opts: { json?: boolean }) => {
    const archivePath = path.resolve(file)
    if (!fs.existsSync(archivePath)) {
      fail(`inspect: no such file at ${archivePath}`)
      process.exitCode = 1
      return
    }
    const oversized = archiveFileSizeProblem(archivePath)
    if (oversized) {
      fail(`inspect: ${oversized} — refusing to read it.`)
      process.exitCode = 1
      return
    }

    let opened: OpenedArchive
    try {
      opened = openArchive(archivePath)
    } catch (err) {
      fail(`inspect: ${(err as Error).message}`)
      process.exitCode = 1
      return
    }

    const problems = archiveEntryProblems(opened.entries, 'package')
    if (problems.length) {
      for (const problem of problems) console.error(`  - ${problem}`)
      fail('inspect: refusing this package.')
      process.exitCode = 1
      return
    }

    const manifestEntry = manifestFileEntry(opened.entries)
    if (!manifestEntry) {
      fail('inspect: the package has no manifest.json at its root — this is not a plugin package.')
      process.exitCode = 1
      return
    }
    if (manifestEntry.uncompressedSize > MAX_MANIFEST_BYTES) {
      fail(`inspect: manifest.json declares ${manifestEntry.uncompressedSize} bytes — past the ${MAX_MANIFEST_BYTES}-byte ceiling.`)
      process.exitCode = 1
      return
    }

    let manifest: Record<string, unknown>
    try {
      manifest = JSON.parse(readMember(opened.buf, manifestEntry, manifestEntry.uncompressedSize).toString('utf8'))
    } catch (err) {
      fail(`inspect: manifest.json is not readable JSON — ${(err as Error).message}`)
      process.exitCode = 1
      return
    }
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      fail('inspect: manifest.json is not a JSON object.')
      process.exitCode = 1
      return
    }

    const verdict = validateManifest(manifest)
    const plugin = (manifest.plugin ?? {}) as Record<string, unknown>
    const report: InspectionReport = {
      file: archivePath,
      manifest: {
        id: typeof plugin.id === 'string' ? plugin.id : null,
        name: typeof plugin.name === 'string' ? plugin.name : null,
        version: typeof plugin.version === 'string' ? plugin.version : null,
        sdkVersion: typeof manifest.sdkVersion === 'string' ? manifest.sdkVersion : null,
        permissions: Array.isArray(manifest.permissions) ? (manifest.permissions as string[]) : []
      },
      files: opened.entries
        .filter((entry) => !entry.name.endsWith('/'))
        .map((entry) => ({ path: entry.name, bytes: entry.uncompressedSize })),
      signature: {
        embedded: false,
        note: 'The Marketplace signs a package when it is uploaded; a local .amcplugin carries no embedded signature.'
      },
      valid: verdict.valid,
      validation: verdict.errors.join('\n')
    }

    if (opts.json) {
      process.stdout.write(`${JSON.stringify({ ok: verdict.valid, data: report }, null, 2)}\n`)
    } else {
      process.stdout.write(renderInspection(report))
    }
    process.exitCode = verdict.valid ? 0 : 1
  })
