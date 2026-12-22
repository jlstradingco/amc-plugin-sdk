import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { selectPackage } from '../lib/package-selection.js'
import { findPageScriptProblems, pageScriptsResult } from '../lib/page-scripts.js'

const IDENTITY = { id: 'decks', version: '1.3.2' }
const PACKAGE_NAME = 'decks-1.3.2.amcplugin'
const PAGE = '<!doctype html><html><body><script src="plugin.js"></script></body></html>\n'
const SCRIPT = 'const amc = window.Omniscio\nvoid amc\n'

type ArchiverModule = { ZipArchive: new (opts: { zlib: { level: number } }) => import('archiver').Archiver }

let dirs: string[] = []

async function writeZip(dir: string, entries: Record<string, string>): Promise<string> {
  const file = path.join(dir, PACKAGE_NAME)
  const { ZipArchive } = (await import('archiver')) as unknown as ArchiverModule
  const archive = new ZipArchive({ zlib: { level: 9 } })
  const stream = fs.createWriteStream(file)
  await new Promise<void>((resolve, reject) => {
    stream.on('close', resolve)
    archive.on('error', reject)
    archive.pipe(stream)
    for (const [name, content] of Object.entries(entries)) archive.append(content, { name })
    archive.finalize()
  })
  return file
}

function makeDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-package-integrity-'))
  dirs.push(dir)
  return dir
}

function entries(id = 'decks', version = '1.3.2'): Record<string, string> {
  return {
    'manifest.json': JSON.stringify({ plugin: { id, version } }),
    'ui/index.html': PAGE,
    'ui/plugin.js': SCRIPT
  }
}

function findEocd(buf: Buffer): number {
  for (let index = buf.length - 22; index >= 0; index--) {
    if (buf.readUInt32LE(index) === 0x06054b50) return index
  }
  throw new Error('no end-of-central-directory record')
}

function inflateDeclaredSize(file: string, member: string, extra: number): void {
  const buf = fs.readFileSync(file)
  const eocd = findEocd(buf)
  let pointer = buf.readUInt32LE(eocd + 16)
  for (let index = buf.readUInt16LE(eocd + 10); index > 0; index--) {
    if (buf.readUInt32LE(pointer) !== 0x02014b50) throw new Error('bad central directory')
    const nameLength = buf.readUInt16LE(pointer + 28)
    const name = buf.toString('utf-8', pointer + 46, pointer + 46 + nameLength)
    if (name === member) {
      const declared = buf.readUInt32LE(pointer + 24) + extra
      const localOffset = buf.readUInt32LE(pointer + 42)
      buf.writeUInt32LE(declared, pointer + 24)
      buf.writeUInt32LE(declared, localOffset + 22)
      fs.writeFileSync(file, buf)
      return
    }
    pointer += 46 + nameLength + buf.readUInt16LE(pointer + 30) + buf.readUInt16LE(pointer + 32)
  }
  throw new Error(`member not found: ${member}`)
}

afterEach(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  dirs = []
})

describe('selectPackage plugin identity', () => {
  it('refuses a package that holds another plugin id even when its file name and version fit', async () => {
    const dir = makeDir()
    await writeZip(dir, entries('forms', '1.3.2'))

    const result = selectPackage(dir, IDENTITY)

    expect(result.kind).toBe('refused')
    if (result.kind === 'refused') {
      expect(result.message).toContain(PACKAGE_NAME)
      expect(result.message).toContain('forms')
      expect(result.message).toContain('decks')
    }
  })

  it('refuses an explicit package that holds another plugin id', async () => {
    const dir = makeDir()
    const file = await writeZip(dir, entries('forms', '1.3.2'))

    const result = selectPackage(dir, IDENTITY, file)

    expect(result.kind).toBe('refused')
    if (result.kind === 'refused') expect(result.message).toContain('forms')
  })
})

describe('unreadable package pages', () => {
  it('reports a page that cannot be read instead of treating it as empty', () => {
    const problems = findPageScriptProblems({ names: ['ui/index.html'], read: () => null })

    expect(problems).toEqual([{ page: 'ui/index.html', script: '', reason: 'unreadable-page' }])
  })

  it('fails the page script check when a packaged page is shorter than its declared size', async () => {
    const dir = makeDir()
    const file = await writeZip(dir, entries())
    inflateDeclaredSize(file, 'ui/index.html', 10)

    const result = pageScriptsResult(dir, { ui: { entryPoint: 'ui/index.html' } }, file)

    expect(result.status).toBe('fail')
    expect(result.message).toContain('ui/index.html')
    expect(result.message).toMatch(/could not be read/i)
  })
})
