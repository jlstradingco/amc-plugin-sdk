import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  archiveEntryProblems,
  openArchive,
  readMember,
  type ArchiveEntry
} from '../lib/archive.js'

function storedZip(entries: Array<{ name: string; data: string }>): Buffer {
  const localChunks: Buffer[] = []
  const centralChunks: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const data = Buffer.from(entry.data, 'utf8')

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    localChunks.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centralChunks.push(central, name)

    offset += local.length + name.length + data.length
  }
  const centralDirectory = Buffer.concat(centralChunks)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDirectory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...localChunks, centralDirectory, eocd])
}

function entry(overrides: Partial<ArchiveEntry>): ArchiveEntry {
  return {
    name: 'manifest.json',
    method: 0,
    compressedSize: 0,
    uncompressedSize: 0,
    externalAttributes: 0,
    localOffset: 0,
    ...overrides
  }
}

let scratch: string | null = null

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'omniscio-plugin-archive-'))
})

afterEach(() => {
  if (scratch) rmSync(scratch, { recursive: true })
  scratch = null
})

describe('openArchive and readMember', () => {
  it('reads every member name and its bytes', () => {
    const archivePath = join(scratch as string, 'ok.amcplugin')
    writeFileSync(
      archivePath,
      storedZip([
        { name: 'manifest.json', data: '{"plugin":{"id":"hello"}}' },
        { name: 'ui/index.html', data: '<html></html>' }
      ])
    )
    const opened = openArchive(archivePath)
    expect(opened.entries.map((e) => e.name)).toEqual(['manifest.json', 'ui/index.html'])
    const manifest = opened.entries.find((e) => e.name === 'manifest.json')!
    expect(readMember(opened.buf, manifest, manifest.uncompressedSize).toString('utf8')).toBe(
      '{"plugin":{"id":"hello"}}'
    )
  })

  it('refuses a file that is not a zip', () => {
    const archivePath = join(scratch as string, 'not-a-zip.bin')
    writeFileSync(archivePath, Buffer.from('this is not a zip archive at all'))
    expect(() => openArchive(archivePath)).toThrow(/not a readable zip|too small/)
  })
})

describe('archiveEntryProblems', () => {
  it('accepts an ordinary package', () => {
    const problems = archiveEntryProblems([
      entry({ name: 'manifest.json', uncompressedSize: 10 }),
      entry({ name: 'ui/index.html', uncompressedSize: 20 })
    ])
    expect(problems).toEqual([])
  })

  it('refuses a path that climbs out of the destination', () => {
    expect(archiveEntryProblems([entry({ name: '../../etc/passwd' })])).toEqual([
      'unsafe entry path in the package: ../../etc/passwd'
    ])
  })

  it('refuses an absolute path', () => {
    expect(archiveEntryProblems([entry({ name: '/etc/passwd' })]).length).toBeGreaterThan(0)
  })

  it('refuses a symbolic link member', () => {
    const symlink = entry({ name: 'link', externalAttributes: (0o120777 << 16) >>> 0 })
    expect(archiveEntryProblems([symlink])).toEqual(['the package contains a symbolic link (link)'])
  })

  it('refuses a duplicate entry name in any case', () => {
    expect(
      archiveEntryProblems([entry({ name: 'README.md' }), entry({ name: 'readme.md' })])
    ).toEqual(['the package lists "readme.md" more than once'])
  })

  it('refuses a Windows device name', () => {
    expect(archiveEntryProblems([entry({ name: 'con' })]).length).toBeGreaterThan(0)
  })
})
