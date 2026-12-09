import { describe, it, expect } from 'vitest'
import { createTestContext } from '../testing/index.js'

describe('teamCloud - locked-area access control', () => {
  it('starts closed and round-trips setAccess through access', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.teamCloud!.access()).toEqual({ lockedOpenToMembers: false })
    expect(await ctx.teamCloud!.setAccess({ open: true })).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({ lockedOpenToMembers: true })
    expect(await ctx.teamCloud!.setAccess({ open: false })).toEqual({ ok: true })
    expect(await ctx.teamCloud!.access()).toEqual({ lockedOpenToMembers: false })
  })
})
