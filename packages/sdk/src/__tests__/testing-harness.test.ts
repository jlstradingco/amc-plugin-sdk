import { describe, it, expect } from 'vitest'
import { createTestContext, hostQueryPage } from '../testing/index.js'
import { HOST_DB_QUERY_PAGE } from './fixtures/host-mirror.js'

const RUNS_MANIFEST = {
  storage: {
    collections: {
      runs: { columns: { status: 'text' } }
    }
  }
}

describe('createTestContext — identity + defaults', () => {
  it('exposes plugin identity and a dataDir', () => {
    const h = createTestContext({ pluginId: 'demo', pluginVersion: '2.1.0' })
    expect(h.ctx.pluginId).toBe('demo')
    expect(h.ctx.pluginVersion).toBe('2.1.0')
    expect(typeof h.ctx.dataDir).toBe('string')
  })

  it('defaults identity when not supplied', () => {
    const h = createTestContext()
    expect(h.ctx.pluginId).toBeTruthy()
    expect(h.ctx.pluginVersion).toBeTruthy()
  })
})

describe('storage', () => {
  it('round-trips set/get/list/delete in memory', async () => {
    const { ctx } = createTestContext()
    await ctx.storage.set('a', 1)
    await ctx.storage.set('b:x', 'hi')
    await ctx.storage.set('b:y', 'yo')
    expect(await ctx.storage.get('a')).toBe(1)
    const bItems = await ctx.storage.list('b:')
    expect(bItems.map((i) => i.key).sort()).toEqual(['b:x', 'b:y'])
    await ctx.storage.delete('a')
    expect(await ctx.storage.get('a')).toBeUndefined()
  })
})

describe('db — real in-memory collection', () => {
  it('insert assigns id + timestamps and query returns rows', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('notes', { title: 'first', done: false })
    expect(row.id).toBeTruthy()
    expect(row.created_at).toBeTruthy()
    const all = await ctx.db.query('notes')
    expect(all).toHaveLength(1)
    expect(all[0].title).toBe('first')
  })

  it('query filters by where, sorts by orderBy, and limits', async () => {
    const { ctx } = createTestContext()
    await ctx.db.insert('t', { name: 'c', pri: 3 })
    await ctx.db.insert('t', { name: 'a', pri: 1 })
    await ctx.db.insert('t', { name: 'b', pri: 2 })
    await ctx.db.insert('t', { name: 'a', pri: 9 })

    const onlyA = await ctx.db.query('t', { where: { name: 'a' } })
    expect(onlyA).toHaveLength(2)

    const sorted = await ctx.db.query('t', { orderBy: { pri: 'asc' } })
    expect(sorted.map((r) => r.pri)).toEqual([1, 2, 3, 9])

    const desc = await ctx.db.query('t', { orderBy: { pri: 'desc' }, limit: 2 })
    expect(desc.map((r) => r.pri)).toEqual([9, 3])
  })

  it('rejects a sort direction other than asc or desc, as the host does', async () => {
    const { ctx } = createTestContext()
    await ctx.db.insert('t', { pri: 1 })
    await ctx.db.insert('t', { pri: 2 })
    await expect(ctx.db.query('t', { orderBy: { pri: 'DESC' } as never })).rejects.toThrow(
      /invalid orderBy/
    )
  })

  it('getById, update, delete, deleteWhere work', async () => {
    const { ctx } = createTestContext()
    const a = await ctx.db.insert('c', { v: 1 })
    const b = await ctx.db.insert('c', { v: 2 })
    expect((await ctx.db.getById('c', String(a.id)))?.v).toBe(1)

    await ctx.db.update('c', String(a.id), { v: 42 })
    expect((await ctx.db.getById('c', String(a.id)))?.v).toBe(42)

    await ctx.db.delete('c', String(b.id))
    expect(await ctx.db.getById('c', String(b.id))).toBeNull()

    await ctx.db.deleteWhere('c', { v: 42 })
    expect(await ctx.db.query('c')).toHaveLength(0)
  })
})

// Omniscio returns one page of 100 rows when a query gives no limit. A double that returned every
// row let code that reads only the first page pass its tests (retireRows did, on PR #83).
describe('db.query pages exactly like Omniscio', () => {
  async function table(size: number) {
    const harness = createTestContext()
    const ids: string[] = []
    for (let n = 0; n < size; n++) ids.push(String((await harness.ctx.db.insert('t', { n })).id))
    return { db: harness.ctx.db, ids }
  }

  it('returns the first 100 rows, in insertion order, when no limit is given', async () => {
    const { db, ids } = await table(250)
    const rows = await db.query('t')
    expect(rows.map((row) => row.id)).toEqual(ids.slice(0, HOST_DB_QUERY_PAGE.defaultLimit))
  })

  it('reaches every row with limit and offset', async () => {
    const { db, ids } = await table(250)
    const pages = [0, 100, 200].map((offset) => db.query('t', { limit: 100, offset }))
    const seen = (await Promise.all(pages)).flat().map((row) => row.id)
    expect(seen).toEqual(ids)
  })

  it.each([
    [{}, { offset: 0, limit: 100 }],
    [{ limit: 0 }, { offset: 0, limit: 1 }],
    [{ limit: -5 }, { offset: 0, limit: 1 }],
    [{ limit: 2.7 }, { offset: 0, limit: 2 }],
    [{ limit: 'many' }, { offset: 0, limit: 100 }],
    [{ limit: null }, { offset: 0, limit: 100 }],
    [{ limit: 50_000 }, { offset: 0, limit: HOST_DB_QUERY_PAGE.maxLimit }],
    [{ offset: '5' }, { offset: 5, limit: 100 }],
    [{ offset: -3 }, { offset: 0, limit: 100 }],
    [{ offset: 2_000_000 }, { offset: HOST_DB_QUERY_PAGE.maxOffset, limit: 100 }],
  ])('turns %j into the page the host would read: %j', (options, page) => {
    expect(hostQueryPage(options as never)).toEqual(page)
  })
})

// The harness has to honour `upsert`/`count`/`stats` or `PluginDb` is a lie to the
// author: the types promise the methods, and a plugin that calls one in its own test
// suite would hit `undefined is not a function` on a surface the host implements.
describe('db.upsert — atomic insert-or-update on a key tuple', () => {
  it('inserts when the key tuple is absent', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.upsert('results', ['worktree', 'file'], {
      worktree: 'w1',
      file: 'a.ts',
      status: 'pass'
    })
    expect(row.id).toBeTruthy()
    expect(row.created_at).toBeTruthy()
    expect(row.status).toBe('pass')
    expect(await ctx.db.query('results')).toHaveLength(1)
  })

  it('updates in place on a colliding tuple — one row, id + created_at preserved', async () => {
    const { ctx } = createTestContext()
    const first = await ctx.db.upsert('results', ['worktree', 'file'], {
      worktree: 'w1',
      file: 'a.ts',
      status: 'pass'
    })
    const second = await ctx.db.upsert('results', ['worktree', 'file'], {
      worktree: 'w1',
      file: 'a.ts',
      status: 'fail'
    })

    const rows = await ctx.db.query('results')
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('fail')
    expect(second.id).toBe(first.id)
    expect(second.created_at).toBe(first.created_at)
  })

  it('treats the tuple as composite — a partial match is a different row', async () => {
    const { ctx } = createTestContext()
    await ctx.db.upsert('results', ['worktree', 'file'], { worktree: 'w1', file: 'a.ts' })
    await ctx.db.upsert('results', ['worktree', 'file'], { worktree: 'w1', file: 'b.ts' })
    expect(await ctx.db.query('results')).toHaveLength(2)
  })

  it('rejects an empty key tuple — that would silently overwrite an arbitrary row', async () => {
    const { ctx } = createTestContext()
    await expect(ctx.db.upsert('results', [], { worktree: 'w1' })).rejects.toThrow()
  })

  it('treats a NULL in the conflict tuple as distinct, inserting a new row as SQLite does', async () => {
    const { ctx } = createTestContext()
    const first = await ctx.db.upsert('links', ['project_id', 'slug'], {
      project_id: null,
      slug: 'same',
      count: 1
    })
    const second = await ctx.db.upsert('links', ['project_id', 'slug'], {
      project_id: null,
      slug: 'same',
      count: 2
    })

    const rows = await ctx.db.query('links')
    expect(rows).toHaveLength(2)
    expect(second.id).not.toBe(first.id)
    expect(rows.map((row) => row.count).sort()).toEqual([1, 2])
  })
})

describe('db.writeBatch - atomic multi-step writes', () => {
  it('applies insert, upsert and deleteWhere steps and answers one change count per step', async () => {
    const { ctx } = createTestContext()
    await ctx.db.insert('notes', { tag: 'old', title: 'Old' })

    const result = await ctx.db.writeBatch([
      { op: 'insert', collection: 'notes', data: { tag: 'new', title: 'New' } },
      { op: 'upsert', collection: 'notes', conflictColumns: ['tag'], data: { tag: 'old', title: 'Updated' } },
      { op: 'deleteWhere', collection: 'notes', where: { tag: 'new' } }
    ])

    expect(result).toEqual([1, 1, 1])
    const rows = await ctx.db.query('notes')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.title).toBe('Updated')
  })

  it('commits nothing when a later step is refused', async () => {
    const { ctx } = createTestContext()

    await expect(
      ctx.db.writeBatch([
        { op: 'insert', collection: 'notes', data: { title: 'First' } },
        { op: 'upsert', collection: 'notes', conflictColumns: [], data: { title: 'Bad' } }
      ])
    ).rejects.toThrow()

    expect(await ctx.db.query('notes')).toHaveLength(0)
  })

  it('treats a NULL in a writeBatch upsert conflict tuple as distinct', async () => {
    const { ctx } = createTestContext()
    await ctx.db.writeBatch([
      { op: 'upsert', collection: 'notes', conflictColumns: ['tag'], data: { tag: null, title: 'One' } },
      { op: 'upsert', collection: 'notes', conflictColumns: ['tag'], data: { tag: null, title: 'Two' } }
    ])
    const rows = await ctx.db.query('notes')
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.title).sort()).toEqual(['One', 'Two'])
  })
})

describe('widget set and clear require a complete selector', () => {
  it('rejects a selector with no widgetId, and records nothing', async () => {
    const h = createTestContext()
    const spec = { shape: 'stat', value: '1' } as never
    await expect(h.ctx.widget!.set(spec, {} as never)).rejects.toThrow(
      /widget\.set: args\[1\]\.widgetId/
    )
    await expect(h.ctx.widget!.clear({} as never)).rejects.toThrow(
      /widget\.clear: args\[0\]\.widgetId/
    )
    expect(h.widgetSpecs).toEqual({})
    expect(h.widgetCleared).toEqual([])
  })

  it('rejects a widgetId that is empty, not a string or too long, and rejects unknown selector keys', async () => {
    const h = createTestContext()
    const spec = { shape: 'stat', value: '1' } as never
    await expect(h.ctx.widget!.set(spec, { widgetId: '' })).rejects.toThrow(
      /widget\.set: args\[1\]\.widgetId/
    )
    await expect(h.ctx.widget!.set(spec, { widgetId: 7 } as never)).rejects.toThrow(
      /widget\.set: args\[1\]\.widgetId/
    )
    await expect(
      h.ctx.widget!.set(spec, { widgetId: 'status', extra: true } as never)
    ).rejects.toThrow(/widget\.set: args\[1\]\.widgetId/)
    await expect(h.ctx.widget!.set(spec, { widgetId: 'w'.repeat(33) })).rejects.toThrow(
      /widget\.set: args\[1\]\.widgetId/
    )
    expect(h.widgetSpecs).toEqual({})
  })

  it('accepts a complete selector and clear with no selector empties every widget', async () => {
    const h = createTestContext()
    const spec = { shape: 'stat', value: '1' } as never
    await h.ctx.widget!.set(spec)
    await h.ctx.widget!.set(spec, { widgetId: 'status' })
    expect(h.widgetSpecs).toEqual({ '': spec, status: spec })
    await h.ctx.widget!.clear({ widgetId: 'status' })
    expect(h.widgetSpecs).toEqual({ '': spec })
    await h.ctx.widget!.clear()
    expect(h.widgetSpecs).toEqual({})
    expect(h.widgetCleared).toEqual(['status', ''])
  })
})

describe('db.updateIf — conditional update with the host’s win and loss answers', () => {
  it('writes and reports updated:true when every expectation holds', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('runs', { status: 'running' })

    const result = await ctx.db.updateIf('runs', row.id, { status: 'running' }, { status: 'stopped' })

    expect(result.updated).toBe(true)
    expect(result.row?.status).toBe('stopped')
    expect((await ctx.db.getById('runs', row.id))?.status).toBe('stopped')
  })

  it('reports updated:false with the current row and writes nothing when one no longer holds', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('runs', { status: 'running' })
    await ctx.db.update('runs', row.id, { status: 'done' })

    const result = await ctx.db.updateIf('runs', row.id, { status: 'running' }, { status: 'stopped' })

    expect(result.updated).toBe(false)
    expect(result.row?.status).toBe('done')
    expect((await ctx.db.getById('runs', row.id))?.status).toBe('done')
  })

  it('treats an absent column as null, like the host’s empty column', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('runs', { status: 'running' })

    const wins = await ctx.db.updateIf('runs', row.id, { ended_at: null }, { ended_at: 'now' })
    const loses = await ctx.db.updateIf('runs', row.id, { ended_at: null }, { ended_at: 'later' })

    expect(wins.updated).toBe(true)
    expect(loses.updated).toBe(false)
    expect(loses.row?.ended_at).toBe('now')
  })

  it('reports a missing row as updated:false with a null row, not as an error', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.db.updateIf('runs', 'nope', { status: 'running' }, { status: 'x' })).toEqual({
      updated: false,
      row: null
    })
  })

  it('rejects an empty expect, as the host does', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('runs', { status: 'running' })
    await expect(ctx.db.updateIf('runs', row.id, {}, { status: 'x' })).rejects.toThrow(
      /expect needs 1 to 16 columns/
    )
    expect((await ctx.db.getById('runs', row.id))?.status).toBe('running')
  })

  it('rejects more than 16 expected columns, as the host does', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('runs', { status: 'running' })
    const expectMany = Object.fromEntries(Array.from({ length: 17 }, (_, index) => [`c${index}`, 1]))
    await expect(ctx.db.updateIf('runs', row.id, expectMany, { status: 'x' })).rejects.toThrow(
      /expect needs 1 to 16 columns/
    )
  })

  it('accepts a declared column that is absent from every row, as the host does', async () => {
    const manifest = {
      storage: { collections: { runs: { columns: { status: 'text', ended_at: 'text' } } } }
    }
    const { ctx } = createTestContext({ manifest })
    const row = await ctx.db.insert('runs', { status: 'running' })
    const result = await ctx.db.updateIf('runs', row.id, { ended_at: null }, { ended_at: 'now' })
    expect(result.updated).toBe(true)
    expect(result.row?.ended_at).toBe('now')
  })

  it('refuses a field column the collection does not have, and writes nothing', async () => {
    const { ctx } = createTestContext({ manifest: RUNS_MANIFEST })
    const row = await ctx.db.insert('runs', { status: 'running' })
    await expect(
      ctx.db.updateIf('runs', row.id, { status: 'running' }, { stauts: 'stopped' })
    ).rejects.toThrow(
      'plugin-storage: collection "runs" has no column "stauts". Writable columns: created_at, id, status, updated_at. Declare the column in the manifest\'s columns block, or remove it from the write.'
    )
    expect((await ctx.db.getById('runs', row.id))?.status).toBe('running')
  })

  it('refuses a misspelled expected column with the host SQLite error, and writes nothing', async () => {
    const { ctx } = createTestContext({ manifest: RUNS_MANIFEST })
    const row = await ctx.db.insert('runs', { status: 'running' })
    await expect(
      ctx.db.updateIf('runs', row.id, { stauts: 'running' }, { status: 'stopped' })
    ).rejects.toThrow(/no such column: stauts/)
    await expect(
      ctx.db.updateIf('runs', row.id, { stauts: null }, { status: 'stopped' })
    ).rejects.toThrow(/no such column: stauts/)
    expect((await ctx.db.getById('runs', row.id))?.status).toBe('running')
  })

  it('refuses a boolean expectation, as the host schema does', async () => {
    const { ctx } = createTestContext()
    const row = await ctx.db.insert('runs', { status: 'running', active: 1 })
    await expect(
      ctx.db.updateIf('runs', row.id, { active: true } as never, { status: 'stopped' })
    ).rejects.toThrow(/db\.updateIf: args\[2\]\.active .*Invalid input/)
    expect((await ctx.db.getById('runs', row.id))?.status).toBe('running')
  })
})

describe('db.count + db.stats', () => {
  it('count returns the row total for one collection only', async () => {
    const { ctx } = createTestContext()
    await ctx.db.insert('a', { v: 1 })
    await ctx.db.insert('a', { v: 2 })
    await ctx.db.insert('b', { v: 3 })
    expect(await ctx.db.count('a')).toBe(2)
    expect(await ctx.db.count('b')).toBe(1)
    // Deliberately NOT asserting count() on a never-written collection: the host throws
    // there ("no such table") and this store returns 0, so pinning either number would
    // lock a contract one of the two does not honour.
  })

  it('stats defaults to the payload-estimate method and reports per-collection rows', async () => {
    const { ctx } = createTestContext()
    await ctx.db.insert('a', { v: 1 })
    await ctx.db.insert('b', { v: 2 })
    await ctx.storage.set('k', 'v')
    await ctx.secrets.set('s', 'token')

    const stats = await ctx.db.stats()
    // In memory there are no SQLite pages to measure, so the honest default is the
    // degraded method the host also reports when `dbstat` is unavailable.
    expect(stats.method).toBe('payload-estimate')
    expect(stats.totalRows).toBe(2)
    expect(stats.collections.map((c) => c.name).sort()).toEqual(['a', 'b'])
    expect(stats.collections.every((c) => c.rows === 1)).toBe(true)
    expect(stats.totalBytes).toBeGreaterThan(0)
    expect(stats.kvBytes).toBeGreaterThan(0)
    expect(stats.secretsBytes).toBeGreaterThan(0)
  })

  // The host reports 'dbstat' on a healthy install and its docs tell authors to branch
  // on `method`. Without a seed that branch could never be reached from a test.
  it('stats method is seedable so the dbstat branch is reachable', async () => {
    const { ctx } = createTestContext({ db: { statsMethod: 'dbstat' } })
    await ctx.db.insert('a', { v: 1 })
    const stats = await ctx.db.stats()
    expect(stats.method).toBe('dbstat')
    expect(stats.totalRows).toBe(1)
  })
})

describe('settings — seeded from options', () => {
  it('returns seeded values', async () => {
    const { ctx } = createTestContext({ settings: { apiKey: 'sk-1', limit: 5 } })
    expect(await ctx.settings.get('apiKey')).toBe('sk-1')
    expect(await ctx.settings.getAll()).toEqual({ apiKey: 'sk-1', limit: 5 })
  })
})

describe('capture surfaces', () => {
  it('records toasts, notifications, logs, events, badges, inbox', async () => {
    const h = createTestContext()
    h.ctx.toast.show({ type: 'success', message: 'yay' })
    h.ctx.toast.notify({ title: 'T', body: 'B' })
    h.ctx.log.info('hello', 1)
    h.ctx.log.error('boom')
    h.ctx.sidebar.setBadge(7)
    // `status` and `timestamp` are REQUIRED — the host drops the whole batch
    // silently if either is missing, so the types now insist on them.
    h.ctx.sidebar.setItems([{ id: 's1', title: 'S', status: 'idle' }])
    await h.ctx.inbox.setItems([
      { id: 'i1', title: 'I', timestamp: '2026-08-11T00:00:00.000Z' }
    ])
    h.ctx.events.emit('ch', { n: 1 })

    expect(h.toasts).toEqual([{ type: 'success', message: 'yay' }])
    expect(h.notifications).toEqual([{ title: 'T', body: 'B' }])
    expect(h.logs.filter((l) => l.level === 'error')).toHaveLength(1)
    expect(h.sidebarBadge).toBe(7)
    expect(h.sidebarItems).toHaveLength(1)
    expect(h.inboxItems).toHaveLength(1)
    expect(h.emittedEvents).toEqual([{ channel: 'ch', data: { n: 1 } }])
  })
})

describe('inbox.resolveAlert', () => {
  it('withdraws the card the plugin posted and records the call', async () => {
    const h = createTestContext()
    await h.ctx.inbox.postAlert({ title: 'Scan failed', body: 'b', dedupKey: 'scan' })
    await h.ctx.inbox.resolveAlert({ dedupKey: 'scan' })

    expect(h.inboxAlerts).toEqual([])
    expect(h.inboxResolved).toEqual([{ dedupKey: 'scan' }])
  })

  it('resolves nothing without error when no card carries that key', async () => {
    const h = createTestContext()
    await h.ctx.inbox.resolveAlert({ dedupKey: 'never-posted' })

    expect(h.inboxAlerts).toEqual([])
    expect(h.inboxResolved).toEqual([{ dedupKey: 'never-posted' }])
  })

  it('leaves a card posted for a different destination alone', async () => {
    const h = createTestContext()
    await h.ctx.inbox.postAlert({ title: 'T', body: 'b', dedupKey: 'queue', openPlugin: true })
    await h.ctx.inbox.resolveAlert({ dedupKey: 'queue' })

    expect(h.inboxAlerts).toHaveLength(1)
  })
})

describe('inbox.onDismiss', () => {
  it('hands a subscribed plugin the dismissal of its own row', () => {
    const h = createTestContext()
    const seen: Array<{ itemId: string; dismissed: boolean }> = []
    h.ctx.inbox.onDismiss((dismissal) => seen.push(dismissal))

    h.dismissInboxItem('i1')

    expect(seen).toEqual([{ itemId: 'i1', dismissed: true }])
  })

  it('hands the plugin the undo of a dismissal as dismissed false', () => {
    const h = createTestContext()
    const seen: Array<{ itemId: string; dismissed: boolean }> = []
    h.ctx.inbox.onDismiss((dismissal) => seen.push(dismissal))

    h.dismissInboxItem('i1', false)

    expect(seen).toEqual([{ itemId: 'i1', dismissed: false }])
  })

  it('stops delivering once the returned unsubscribe is called', () => {
    const h = createTestContext()
    const seen: string[] = []
    const unsubscribe = h.ctx.inbox.onDismiss((dismissal) => seen.push(dismissal.itemId))

    h.dismissInboxItem('first')
    unsubscribe()
    h.dismissInboxItem('second')

    expect(seen).toEqual(['first'])
  })

  it('is a silent no-op for a plugin that never subscribed', () => {
    const h = createTestContext()
    expect(() => h.dismissInboxItem('i1')).not.toThrow()
  })
})

describe('sessions.linkPullRequest', () => {
  it('answers with the link the host would store and records the call', async () => {
    const h = createTestContext()
    const { sessionId } = await h.ctx.sessions.create({ prompt: 'open a PR' })

    const result = await h.ctx.sessions.linkPullRequest(sessionId, {
      url: 'https://github.com/acme/widget/pull/42',
      snapshot: { title: 'Add the widget', state: 'open', headBranch: 'feat/widget' }
    })

    expect(result).toMatchObject({
      linked: true,
      link: {
        host: 'github.com',
        repository: 'acme/widget',
        number: 42,
        url: 'https://github.com/acme/widget/pull/42',
        sessionId,
        source: 'created',
        snapshot: {
          title: 'Add the widget',
          state: 'open',
          headBranch: 'feat/widget',
          baseBranch: null,
          isDraft: null
        }
      }
    })
    expect(h.pullRequestLinks).toEqual([
      { sessionId, url: 'https://github.com/acme/widget/pull/42' }
    ])
  })

  it('refuses a session it never created, before it looks at the URL', async () => {
    const h = createTestContext()

    await expect(
      h.ctx.sessions.linkPullRequest('never-created', { url: 'not a url' })
    ).rejects.toThrow(/Session not found/)
  })

  it('refuses a URL that is not a pull request', async () => {
    const h = createTestContext()
    const { sessionId } = await h.ctx.sessions.create({ prompt: 'x' })

    const result = await h.ctx.sessions.linkPullRequest(sessionId, {
      url: 'https://github.com/acme/widget/issues/42'
    })

    expect(result).toEqual({ linked: false, reason: 'bad-url' })
  })

  it('treats two forms of the same pull request as one link', async () => {
    const h = createTestContext()
    const { sessionId } = await h.ctx.sessions.create({ prompt: 'x' })

    const first = await h.ctx.sessions.linkPullRequest(sessionId, {
      url: 'https://github.com/Acme/Widget/pull/42',
      snapshot: { title: 'Add the widget', state: 'open' }
    })
    const second = await h.ctx.sessions.linkPullRequest(sessionId, {
      url: 'http://github.com/acme/widget/pull/42/files',
      snapshot: { state: 'merged' }
    })

    expect(first).toMatchObject({
      linked: true,
      link: { url: 'https://github.com/acme/widget/pull/42' }
    })
    expect(second).toMatchObject({
      linked: true,
      link: {
        url: 'https://github.com/acme/widget/pull/42',
        snapshot: { title: 'Add the widget', state: 'merged' }
      }
    })
    // A re-link keeps the field the caller omitted and never moves linkedAt.
    if (first.linked && second.linked) expect(second.link.linkedAt).toBe(first.link.linkedAt)
  })
})

describe('cron + cli triggers', () => {
  it('runCron invokes the registered handler', async () => {
    const h = createTestContext()
    let ran = 0
    // Both are async — every cron method crosses an RPC on the host. `register`
    // REJECTS on an invalid cron expression, so awaiting it is how you find out.
    await h.ctx.cron.register('job', '* * * * *', async () => { ran++ })
    // AWAIT this. Unawaited it is a Promise, which is never falsy — the old
    // `boolean` return type made `if (ctx.cron.isRegistered(id))` always true.
    expect(await h.ctx.cron.isRegistered('job')).toBe(true)
    await h.runCron('job')
    expect(ran).toBe(1)
  })

  it('an unawaited isRegistered is truthy for a job that does not exist', () => {
    // The shape of the bug the old `boolean` type hid, pinned so it cannot come
    // back: the Promise itself is truthy, so a guard written against the old
    // type took the wrong branch every single time.
    const h = createTestContext()
    const pending = h.ctx.cron.isRegistered('never-registered')
    expect(pending).toBeInstanceOf(Promise)
    expect(Boolean(pending)).toBe(true)
    return expect(pending).resolves.toBe(false)
  })

  it('callCli routes to the registered handler', async () => {
    const h = createTestContext()
    h.ctx.cli.handle('ping', async () => ({ status: 200, body: { pong: true } }))
    const res = await h.callCli('ping', { method: 'GET', path: 'ping' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ pong: true })
  })

  it('callCli returns 404 for an unregistered path', async () => {
    const h = createTestContext()
    const res = await h.callCli('nope', { method: 'GET', path: 'nope' })
    expect(res.status).toBe(404)
  })

  it('rejects an invalid cron expression, as the host does', async () => {
    const h = createTestContext()
    await expect(h.ctx.cron.register('job', 'not a cron', async () => {})).rejects.toThrow(
      'cron.register received an invalid cron expression: not a cron'
    )
    expect(await h.ctx.cron.isRegistered('job')).toBe(false)
  })

  it('rejects an empty cron id, as the host does', async () => {
    const h = createTestContext()
    await expect(h.ctx.cron.register('', '* * * * *', async () => {})).rejects.toThrow(
      'cron.register requires a non-empty id'
    )
  })

  it('rejects a schedule that fires more than once a minute, as the host does', async () => {
    const h = createTestContext()
    await expect(h.ctx.cron.register('fast', '* * * * * *', async () => {})).rejects.toThrow(
      'A plugin cron cannot fire more than once a minute: * * * * * *'
    )
    await expect(h.ctx.cron.register('fast', '*/30 * * * * *', async () => {})).rejects.toThrow(
      'A plugin cron cannot fire more than once a minute: */30 * * * * *'
    )
    expect(await h.ctx.cron.isRegistered('fast')).toBe(false)
  })

  it('accepts a fixed-second schedule and a named alias', async () => {
    const h = createTestContext()
    await expect(h.ctx.cron.register('minute', '0 * * * * *', async () => {})).resolves.toBeUndefined()
    await expect(h.ctx.cron.register('daily', '@daily', async () => {})).resolves.toBeUndefined()
    expect(await h.ctx.cron.isRegistered('minute')).toBe(true)
    expect(await h.ctx.cron.isRegistered('daily')).toBe(true)
  })
})

describe('sidebar.setItems drops what the host drops', () => {
  it('keeps only well-formed rows, as the host publishes only those', () => {
    const h = createTestContext()
    h.ctx.sidebar.setItems([
      { id: 'ok', title: 'Good', status: 'idle' },
      { id: 'missing-status', title: 'Bad' } as never,
      { id: 'bad-color', title: 'Bad', status: 'idle', tagColor: 'neon' } as never
    ])
    expect(h.sidebarItems).toEqual([{ id: 'ok', title: 'Good', status: 'idle' }])
  })

  it('leaves the published rows alone when the host would refuse the whole batch', () => {
    const h = createTestContext()
    h.ctx.sidebar.setItems([{ id: 'ok', title: 'Good', status: 'idle' }])
    const tooMany = Array.from({ length: 201 }, (_, index) => ({
      id: `s${index}`,
      title: 'T',
      status: 'idle'
    }))
    h.ctx.sidebar.setItems(tooMany)
    expect(h.sidebarItems).toEqual([{ id: 'ok', title: 'Good', status: 'idle' }])
  })
})

describe('overridable http / ai / auth', () => {
  it('uses an injected fetch', async () => {
    const h = createTestContext({
      fetch: async () => new Response('ok', { status: 201 })
    })
    const res = await h.ctx.http.fetch('https://example.test')
    expect(res.status).toBe(201)
  })

  it('http.fetch without an injected fetch rejects clearly', async () => {
    const h = createTestContext()
    await expect(h.ctx.http.fetch('https://example.test')).rejects.toThrow(/not mocked/i)
  })

  it('seeds an authenticated user when provided', async () => {
    const h = createTestContext({
      auth: { user: { uid: 'u1', email: 'a@b.co', displayName: null, photoURL: null } }
    })
    expect(await h.ctx.auth.isAuthenticated()).toBe(true)
    expect((await h.ctx.auth.getUser())?.uid).toBe('u1')
  })
})

// `spend` mirrors the HOST's real posture rather than being a friendly stub, so
// a plugin developed against it hits the same branches it will hit in AMC.
//
// The tts / sessionHistory / firebase blocks that used to sit here were deleted
// on 2026-08-11: all three are WEBVIEW-only capabilities with no backend ctx
// entry, so every one of those 12 tests was asserting the behaviour of a mock
// for a namespace that is `undefined` in production. They were the clearest
// example in the repo of a green test proving nothing.
describe('createTestContext — spend', () => {
  describe('spend', () => {
    it('reports an all-zero breakdown by default', async () => {
      const b = await createTestContext().ctx.spend.getBreakdown()
      expect(b.windows.yesterday.codingValue).toBe(0)
      expect(b.windows.week.outOfPocket).toBe(0)
      expect(b.windows.month.backgroundTotal).toBe(0)
      expect(b.codingEngines).toEqual([])
      expect(b.notableCharges).toEqual([])
    })

    it('merges a seeded breakdown over the zeroed default', async () => {
      const h = createTestContext({
        spend: {
          codingEngines: [{ engine: 'claude', value: 1.5, sessions: 2, outOfPocket: false }]
        }
      })
      const b = await h.ctx.spend.getBreakdown()
      expect(b.codingEngines).toHaveLength(1)
      // Untouched fields keep their zeroed defaults.
      expect(b.windows.yesterday.codingValue).toBe(0)
    })
  })
})

// `core` mirrors the host's read rules (plugin-core-read-service.ts): an unknown
// id is `null` / `[]` rather than an error, and `messages.list` caps at 200 where
// `window` can only lower the cap.
describe('createTestContext — core (coreRead)', () => {
  // `PluginContext.core` is optional; the harness always installs it, so a missing one is a
  // harness bug and must fail here rather than read as an empty install.
  const coreOf = (ctx: ReturnType<typeof createTestContext>['ctx']) => {
    if (!ctx.core) throw new Error('createTestContext did not install ctx.core')
    return ctx.core
  }

  it('always installs ctx.core, even with no core option', () => {
    expect(createTestContext().ctx.core).toBeDefined()
  })

  const sessions = [
    { id: 's1', projectId: 'p1', name: 'One', status: 'idle', lastActiveAt: '2026-01-01T00:00:00.000Z' },
    { id: 's2', projectId: 'p2', name: 'Two', status: 'running', lastActiveAt: '2026-01-02T00:00:00.000Z' },
  ]
  const projects = [
    { id: 'p1', name: 'First', folderPath: '/a' },
    { id: 'p2', name: 'Second', folderPath: '/b' },
  ]
  const makeMessages = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `m${i}`,
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `message ${i}`,
      timestamp: '2026-01-01T00:00:00.000Z',
    }))

  it('is empty by default, like a brand-new install', async () => {
    const { ctx } = createTestContext()
    expect(await coreOf(ctx).sessions.list()).toEqual([])
    expect(await coreOf(ctx).projects.list()).toEqual([])
    expect(await coreOf(ctx).sessions.get('nope')).toBeNull()
    expect(await coreOf(ctx).projects.get('nope')).toBeNull()
    expect(await coreOf(ctx).messages.list('nope')).toEqual([])
  })

  it('lists and gets seeded sessions and projects, filtering sessions by projectId', async () => {
    const { ctx } = createTestContext({ core: { sessions, projects } })
    expect(await coreOf(ctx).sessions.list()).toHaveLength(2)
    expect((await coreOf(ctx).sessions.list({ projectId: 'p2' })).map((s) => s.id)).toEqual(['s2'])
    expect((await coreOf(ctx).sessions.get('s1'))?.name).toBe('One')
    expect((await coreOf(ctx).projects.get('p2'))?.folderPath).toBe('/b')
    expect(await coreOf(ctx).sessions.get('missing')).toBeNull()
  })

  it('caps messages at 200 and lets window only lower it', async () => {
    const { ctx } = createTestContext({
      core: { sessions, messages: { s1: makeMessages(250) } },
    })
    expect(await coreOf(ctx).messages.list('s1')).toHaveLength(200)
    expect(await coreOf(ctx).messages.list('s1', 5)).toHaveLength(5)
    expect(await coreOf(ctx).messages.list('s1', 1000)).toHaveLength(200)
    expect(await coreOf(ctx).messages.list('s1', 0)).toHaveLength(200)
    expect((await coreOf(ctx).messages.list('s1', 2)).map((m) => m.id)).toEqual(['m0', 'm1'])
  })

  it('returns [] for messages of a session it was not given', async () => {
    const { ctx } = createTestContext({ core: { sessions, messages: { ghost: makeMessages(3) } } })
    expect(await coreOf(ctx).messages.list('ghost')).toEqual([])
  })
})

describe('createTestContext — email.sender', () => {
  it('answers ready with a placeholder address by default, like the fake send that succeeds', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.email!.sender()).toEqual({
      ok: true,
      state: 'ready',
      address: 'agent@test.example'
    })
  })

  it('answers whatever state the test seeds, with no address unless ready', async () => {
    const { ctx } = createTestContext({ emailSender: { ok: true, state: 'not-claimed' } })
    expect(await ctx.email!.sender()).toEqual({ ok: true, state: 'not-claimed' })
  })

  it('never records a sent or scheduled email, because reading the sender sends nothing', async () => {
    const h = createTestContext()
    await h.ctx.email!.sender()
    expect(h.sentEmails).toEqual([])
    expect(h.scheduledEmails).toEqual([])
  })
})

describe('createTestContext — encryption.status', () => {
  it('answers not enabled by default, like a user who has not turned encryption on', async () => {
    const { ctx } = createTestContext()
    expect(await ctx.encryption!.status()).toEqual({ enabled: false })
  })

  it('answers the value the test seeds', async () => {
    const { ctx } = createTestContext({ encryptionStatus: { enabled: true } })
    expect(await ctx.encryption!.status()).toEqual({ enabled: true })
  })

  it('answers what a seeded function returns, awaiting an async one, read fresh on every call', async () => {
    let enabled = false
    const { ctx } = createTestContext({ encryptionStatus: async () => ({ enabled }) })
    expect(await ctx.encryption!.status()).toEqual({ enabled: false })
    enabled = true
    expect(await ctx.encryption!.status()).toEqual({ enabled: true })
  })

  it('rejects when the seeded function throws, so a test can simulate the user turning the switch off', async () => {
    const { ctx } = createTestContext({
      encryptionStatus: () => {
        throw new Error('Encryption status is turned off')
      }
    })
    await expect(ctx.encryption!.status()).rejects.toThrow('Encryption status is turned off')
  })
})

describe('createTestContext — oauth sign-in', () => {
  const request = { authUrl: 'https://example.test/auth', tokenUrl: 'https://example.test/token', clientId: 'client' }

  it('refuses every sign-in when no override is seeded, and records the request', async () => {
    const h = createTestContext()
    expect(await h.ctx.oauth!.authorize(request)).toEqual({
      ok: false,
      error: 'the test harness runs no sign-in flow'
    })
    expect(h.oauthRequests).toEqual([request])
  })

  it('authorizeAssisted hands the assisted request to the seeded sign-in and records it', async () => {
    const answer = { ok: true as const, tokens: { accessToken: 'tok' } }
    const seen: unknown[] = []
    const h = createTestContext({
      oauth: (asked) => {
        seen.push(asked)
        return answer
      }
    })
    const assisted = { ...request, emailHint: 'someone@example.test' }
    expect(await h.ctx.oauth!.authorizeAssisted(assisted)).toEqual(answer)
    expect(seen).toEqual([assisted])
    expect(h.oauthRequests).toEqual([assisted])
  })

  it('cancelAuthorize answers false, because the harness never keeps a sign-in in progress', async () => {
    const h = createTestContext()
    expect(await h.ctx.oauth!.cancelAuthorize()).toBe(false)
  })
})

describe('createTestContext - email.schedule ids stay unique after a cancel', () => {
  it('never reuses a cancelled schedule id for a later schedule', async () => {
    const h = createTestContext()
    const email = h.ctx.email
    if (email === undefined) throw new Error('this harness has no email namespace')
    const issue = {
      to: ['ada@example.test'],
      subject: 'Hello',
      html: '<p>Hi</p>',
      sendAt: '2026-12-25T09:00:00.000Z'
    }
    const first = await email.schedule(issue)
    const second = await email.schedule(issue)
    if (!first.ok || !second.ok) throw new Error('the fake schedule refused')
    expect(await email.cancel(first.scheduleId)).toEqual({ ok: true })
    const third = await email.schedule(issue)
    if (!third.ok) throw new Error('the fake schedule refused')
    expect(third.scheduleId).not.toBe(first.scheduleId)
    expect(third.scheduleId).not.toBe(second.scheduleId)
    expect(h.scheduledEmails.map((entry) => entry.scheduleId)).toEqual([second.scheduleId, third.scheduleId])
    expect(await email.status(second.scheduleId)).toMatchObject({
      ok: true,
      schedule: { scheduleId: second.scheduleId, subject: 'Hello' }
    })
  })
})

describe('createTestContext - youtube key setup', () => {
  it('answers alreadyRunning only while a run is active, not after it ended', async () => {
    const h = createTestContext({
      youtubeKeySetup: [{ phase: 'opening' }, { phase: 'done', key: 'key-1', projectId: 'proj-1' }]
    })
    expect(await h.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: false })
    expect(await h.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: true })
    expect(await h.ctx.youtube!.keySetupStatus()).toEqual({ phase: 'opening' })
    expect(await h.ctx.youtube!.keySetupStatus()).toEqual({
      phase: 'done',
      key: 'key-1',
      projectId: 'proj-1'
    })
    expect(await h.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: false })
    expect(await h.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: true })
  })

  it('ends the active run when the status reports failed or idle', async () => {
    const failed = createTestContext({
      youtubeKeySetup: [{ phase: 'failed', reason: 'cancelled' }]
    })
    expect(await failed.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: false })
    expect(await failed.ctx.youtube!.keySetupStatus()).toEqual({
      phase: 'failed',
      reason: 'cancelled'
    })
    expect(await failed.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: false })

    const idle = createTestContext()
    expect(await idle.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: false })
    expect(await idle.ctx.youtube!.keySetupStatus()).toEqual({ phase: 'idle' })
    expect(await idle.ctx.youtube!.startKeySetup()).toEqual({ alreadyRunning: false })
  })
})

describe('createTestContext - ai availability for a pinned model', () => {
  it('respects a test-set availability that has no route', async () => {
    const none = {
      route: 'none' as const,
      model: null,
      pricing: null,
      billed: false,
      limits: { maxConcurrent: 0, maxRowsPerRun: 0 }
    }
    const h = createTestContext({ ai: { availability: () => none } })
    expect(await h.ctx.ai.availability()).toEqual(none)
    expect(await h.ctx.ai.availability({ model: 'claude-pinned' })).toEqual({
      route: 'none',
      model: 'claude-pinned',
      seatId: null,
      pricing: null,
      policy: null
    })
  })

  it('maps a subscription-only test availability to none for a pinned model', async () => {
    const h = createTestContext({
      ai: {
        availability: async () => ({
          route: 'subscription' as const,
          model: 'claude-plan',
          pricing: { inUsdPerMTok: 0, outUsdPerMTok: 0 },
          billed: false,
          limits: { maxConcurrent: 1, maxRowsPerRun: 25 }
        })
      }
    })
    expect((await h.ctx.ai.availability({ model: 'claude-pinned' })).route).toBe('none')
  })

  it('keeps the api-key strict answer for a pinned model on an api-key route', async () => {
    const h = createTestContext({
      ai: {
        availability: () => ({
          route: 'api-key',
          model: 'test-model',
          pricing: { inUsdPerMTok: 0, outUsdPerMTok: 0 },
          billed: true,
          limits: { maxConcurrent: 1, maxRowsPerRun: null }
        })
      }
    })
    expect(await h.ctx.ai.availability({ model: 'claude-pinned' })).toMatchObject({
      route: 'api-key',
      model: 'claude-pinned'
    })
  })
})
