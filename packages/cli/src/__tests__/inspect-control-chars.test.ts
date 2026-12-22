import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'

const CLI_ENTRY = path.resolve(__dirname, '../../dist/index.js')

const MANIFEST = {
  plugin: {
    id: 'control-char-fixture',
    name: 'Evil\u001b[31mRed\u0007\nName',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A plugin with control characters in its display name',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' },
  },
  sdkVersion: '3.6.0',
  permissions: ['storage'],
  settings: [],
  storage: { collections: {} },
  migrations: [],
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Control', icon: 'puzzle' } },
}

async function writeArchive(file: string): Promise<void> {
  const archiverMod = (await import('archiver')) as unknown as {
    ZipArchive: new (opts: { zlib: { level: number } }) => import('archiver').Archiver
  }
  const archive = new archiverMod.ZipArchive({ zlib: { level: 9 } })
  const output = fs.createWriteStream(file)
  await new Promise<void>((resolve, reject) => {
    output.on('close', resolve)
    archive.on('error', reject)
    archive.pipe(output)
    archive.append(JSON.stringify(MANIFEST), { name: 'manifest.json' })
    archive.append('<html></html>', { name: 'ui/index.html' })
    archive.finalize()
  })
}

describe('inspect text output', () => {
  it('strips control characters from package text before printing it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-inspect-control-'))
    try {
      const file = path.join(dir, 'control.amcplugin')
      await writeArchive(file)
      const run = spawnSync(process.execPath, [CLI_ENTRY, 'inspect', file], { encoding: 'utf-8' })

      expect(run.status).toBe(0)
      expect(run.stdout).not.toContain('\u001b')
      expect(run.stdout).not.toContain('\u0007')
      expect(run.stdout).toContain('Evil[31mRedName')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
