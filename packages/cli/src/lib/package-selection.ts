import * as fs from 'node:fs'
import * as path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { readManifestOrExit } from './manifest.js'
import type { PackageFiles } from './page-scripts.js'

const PACKAGE_EXTENSION = '.amcplugin'
const TEST_LABEL = /-test\.\d+/i
const MANIFEST_MEMBER = 'manifest.json'

const END_OF_CENTRAL_DIR = 0x06054b50
const CENTRAL_DIR_ENTRY = 0x02014b50
const END_RECORD_MIN_BYTES = 22
const STORED = 0
const DEFLATED = 8

export interface PluginIdentity {
  id: string
  version: string
}

export type PackageSelection =
  | { kind: 'selected'; path: string }
  | { kind: 'none' }
  | { kind: 'refused'; message: string; suggestion: string }

export function packageFileName(identity: PluginIdentity): string {
  return `${identity.id}-${identity.version}${PACKAGE_EXTENSION}`
}

export function readPluginIdentity(dir: string): PluginIdentity {
  const plugin = readManifestOrExit(dir).plugin
  return { id: String(plugin?.id ?? ''), version: String(plugin?.version ?? '') }
}

export function listPackageCandidates(dir: string): string[] {
  return [dir, path.join(dir, 'dist')].flatMap(folder =>
    fs.existsSync(folder)
      ? fs
          .readdirSync(folder)
          .filter(name => name.endsWith(PACKAGE_EXTENSION))
          .map(name => path.join(folder, name))
      : []
  )
}

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  localOffset: number
}

function listZipEntries(archive: Buffer): ZipEntry[] | null {
  const end = findEndRecord(archive)
  if (end < 0) return null
  const entries: ZipEntry[] = []
  let offset = archive.readUInt32LE(end + 16)
  for (let i = archive.readUInt16LE(end + 10); i > 0; i--) {
    if (offset + 46 > archive.length || archive.readUInt32LE(offset) !== CENTRAL_DIR_ENTRY) return null
    const nameLength = archive.readUInt16LE(offset + 28)
    entries.push({
      name: archive.toString('utf-8', offset + 46, offset + 46 + nameLength),
      method: archive.readUInt16LE(offset + 10),
      compressedSize: archive.readUInt32LE(offset + 20),
      uncompressedSize: archive.readUInt32LE(offset + 24),
      localOffset: archive.readUInt32LE(offset + 42)
    })
    offset += 46 + nameLength + archive.readUInt16LE(offset + 30) + archive.readUInt16LE(offset + 32)
  }
  return entries
}

function readZipEntry(archive: Buffer, entry: ZipEntry): Buffer | null {
  return readLocalData(archive, entry.localOffset, entry.method, entry.compressedSize, entry.uncompressedSize)
}

function readZipMember(archive: Buffer, member: string): Buffer | null {
  const entry = listZipEntries(archive)?.find(e => e.name === member)
  return entry ? readZipEntry(archive, entry) : null
}

export function readPackageFiles(file: string): PackageFiles | null {
  const archive = fs.readFileSync(file)
  const entries = listZipEntries(archive)
  if (!entries) return null
  const byName = new Map(entries.map(e => [e.name, e]))
  return {
    names: [...byName.keys()].filter(name => !name.endsWith('/')),
    read: (name) => {
      const entry = byName.get(name)
      return entry ? (readZipEntry(archive, entry)?.toString('utf-8') ?? null) : null
    }
  }
}

function findEndRecord(archive: Buffer): number {
  for (let i = archive.length - END_RECORD_MIN_BYTES; i >= 0; i--) {
    if (archive.readUInt32LE(i) === END_OF_CENTRAL_DIR) return i
  }
  return -1
}

function dataEndLimit(archive: Buffer): number {
  const end = findEndRecord(archive)
  return end < 0 ? archive.length : archive.readUInt32LE(end + 16)
}

function readLocalData(
  archive: Buffer,
  localOffset: number,
  method: number,
  compressedSize: number,
  uncompressedSize: number
): Buffer | null {
  if (localOffset < 0 || localOffset + 30 > archive.length) return null
  const localCompressed = archive.readUInt32LE(localOffset + 18)
  const localUncompressed = archive.readUInt32LE(localOffset + 22)
  if (localCompressed !== 0 && localCompressed !== compressedSize) return null
  if (localUncompressed !== 0 && localUncompressed !== uncompressedSize) return null
  const dataStart =
    localOffset + 30 + archive.readUInt16LE(localOffset + 26) + archive.readUInt16LE(localOffset + 28)
  if (dataStart + compressedSize > dataEndLimit(archive)) return null
  const raw = archive.subarray(dataStart, dataStart + compressedSize)
  if (raw.length !== compressedSize) return null
  if (method === STORED) return raw.length === uncompressedSize ? raw : null
  if (method === DEFLATED) {
    const data = inflateRawSync(raw)
    return data.length === uncompressedSize ? data : null
  }
  return null
}

function readPackagedManifest(file: string): { id: unknown; version: unknown } | null {
  try {
    const manifest = readZipMember(fs.readFileSync(file), MANIFEST_MEMBER)
    if (!manifest) return null
    const parsed = JSON.parse(manifest.toString('utf-8')) as { plugin?: { id?: unknown; version?: unknown } } | null
    if (!parsed?.plugin || typeof parsed.plugin !== 'object') return null
    return { id: parsed.plugin.id, version: parsed.plugin.version }
  } catch {
    return null
  }
}

export function readPackagedVersion(file: string): string | null {
  const version = readPackagedManifest(file)?.version
  return typeof version === 'string' ? version : null
}

export function readPackagedIdentity(file: string): PluginIdentity | null {
  const packaged = readPackagedManifest(file)
  if (!packaged || typeof packaged.id !== 'string' || typeof packaged.version !== 'string') return null
  return { id: packaged.id, version: packaged.version }
}

function refuse(message: string, suggestion: string): PackageSelection {
  return { kind: 'refused', message, suggestion }
}

function display(dir: string, file: string): string {
  return path.relative(dir, file) || file
}

function refuseWrongFile(dir: string, file: string, identity: PluginIdentity): PackageSelection {
  const expected = packageFileName(identity)
  const name = path.basename(file)
  const kind = TEST_LABEL.test(name) ? 'a test build' : 'not this release'
  return refuse(
    `${display(dir, file)} is ${kind}: this release is ${identity.id} ${identity.version}, so the file must be named ${expected}`,
    `Publish ${expected}: pass it with --package <path>, or run 'omniscio-plugin package' and remove the other .amcplugin files first.`
  )
}

function checkContents(dir: string, file: string, identity: PluginIdentity): PackageSelection | null {
  const packaged = readPackagedIdentity(file)
  const expected = packageFileName(identity)
  if (packaged === null) {
    return refuse(
      `Could not read manifest.json inside ${display(dir, file)}, so its plugin id and version cannot be checked`,
      `Rebuild it with 'omniscio-plugin package' and publish ${expected}.`
    )
  }
  if (TEST_LABEL.test(packaged.version)) {
    return refuse(
      `${display(dir, file)} contains version ${packaged.version}, a test build label`,
      `Store releases stay plain (${identity.version}). Re-package with manifest.json at ${identity.version} and publish ${expected}.`
    )
  }
  if (packaged.version !== identity.version) {
    return refuse(
      `${display(dir, file)} contains version ${packaged.version}, but manifest.json declares ${identity.version}`,
      `Rebuild it with 'omniscio-plugin package' and publish ${expected}.`
    )
  }
  if (packaged.id !== identity.id) {
    return refuse(
      `${display(dir, file)} contains plugin id ${packaged.id}, but this plugin is ${identity.id}`,
      `Rebuild it with 'omniscio-plugin package' and publish ${expected}.`
    )
  }
  return null
}

function verifyPackage(dir: string, file: string, identity: PluginIdentity): PackageSelection {
  if (path.basename(file) !== packageFileName(identity)) return refuseWrongFile(dir, file, identity)
  return checkContents(dir, file, identity) ?? { kind: 'selected', path: file }
}

function pickOnlyCandidate(dir: string, identity: PluginIdentity): PackageSelection | string {
  const candidates = listPackageCandidates(dir)
  if (candidates.length === 0) return { kind: 'none' }
  if (candidates.length === 1) return candidates[0]
  const names = candidates.map(file => `  - ${display(dir, file)}`).join('\n')
  return refuse(
    `Found ${candidates.length} .amcplugin files, so there is no way to tell which one to publish:\n${names}`,
    `Name the one to publish: --package ${packageFileName(identity)}. The publish tool never picks one on its own.`
  )
}

export function selectPackage(dir: string, identity: PluginIdentity, explicit?: string): PackageSelection {
  if (TEST_LABEL.test(identity.version)) {
    return refuse(
      `manifest.json declares ${identity.version}, a test build label`,
      'Store releases carry a plain version. Set manifest.json back to the release version and re-package.'
    )
  }
  if (explicit !== undefined) {
    const file = path.resolve(dir, explicit)
    if (!fs.existsSync(file)) {
      return refuse(`--package ${explicit} does not exist`, `Pass the path to ${packageFileName(identity)}.`)
    }
    return verifyPackage(dir, file, identity)
  }
  const only = pickOnlyCandidate(dir, identity)
  return typeof only === 'string' ? verifyPackage(dir, only, identity) : only
}
