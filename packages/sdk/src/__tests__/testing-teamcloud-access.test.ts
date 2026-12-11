import { describe, it, expect } from 'vitest'
import { createTestContext } from '../testing/index.js'

describe('teamCloud - locked-area access control', () => {
  it('starts closed and round-trips setAccess through access', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.teamCloud!.access()).toEqual({
      lockedOpenToMembers: false,
      stopped: false,
      present: true
    })
    expect(await ctx.teamCloud!.setAccess({ open: true })).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({
      lockedOpenToMembers: true,
      stopped: false,
      present: true
    })
    expect(await ctx.teamCloud!.setAccess({ open: false })).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({
      lockedOpenToMembers: false,
      stopped: false,
      present: true
    })
  })

  it('round-trips the stop flag through access', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.teamCloud!.stop(true)).toEqual({ ok: true })
    expect((await ctx.teamCloud!.access()).stopped).toBe(true)
    expect(await ctx.teamCloud!.stop(false)).toEqual({ ok: true })
    expect((await ctx.teamCloud!.access()).stopped).toBe(false)
  })
})
