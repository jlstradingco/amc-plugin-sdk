import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { getRegistry } from '../lib/marketplace-api.js'
import { runPreflight } from '../commands/preflight.js'

vi.mock('../lib/marketplace-api.js', () => ({ getRegistry: vi.fn() }))

const MANIFEST = {
  plugin: {
    id: 'decks',
    name: 'Decks',
    version: '1.3.2',
    author: 'Fixture Author',
    description: 'A flat plugin for preflight package checks',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' }
  },
  sdkVersion: '3.6.0',
  settings: [],
  storage: { collections: {} },
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Decks', icon: 'puzzle' } }
}

const CLEAN_README = '# Decks\n\nShows decks as cards.\n'
const CLEAN_PAGE = '<!doctype html><html><body><script src="plugin.js"></script></body></html>\n'
const CLEAN_SCRIPT = 'const amc = window.Omniscio\nvoid amc\n'
const PACKAGE_NAME = 'decks-1.3.2.amcplugin'

type ArchiverModule = { ZipArchive: new (opts: { zlib: { level: number } }) => import('archiver').Archiver }

let dirs: string[] = []

async function writeZip(file: string, entries: Record<string, string>): Promise<string> {
  const { ZipArchive } = (await import('archiver')) as unknown as ArchiverModule
  fs.mkdirSync(path.dirname(file), { recursive: true })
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

function writeFolder(files: Record<string, string>, manifest: unknown = MANIFEST): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-preflight-source-'))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true })
    fs.writeFileSync(path.join(dir, relative), content)
  }
  return dir
}

function cleanFolderFiles(): Record<string, string> {
  return {
    'README.md': CLEAN_README,
    'ui/index.html': CLEAN_PAGE,
    'ui/plugin.js': CLEAN_SCRIPT
  }
}

function cleanPackageEntries(manifest: unknown = MANIFEST): Record<string, string> {
  return {
    'manifest.json': JSON.stringify(manifest),
    'README.md': CLEAN_README,
    'ui/index.html': CLEAN_PAGE,
    'ui/plugin.js': CLEAN_SCRIPT
  }
}

function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys)
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return Object.fromEntries(Object.keys(record).reverse().map(key => [key, reverseKeys(record[key])]))
  }
  return value
}

const COMMAND_TABLE_MANIFEST = {
  ...MANIFEST,
  storage: {
    collections: {
      commands: {
        columns: {
          type: { type: 'text' },
          payload: { type: 'text' },
          status: { type: 'text' }
        }
      }
    }
  }
}

beforeEach(() => {
  vi.mocked(getRegistry).mockReset()
  vi.mocked(getRegistry).mockResolvedValue({ plugins: [] })
})

afterEach(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  dirs = []
})

describe('preflight refuses a manifest the app would refuse', () => {
  it('fails when manifest.json has no ui block and names the cure', async () => {
    const withoutUi = Object.fromEntries(
      Object.entries(MANIFEST).filter(([key]) => key !== 'ui')
    )
    const dir = writeFolder(cleanFolderFiles(), withoutUi)

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(true)
    const manifest = results.find(result => result.name === 'Manifest')
    expect(manifest?.status).toBe('fail')
    expect(manifest?.message).toContain('"ui": {}')
  })
})

describe('preflight reads the chosen package instead of the folder', () => {
  it('fails on a developer README inside the chosen package when the folder README is clean', async () => {
    const dir = writeFolder(cleanFolderFiles())
    await writeZip(path.join(dir, PACKAGE_NAME), {
      ...cleanPackageEntries(),
      'README.md': '<p align="center">developer readme</p>\n'
    })

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(true)
    const readme = results.find(result => result.name === 'README')
    expect(readme?.status).toBe('fail')
    expect(readme?.message).toContain(PACKAGE_NAME)
  })

  it('fails on an unknown permission inside the chosen package when the folder manifest is valid', async () => {
    const dir = writeFolder(cleanFolderFiles())
    await writeZip(
      path.join(dir, PACKAGE_NAME),
      cleanPackageEntries({ ...MANIFEST, permissions: ['wat'] })
    )

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(true)
    const permissions = results.find(result => result.name === 'Permissions')
    expect(permissions?.status).toBe('fail')
    expect(permissions?.message).toContain(PACKAGE_NAME)
    expect(permissions?.message).toContain('wat')
  })

  it('fails on a banned import inside the chosen package when the folder code is clean', async () => {
    const dir = writeFolder(cleanFolderFiles())
    await writeZip(path.join(dir, PACKAGE_NAME), {
      ...cleanPackageEntries(),
      'ui/plugin.js': "const cp = require('child_process')\nvoid cp\n"
    })

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(true)
    const banned = results.find(result => result.name === 'Banned imports')
    expect(banned?.status).toBe('fail')
    expect(banned?.message).toContain(PACKAGE_NAME)
    expect(banned?.message).toContain('child_process')
  })

  it('passes a clean package even when the folder has a bad README and a banned import', async () => {
    const dir = writeFolder({
      ...cleanFolderFiles(),
      'README.md': '<p align="center">developer readme</p>\n',
      'ui/plugin.js': "const cp = require('child_process')\nvoid cp\n"
    })
    await writeZip(path.join(dir, PACKAGE_NAME), cleanPackageEntries())

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(false)
    expect(results.find(result => result.name === 'README')?.status).toBe('pass')
    expect(results.find(result => result.name === 'Banned imports')?.status).toBe('pass')
    expect(results.find(result => result.name === 'Panel scripts')?.status).toBe('pass')
    const difference = results.find(result => result.name === 'Package contents')
    expect(difference?.status).toBe('warn')
    expect(difference?.message).toContain(PACKAGE_NAME)
  })

  it('says plainly and names the package file when its README differs from the folder copy', async () => {
    const dir = writeFolder(cleanFolderFiles())
    await writeZip(path.join(dir, PACKAGE_NAME), {
      ...cleanPackageEntries(),
      'README.md': '# Decks\n\nUpdated store text that was never packaged.\n'
    })

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(false)
    const difference = results.find(result => result.name === 'Package contents')
    expect(difference?.status).toBe('warn')
    expect(difference?.message).toContain(PACKAGE_NAME)
    expect(difference?.message).toContain('README.md')
  })

  it('warns instead of passing when the chosen package holds no code to scan', async () => {
    const dir = writeFolder(cleanFolderFiles())
    await writeZip(path.join(dir, PACKAGE_NAME), {
      'manifest.json': JSON.stringify(reverseKeys(MANIFEST), null, 4),
      'README.md': CLEAN_README
    })

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(false)
    const banned = results.find(result => result.name === 'Banned imports')
    expect(banned?.status).toBe('warn')
    expect(banned?.message).toMatch(/no built output/i)
    expect(results.find(result => result.name === 'Package contents')).toBeUndefined()
  })

  it('warns when manifest.json differs and checks command tables from the packaged manifest', async () => {
    const dir = writeFolder(cleanFolderFiles())
    await writeZip(path.join(dir, PACKAGE_NAME), cleanPackageEntries(COMMAND_TABLE_MANIFEST))

    const { results, hasFailure } = await runPreflight(dir, { changelog: 'Update' })

    expect(hasFailure).toBe(true)
    const commandTables = results.find(result => result.name === 'Command tables')
    expect(commandTables?.status).toBe('fail')
    expect(commandTables?.message).toContain('commands')
    const difference = results.find(result => result.name === 'Package contents')
    expect(difference?.status).toBe('warn')
    expect(difference?.message).toContain(PACKAGE_NAME)
    expect(difference?.message).toContain('manifest.json')
  })
})

describe('preflight version check when the marketplace is unreachable', () => {
  it('warns that the version was not checked instead of reporting a first release', async () => {
    const dir = writeFolder(cleanFolderFiles())
    vi.mocked(getRegistry).mockRejectedValue(new Error('offline'))

    const { results } = await runPreflight(dir, { changelog: 'Update' })

    const version = results.find(result => result.name === 'Version')
    expect(version?.status).toBe('warn')
    expect(version?.message).toMatch(/not checked/i)
    expect(version?.message).not.toMatch(/first release/i)
  })
})
