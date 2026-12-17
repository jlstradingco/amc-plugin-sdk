import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { MARKETPLACE_LIMITS } from '@omniscio/plugin-sdk'
import { packageSizeResult } from '../lib/package-size.js'

const MIB = 1024 * 1024
const CENTRAL_SIGNATURE = 0x02014b50
const END_SIGNATURE = 0x06054b50

interface Member {
  name: string
  size: number
}

function centralRecord(member: Member): Buffer {
  const name = Buffer.from(member.name, 'utf8')
  const record = Buffer.alloc(46)
  record.writeUInt32LE(CENTRAL_SIGNATURE, 0)
  record.writeUInt32LE(member.size, 24)
  record.writeUInt16LE(name.length, 28)
  return Buffer.concat([record, name])
}

function archiveDeclaring(members: readonly Member[]): Buffer {
  const directory = Buffer.concat(members.map(centralRecord))
  const end = Buffer.alloc(22)
  end.writeUInt32LE(END_SIGNATURE, 0)
  end.writeUInt16LE(members.length, 8)
  end.writeUInt16LE(members.length, 10)
  end.writeUInt32LE(directory.length, 12)
  return Buffer.concat([directory, end])
}

let dir: string

function archiveFile(members: readonly Member[], name = 'plugin-1.0.0.amcplugin'): string {
  const file = path.join(dir, name)
  fs.writeFileSync(file, archiveDeclaring(members))
  return file
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-package-size-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('packageSizeResult', () => {
  it('passes a package inside every marketplace limit', () => {
    const result = packageSizeResult(archiveFile([
      { name: 'manifest.json', size: 900 },
      { name: 'dist/', size: 0 },
      { name: 'dist/backend.js', size: 4 * MIB }
    ]))
    expect(result.status).toBe('pass')
    expect(result.message).toMatch(/4\.00 MB unpacked in 2 file\(s\)/)
  })

  it('refuses the unminified Tables backend that the marketplace refused on 16 December', () => {
    const result = packageSizeResult(archiveFile([
      { name: 'manifest.json', size: 900 },
      { name: 'dist/backend.js', size: 8578318 },
      { name: 'ui/index.html', size: 3 * MIB }
    ]))
    expect(result.status).toBe('fail')
    expect(result.message).toContain('dist/backend.js (8.18 MB)')
    expect(result.message).toMatch(/5 MB per-file limit/)
    expect(result.suggestion).toMatch(/minify/i)
  })

  it('passes a file and a total sitting exactly on their limits', () => {
    const members = Array.from(
      { length: MARKETPLACE_LIMITS.maxPackageBytes / MARKETPLACE_LIMITS.maxFileBytes },
      (_, index) => ({ name: `chunk-${index}.bin`, size: MARKETPLACE_LIMITS.maxFileBytes })
    )
    expect(packageSizeResult(archiveFile(members)).status).toBe('pass')
  })

  it('refuses a total one byte over the limit when no file is over its own', () => {
    const members = Array.from(
      { length: MARKETPLACE_LIMITS.maxPackageBytes / MARKETPLACE_LIMITS.maxFileBytes },
      (_, index) => ({ name: `chunk-${index}.bin`, size: MARKETPLACE_LIMITS.maxFileBytes })
    )
    const result = packageSizeResult(archiveFile([...members, { name: 'one-more.bin', size: 1 }]))
    expect(result.status).toBe('fail')
    expect(result.message).toMatch(/total limit/)
    expect(result.message).not.toMatch(/per-file/)
  })

  it('refuses a file one byte over the per-file limit', () => {
    const result = packageSizeResult(archiveFile([{ name: 'dist/big.bin', size: MARKETPLACE_LIMITS.maxFileBytes + 1 }]))
    expect(result.status).toBe('fail')
    expect(result.message).toContain('dist/big.bin')
  })

  it('refuses more entries than the marketplace accepts, directories included', () => {
    const files = Array.from({ length: MARKETPLACE_LIMITS.maxPackageEntries - 1 }, (_, index) => ({
      name: `f${index}`,
      size: 0
    }))
    expect(packageSizeResult(archiveFile([...files, { name: 'a/', size: 0 }])).status).toBe('pass')
    const result = packageSizeResult(archiveFile([...files, { name: 'a/', size: 0 }, { name: 'b/', size: 0 }]))
    expect(result.status).toBe('fail')
    expect(result.message).toMatch(/10001 entries/)
  })

  it('fails closed on a file that is not a zip, naming it and how to rebuild', () => {
    const file = path.join(dir, 'broken.amcplugin')
    fs.writeFileSync(file, 'this is not a zip archive at all')
    const result = packageSizeResult(file)
    expect(result.status).toBe('fail')
    expect(result.message).toContain('Could not read broken.amcplugin to check its size')
    expect(result.suggestion).toContain('omniscio-plugin package')
  })

  it('fails closed on a package that is not there', () => {
    const result = packageSizeResult(path.join(dir, 'missing.amcplugin'))
    expect(result.status).toBe('fail')
    expect(result.message).toContain('Could not read missing.amcplugin to check its size')
  })
})
