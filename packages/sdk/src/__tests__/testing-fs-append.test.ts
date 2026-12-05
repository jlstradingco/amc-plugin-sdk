import { describe, it, expect } from 'vitest'
import { createTestContext } from '../testing/index.js'

// The in-memory ctx.fs a plugin author tests against must treat `append` like the host does,
// or a plugin that sends a big file in pieces passes its own tests and breaks in the app.
describe('createTestContext — ctx.fs.writeFile in pieces', () => {
  it('joins text pieces sent with append, and a plain write starts the file over', async () => {
    const { ctx } = createTestContext()

    await ctx.fs.writeFile('log.txt', 'one ')
    await ctx.fs.writeFile('log.txt', 'two ', { append: true })
    await ctx.fs.writeFile('log.txt', 'three', { append: true })
    expect(await ctx.fs.readFile('log.txt')).toBe('one two three')

    await ctx.fs.writeFile('log.txt', 'fresh')
    expect(await ctx.fs.readFile('log.txt')).toBe('fresh')
  })

  it('joins base64 pieces as bytes, not as two padded strings', async () => {
    const { ctx } = createTestContext()
    const first = btoa(String.fromCharCode(0, 128, 255, 1)) // 4 bytes: padded base64
    const second = btoa(String.fromCharCode(254, 0)) // 2 bytes: padded base64

    await ctx.fs.writeFile('scan.bin', first, { encoding: 'base64' })
    await ctx.fs.writeFile('scan.bin', second, { encoding: 'base64', append: true })

    const joined = atob(await ctx.fs.readFile('scan.bin', { encoding: 'base64' }))
    expect([...joined].map((c) => c.charCodeAt(0))).toEqual([0, 128, 255, 1, 254, 0])
  })

  it('creates the file when the first piece is an append', async () => {
    const { ctx } = createTestContext()

    await ctx.fs.writeFile('new.txt', 'start', { append: true })

    expect(await ctx.fs.readFile('new.txt')).toBe('start')
  })
})
