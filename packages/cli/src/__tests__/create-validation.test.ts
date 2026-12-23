import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const promptsMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    displayName: 'Question Plugin',
    description: 'Answers prompts when asked.',
    author: 'Ada Lovelace',
    category: 'other',
    tags: '',
    icon: 'assets/icon.svg'
  })
)
vi.mock('prompts', () => ({ default: promptsMock }))

import { createCommand } from '../commands/create.js'

interface Attempt {
  exited: boolean
  created: boolean
}

async function attemptCreate(name: string, extra: string[] = [], answerPrompts = true): Promise<Attempt> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omniscio-create-validation-'))
  const previous = process.cwd()
  const exit = vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`exit ${code}`)
  })
  let exited = false
  let created = false
  process.chdir(dir)
  try {
    const args = ['node', 'create', name]
    if (answerPrompts) {
      args.push(
        '--display-name',
        'Validation Plugin',
        '--description',
        'Checks create manifest validation.',
        '--author',
        'Ada Lovelace'
      )
    }
    args.push('--category', 'productivity', ...extra, '--skip-install', '--skip-git')
    await createCommand.parseAsync(args)
  } catch (error) {
    exited = error instanceof Error && error.message === 'exit 1'
  } finally {
    created = fs.existsSync(path.join(dir, name))
    exit.mockRestore()
    process.chdir(previous)
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return { exited, created }
}

beforeEach(() => {
  promptsMock.mockClear()
})

describe('create validates the manifest before writing', () => {
  it('refuses a plugin id longer than the manifest allows and creates nothing', async () => {
    const result = await attemptCreate('a'.repeat(101))
    expect(result).toEqual({ exited: true, created: false })
  })

  it('refuses an over-long tag and creates nothing', async () => {
    const result = await attemptCreate('valid-plugin', ['--tags', 'x'.repeat(31)])
    expect(result).toEqual({ exited: true, created: false })
  })

  it('refuses more tags than the manifest allows and creates nothing', async () => {
    const tags = Array.from({ length: 11 }, (_, index) => `tag${index}`).join(',')
    const result = await attemptCreate('valid-plugin', ['--tags', tags])
    expect(result).toEqual({ exited: true, created: false })
  })

  it('refuses my- before asking any question or creating anything', async () => {
    const result = await attemptCreate('my-', [], false)
    expect(result).toEqual({ exited: true, created: false })
    expect(promptsMock).not.toHaveBeenCalled()
  })

  it('refuses My_Plugin before asking any question or creating anything', async () => {
    const result = await attemptCreate('My_Plugin', [], false)
    expect(result).toEqual({ exited: true, created: false })
    expect(promptsMock).not.toHaveBeenCalled()
  })
})
