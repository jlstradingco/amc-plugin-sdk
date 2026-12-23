import { describe, it, expect } from 'vitest'
import { parseTagsInput } from '../commands/create.js'

describe('parseTagsInput', () => {
  it('splits, trims and lowercases comma-separated tags in order', () => {
    expect(parseTagsInput('Linter, Security ,  DevOps', 'other')).toEqual([
      'linter',
      'security',
      'devops',
    ])
  })

  it('falls back to the category when the input is empty or missing', () => {
    expect(parseTagsInput('', 'productivity')).toEqual(['productivity'])
    expect(parseTagsInput(undefined, 'development')).toEqual(['development'])
    expect(parseTagsInput('   ,  , ', 'testing')).toEqual(['testing'])
  })

  it('dedupes and drops control chars and angle brackets', () => {
    expect(parseTagsInput('chat, chat, <script>, ok', 'other')).toEqual([
      'chat',
      'ok',
    ])
  })

  it('passes every distinct tag to the manifest validator without hand limits', () => {
    const many = Array.from({ length: 15 }, (_, i) => `t${i}`).join(',')
    expect(parseTagsInput(many, 'other')).toHaveLength(15)
    expect(parseTagsInput('x'.repeat(31), 'other')).toEqual(['x'.repeat(31)])
  })
})
