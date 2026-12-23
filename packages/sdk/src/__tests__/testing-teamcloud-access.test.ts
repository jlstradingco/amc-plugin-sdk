import { describe, it, expect } from 'vitest'
import { createTestContext } from '../testing/index.js'

const closed = { lockedOpenToMembers: false, stopped: false, present: false }
const open = { lockedOpenToMembers: true, stopped: false, present: false }

describe('teamCloud - locked-area access control', () => {
  it('starts closed and round-trips setAccess through access', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.teamCloud!.access()).toEqual(closed)
    expect(await ctx.teamCloud!.setAccess({ open: true })).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({ ...open, present: true })
    expect(await ctx.teamCloud!.setAccess({ open: false })).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({ ...closed, present: true })
    expect(await ctx.teamCloud!.stop(true)).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({ ...closed, present: true, stopped: true })
  })

  it('round-trips the stop flag through access', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.teamCloud!.stop(true)).toEqual({ ok: true })
    expect((await ctx.teamCloud!.access()).stopped).toBe(true)
    expect(await ctx.teamCloud!.stop(false)).toEqual({ ok: true })
    expect((await ctx.teamCloud!.access()).stopped).toBe(false)
  })

  it('setting a record does not make the team cloud read as present', async () => {
    const { ctx } = createTestContext()
    expect(
      await ctx.teamCloud!.set({ area: 'shared', id: 'r1', data: { a: 1 }, rev: 1 })
    ).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual(closed)
  })
})
