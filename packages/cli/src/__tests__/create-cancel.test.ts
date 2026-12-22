import { describe, it, expect, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import prompts from 'prompts'
import { createCommand } from '../commands/create.js'

const UP_TO_AUTHOR = ['Cancelled Plugin', 'Stops on Ctrl+C.', 'Ada Lovelace']

describe('create cancelled with Ctrl+C', () => {
  it.each([
    ['display name', [new Error('Ctrl+C')]],
    ['category', [...UP_TO_AUTHOR, new Error('Ctrl+C')]],
    ['tags', [...UP_TO_AUTHOR, 'other', new Error('Ctrl+C')]],
    ['icon', [...UP_TO_AUTHOR, 'other', '', new Error('Ctrl+C')]],
  ])('builds nothing when pressed at the %s question', async (_question, answers) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omniscio-create-cancel-'))
    const previous = process.cwd()
    const exit = vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${code}`)
    })
    process.chdir(dir)
    prompts.inject(answers)
    try {
      await expect(
        createCommand.parseAsync(['node', 'create', 'cancelled-plugin', '--skip-install', '--skip-git']),
      ).rejects.toThrow('exit 1')
      expect(fs.existsSync(path.join(dir, 'cancelled-plugin'))).toBe(false)
    } finally {
      exit.mockRestore()
      process.chdir(previous)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
