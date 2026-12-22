import { existsSync, readFileSync, statSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'

const EOCD_SIG = 0x06054b50
const ZIP64_LOCATOR_SIG = 0x07064b50
const CENTRAL_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50
const STORED = 0
const DEFLATED = 8

const UNIX_TYPE_MASK = 0o170000
const SYMLINK_TYPE = 0o120000
const REGULAR_FILE_TYPE = 0o100000
const DIRECTORY_TYPE = 0o040000
const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.[^.]*)?$/i

export const MAX_ARCHIVE_FILE_BYTES = 100 * 1024 * 1024
export const MAX_MANIFEST_BYTES = 5 * 1024 * 1024
export const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 500 * 1024 * 1024
export const MAX_ARCHIVE_ENTRIES = 5000

export class ArchiveError extends Error {}

export interface ArchiveEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  externalAttributes: number
  localOffset: number
}

export interface OpenedArchive {
  buf: Buffer
  entries: ArchiveEntry[]
}

function findEndOfCentralDirectory(buf: Buffer): number {
  const minimum = 22
  if (buf.length < minimum) {
    throw new ArchiveError(`file is too small to be a zip (${buf.length} bytes)`)
  }
  const earliest = Math.max(0, buf.length - 0xffff - minimum)
  for (let i = buf.length - minimum; i >= earliest; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i
  }
  throw new ArchiveError('no end-of-central-directory record found - not a readable zip')
}

function directoryBounds(buf: Buffer): { totalEntries: number; cdOffset: number } {
  const eocd = findEndOfCentralDirectory(buf)
  const totalEntries = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ArchiveError('archive uses ZIP64 - refusing to guess at its layout')
  }
  if (eocd >= 20 && buf.readUInt32LE(eocd - 20) === ZIP64_LOCATOR_SIG) {
    throw new ArchiveError('archive carries a ZIP64 locator - refusing to guess at its layout')
  }
  if (cdOffset + cdSize > buf.length) {
    throw new ArchiveError('central directory runs past the end of the file - archive is truncated')
  }
  return { totalEntries, cdOffset }
}

function normalizedEntryName(name: string): string {
  return name.replace(/\\/g, '/').replace(/^(\.\/)+/, '')
}

export function readCentralDirectory(buf: Buffer): ArchiveEntry[] {
  const { totalEntries, cdOffset } = directoryBounds(buf)
  const entries: ArchiveEntry[] = []
  let pointer = cdOffset
  for (let i = 0; i < totalEntries; i++) {
    if (pointer + 46 > buf.length || buf.readUInt32LE(pointer) !== CENTRAL_SIG) {
      throw new ArchiveError(`central directory entry ${i + 1}/${totalEntries} is malformed`)
    }
    const nameLen = buf.readUInt16LE(pointer + 28)
    const rawName = buf.subarray(pointer + 46, pointer + 46 + nameLen).toString('utf8')
    entries.push({
      name: normalizedEntryName(rawName),
      method: buf.readUInt16LE(pointer + 10),
      compressedSize: buf.readUInt32LE(pointer + 20),
      uncompressedSize: buf.readUInt32LE(pointer + 24),
      externalAttributes: buf.readUInt32LE(pointer + 38),
      localOffset: buf.readUInt32LE(pointer + 42)
    })
    pointer += 46 + nameLen + buf.readUInt16LE(pointer + 30) + buf.readUInt16LE(pointer + 32)
  }
  if (entries.length === 0) throw new ArchiveError('archive contains no members')
  return entries
}

export function readMember(buf: Buffer, entry: ArchiveEntry, maxOutputLength?: number): Buffer {
  const offset = entry.localOffset
  if (offset + 30 > buf.length || buf.readUInt32LE(offset) !== LOCAL_SIG) {
    throw new ArchiveError(`member "${entry.name}" has no local file header`)
  }
  const nameLen = buf.readUInt16LE(offset + 26)
  const extraLen = buf.readUInt16LE(offset + 28)
  const start = offset + 30 + nameLen + extraLen
  const raw = buf.subarray(start, start + entry.compressedSize)
  if (entry.method === STORED) {
    if (maxOutputLength !== undefined && raw.length > maxOutputLength) {
      throw new ArchiveError(`member "${entry.name}" expands past the ${maxOutputLength} bytes it declares`)
    }
    return raw
  }
  if (entry.method === DEFLATED) {
    return inflateRawSync(raw, maxOutputLength === undefined ? undefined : { maxOutputLength })
  }
  throw new ArchiveError(`member "${entry.name}" uses unsupported compression method ${entry.method}`)
}

export function openArchive(archivePath: string): OpenedArchive {
  if (!existsSync(archivePath)) throw new ArchiveError(`no such artifact: ${archivePath}`)
  const buf = readFileSync(archivePath)
  return { buf, entries: readCentralDirectory(buf) }
}

function unixTypeOf(entry: ArchiveEntry): number {
  return (entry.externalAttributes >>> 16) & UNIX_TYPE_MASK
}

export function isSymlinkEntry(entry: ArchiveEntry): boolean {
  return unixTypeOf(entry) === SYMLINK_TYPE
}

function isNonRegularEntry(entry: ArchiveEntry): boolean {
  if (entry.name.endsWith('/')) return false
  const type = unixTypeOf(entry)
  return type !== 0 && type !== REGULAR_FILE_TYPE && type !== DIRECTORY_TYPE
}

function unsafeNameProblem(name: string): string | null {
  if (name.length === 0) return 'an empty name'
  if (name.includes('\\')) return `a Windows backslash (${name})`
  for (const segment of name.split('/')) {
    if (segment.length === 0) continue
    if (segment.includes(':')) return `an alternate data stream (${name})`
    if (/[. ]$/.test(segment)) return `a trailing dot or space (${name})`
    if (WINDOWS_DEVICE_NAME.test(segment)) return `a Windows device name (${name})`
  }
  return null
}

function hasTraversalSegment(name: string): boolean {
  return name.split('/').some((segment) => segment === '..')
}

function isAbsoluteName(name: string): boolean {
  return name.startsWith('/') || /^[a-zA-Z]:/.test(name)
}

function duplicateKey(name: string): string {
  return name
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
    .join('/')
    .toLowerCase()
}

export function archiveEntryProblems(entries: readonly ArchiveEntry[], label = 'package'): string[] {
  const problems: string[] = []
  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    problems.push(`the ${label} has too many entries (${entries.length})`)
  }
  let uncompressed = 0
  const seen = new Set<string>()
  for (const entry of entries) {
    if (hasTraversalSegment(entry.name) || isAbsoluteName(entry.name)) {
      problems.push(`unsafe entry path in the ${label}: ${entry.name}`)
      continue
    }
    if (isSymlinkEntry(entry)) {
      problems.push(`the ${label} contains a symbolic link (${entry.name})`)
      continue
    }
    if (isNonRegularEntry(entry)) {
      problems.push(`the ${label} contains an entry that is not a regular file (${entry.name})`)
      continue
    }
    const unsafe = unsafeNameProblem(entry.name)
    if (unsafe) {
      problems.push(`the ${label} contains ${unsafe}`)
      continue
    }
    const key = duplicateKey(entry.name)
    if (key.length > 0) {
      if (seen.has(key)) {
        problems.push(`the ${label} lists "${entry.name}" more than once`)
        continue
      }
      seen.add(key)
    }
    if (!entry.name.endsWith('/')) {
      uncompressed += entry.uncompressedSize
      if (uncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
        problems.push(`the ${label} expands to more than ${Math.round(MAX_ARCHIVE_UNCOMPRESSED_BYTES / (1024 * 1024))} MB`)
        break
      }
    }
  }
  return problems
}

export function archiveFileSizeProblem(archivePath: string): string | null {
  const size = statSync(archivePath).size
  return size > MAX_ARCHIVE_FILE_BYTES
    ? `the file is ${size} bytes, past the ${MAX_ARCHIVE_FILE_BYTES}-byte ceiling`
    : null
}
