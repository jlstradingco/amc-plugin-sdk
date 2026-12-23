import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PluginContext } from '../index.js'

type FakeContext = Pick<PluginContext, 'db' | 'storage' | 'secrets'>

export function describeFakeDbContract(label: string, makeContext: () => FakeContext): void {
  describe(label, () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('insert assigns id, created_at and updated_at and returns the row', async () => {
      const { db } = makeContext()
      const row = await db.insert('todos', { title: 'Buy milk', done: false })
      expect(row.id).toEqual(expect.any(String))
      expect(row.title).toBe('Buy milk')
      expect(row.done).toBe(false)
      expect(row.created_at).toEqual(expect.any(String))
      expect(row.updated_at).toEqual(expect.any(String))
    })

    it('query returns inserted rows, scoped per collection', async () => {
      const { db } = makeContext()
      await db.insert('todos', { title: 'a' })
      await db.insert('todos', { title: 'b' })
      await db.insert('notes', { title: 'n' })
      expect((await db.query('todos')).map((r) => r.title)).toEqual(['a', 'b'])
      expect(await db.query('notes')).toHaveLength(1)
    })

    it('query filters by where (equality, all keys AND-ed)', async () => {
      const { db } = makeContext()
      await db.insert('todos', { title: 'a', done: true })
      await db.insert('todos', { title: 'b', done: false })
      await db.insert('todos', { title: 'c', done: true })
      const done = await db.query('todos', { where: { done: true } })
      expect(done.map((r) => r.title).sort()).toEqual(['a', 'c'])
      const oneMatch = await db.query('todos', { where: { done: true, title: 'a' } })
      expect(oneMatch).toHaveLength(1)
    })

    it('query orders by orderBy (asc default, desc honored)', async () => {
      const { db } = makeContext()
      await db.insert('nums', { n: 3 })
      await db.insert('nums', { n: 1 })
      await db.insert('nums', { n: 2 })
      const asc = await db.query('nums', { orderBy: { n: 'asc' } })
      expect(asc.map((r) => r.n)).toEqual([1, 2, 3])
      const desc = await db.query('nums', { orderBy: { n: 'desc' } })
      expect(desc.map((r) => r.n)).toEqual([3, 2, 1])
    })

    it('query applies offset then limit', async () => {
      const { db } = makeContext()
      for (let i = 0; i < 5; i++) await db.insert('nums', { n: i })
      const page = await db.query('nums', { orderBy: { n: 'asc' }, limit: 2, offset: 1 })
      expect(page.map((r) => r.n)).toEqual([1, 2])
    })

    it('query returns one page of 100 rows when no limit is given, like Omniscio', async () => {
      const { db } = makeContext()
      for (let i = 0; i < 150; i++) await db.insert('nums', { n: i })
      expect(await db.query('nums')).toHaveLength(100)
      const second = await db.query('nums', { offset: 100 })
      expect(second.map((r) => r.n)).toEqual(Array.from({ length: 50 }, (_, i) => 100 + i))
      expect(await db.query('nums', { limit: 50_000 })).toHaveLength(150)
    })

    it('getById returns the stored row or null', async () => {
      const { db } = makeContext()
      const row = await db.insert('todos', { title: 'a' })
      const found = await db.getById('todos', row.id)
      expect(found?.title).toBe('a')
      expect(await db.getById('todos', 'missing')).toBeNull()
    })

    it('update merges fields, bumps updated_at, and persists', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
      const { db } = makeContext()
      const row = await db.insert('todos', { title: 'a', done: false })
      expect(row.updated_at).toBe('2026-01-01T00:00:00.000Z')
      vi.setSystemTime(new Date('2026-01-01T00:05:00.000Z'))
      await db.update('todos', row.id, { done: true })
      const reread = await db.getById('todos', row.id)
      expect(reread?.done).toBe(true)
      expect(reread?.title).toBe('a')
      expect(reread?.updated_at).toBe('2026-01-01T00:05:00.000Z')
      expect(reread?.created_at).toBe('2026-01-01T00:00:00.000Z')
    })

    it('update rejects for an unknown id', async () => {
      const { db } = makeContext()
      await expect(db.update('todos', 'nope', { done: true })).rejects.toThrow()
    })

    it('delete removes one row and leaves the others', async () => {
      const { db } = makeContext()
      const row = await db.insert('todos', { title: 'a' })
      await db.insert('todos', { title: 'b' })
      await db.delete('todos', row.id)
      expect((await db.query('todos')).map((r) => r.title)).toEqual(['b'])
    })

    it('deleteWhere removes all matching rows and leaves the rest', async () => {
      const { db } = makeContext()
      await db.insert('todos', { title: 'a', done: true })
      await db.insert('todos', { title: 'b', done: false })
      await db.insert('todos', { title: 'c', done: true })
      await db.deleteWhere('todos', { done: true })
      expect((await db.query('todos')).map((r) => r.title)).toEqual(['b'])
    })

    it('returns copies — mutating a returned row does not corrupt the store', async () => {
      const { db } = makeContext()
      const inserted = await db.insert('todos', { title: 'a' })
      inserted.title = 'mutated-insert'
      const queried = await db.query('todos')
      queried[0].title = 'mutated-query'
      const fetched = await db.getById('todos', inserted.id)
      expect(fetched).not.toBeNull()
      if (fetched !== null) fetched.title = 'mutated-getById'
      const updated = await db.update('todos', inserted.id, { done: true })
      updated.title = 'mutated-update'
      const reread = await db.getById('todos', inserted.id)
      expect(reread?.title).toBe('a')
      expect((await db.query('todos'))[0].title).toBe('a')
    })

    it('updateIf writes when the expectation holds and reports the loss when it does not', async () => {
      const { db } = makeContext()
      const row = await db.insert('runs', { status: 'running' })
      const lost = await db.updateIf('runs', row.id, { status: 'done' }, { status: 'stopped' })
      const won = await db.updateIf('runs', row.id, { status: 'running' }, { status: 'stopped' })
      expect(lost.updated).toBe(false)
      expect(lost.row?.status).toBe('running')
      expect(won.updated).toBe(true)
      expect(won.row?.status).toBe('stopped')
    })

    it('updateIf treats an absent column as null, like the host', async () => {
      const { db } = makeContext()
      const row = await db.insert('runs', { status: 'running' })
      const wins = await db.updateIf('runs', row.id, { ended_at: null }, { ended_at: 'now' })
      const loses = await db.updateIf('runs', row.id, { ended_at: null }, { ended_at: 'later' })
      expect(wins.updated).toBe(true)
      expect(loses.updated).toBe(false)
      expect(loses.row?.ended_at).toBe('now')
    })

    it('updateIf reports a missing row as not updated and rejects an empty expect', async () => {
      const { db } = makeContext()
      expect(await db.updateIf('runs', 'nope', { status: 'running' }, {})).toEqual({
        updated: false,
        row: null
      })
      const row = await db.insert('runs', { status: 'running' })
      await expect(db.updateIf('runs', row.id, {}, { status: 'x' })).rejects.toThrow()
    })

    it('upsert inserts when the key tuple is absent', async () => {
      const { db } = makeContext()
      const row = await db.upsert('results', ['worktree', 'file'], {
        worktree: 'w1',
        file: 'a.ts',
        status: 'pass'
      })
      expect(row.id).toBeTruthy()
      expect(row.status).toBe('pass')
      expect(await db.query('results')).toHaveLength(1)
    })

    it('upsert updates in place on a collision, preserving id and created_at', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
      const { db } = makeContext()
      const first = await db.upsert('results', ['worktree', 'file'], {
        worktree: 'w1',
        file: 'a.ts',
        status: 'pass'
      })
      vi.setSystemTime(new Date('2026-01-01T00:05:00.000Z'))
      const second = await db.upsert('results', ['worktree', 'file'], {
        worktree: 'w1',
        file: 'a.ts',
        status: 'fail'
      })
      const rows = await db.query('results')
      expect(rows).toHaveLength(1)
      expect(rows[0].status).toBe('fail')
      expect(rows[0].updated_at).toBe('2026-01-01T00:05:00.000Z')
      expect(second.id).toBe(first.id)
      expect(second.created_at).toBe(first.created_at)
    })

    it('upsert treats the tuple as composite — a partial match is a new row', async () => {
      const { db } = makeContext()
      await db.upsert('results', ['worktree', 'file'], { worktree: 'w1', file: 'a.ts' })
      await db.upsert('results', ['worktree', 'file'], { worktree: 'w1', file: 'b.ts' })
      expect(await db.query('results')).toHaveLength(2)
    })

    it('upsert rejects the inputs the host rejects', async () => {
      const { db } = makeContext()
      await expect(db.upsert('results', [], { worktree: 'w1' })).rejects.toThrow()
      await expect(db.upsert('results', ['worktree'], {})).rejects.toThrow()
      await expect(db.upsert('results', ['worktree'], { file: 'a.ts' })).rejects.toThrow()
    })

    it('count returns the per-collection total', async () => {
      const { db } = makeContext()
      await db.insert('todos', { title: 'a' })
      await db.insert('todos', { title: 'b' })
      await db.insert('other', { title: 'c' })
      expect(await db.count('todos')).toBe(2)
      expect(await db.count('other')).toBe(1)
    })

    it('stats reports the degraded payload-estimate method, never a faked dbstat', async () => {
      const ctx = makeContext()
      await ctx.db.insert('todos', { title: 'a' })
      await ctx.storage.set('k', 'v')
      await ctx.secrets.set('s', 'token')
      const stats = await ctx.db.stats()
      expect(stats.method).toBe('payload-estimate')
      expect(stats.totalRows).toBe(1)
      expect(stats.collections.find((c) => c.name === 'todos')?.rows).toBe(1)
      expect(stats.totalBytes).toBeGreaterThan(0)
      expect(stats.kvBytes).toBeGreaterThan(0)
      expect(stats.secretsBytes).toBeGreaterThan(0)
    })
  })
}
