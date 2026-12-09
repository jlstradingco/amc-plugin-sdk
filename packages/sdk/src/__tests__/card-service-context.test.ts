import { describe, it, expect } from 'vitest'
import { createTestContext } from '../testing/index.js'

describe('createTestContext - ctx.cardService', () => {
  it('records each call with its function name and arguments, in order', async () => {
    const h = createTestContext()
    await h.ctx.cardService?.call('core.list')
    await h.ctx.cardService?.call('send.queue', { id: 'c1' })
    expect(h.cardServiceCalls).toEqual([{ fn: 'core.list' }, { fn: 'send.queue', args: { id: 'c1' } }])
  })

  it('answers null without an override', async () => {
    const h = createTestContext()
    await expect(h.ctx.cardService?.call('core.list')).resolves.toBeNull()
  })

  it('answers what the override returns, passing the call through', async () => {
    const h = createTestContext({ cardService: (fn, args) => ({ fn, args }) })
    await expect(h.ctx.cardService?.call('shelf.get', { n: 2 })).resolves.toEqual({
      fn: 'shelf.get',
      args: { n: 2 }
    })
  })
})
