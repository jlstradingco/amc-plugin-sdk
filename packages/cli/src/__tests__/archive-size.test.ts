import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const readFileSyncSpy = vi.hoisted(() => vi.fn())

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => {
      readFileSyncSpy(...args)
      return actual.readFileSync(...args)
    }
  }
})

import { MAX_ARCHIVE_FILE_BYTES, archiveFileSizeProblem } from '../lib/archive.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'amc-archive-size-'))
  readFileSyncSpy.mockClear()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('archiveFileSizeProblem', () => {
  it('measures the file with stat and never reads its contents', () => {
    const file = join(dir, 'small.amcplugin')
    writeFileSync(file, 'not really a zip')

    expect(archiveFileSizeProblem(file)).toBeNull()
    expect(readFileSyncSpy).not.toHaveBeenCalled()
  })

  it('refuses a file past the ceiling without reading it', () => {
    const file = join(dir, 'huge.amcplugin')
    writeFileSync(file, '')
    truncateSync(file, MAX_ARCHIVE_FILE_BYTES + 1)

    const problem = archiveFileSizeProblem(file)

    expect(problem).toContain(`${MAX_ARCHIVE_FILE_BYTES + 1} bytes`)
    expect(problem).toContain('past the')
    expect(readFileSyncSpy).not.toHaveBeenCalled()
  })
})
