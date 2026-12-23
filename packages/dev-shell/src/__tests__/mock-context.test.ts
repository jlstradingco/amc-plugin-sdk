import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createMockContext } from '../mock-context'
import { createTestContext } from '@omniscio/plugin-sdk/testing'

describe('createMockContext', () => {
  let ctx: ReturnType<typeof createMockContext>

  beforeEach(() => {
    ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
  })

  it('sets pluginId and version', () => {
    expect(ctx.pluginId).toBe('test')
    expect(ctx.pluginVersion).toBe('1.0.0')
  })

  it('storage get/set round-trips', async () => {
    await ctx.storage.set('key', { hello: 'world' })
    const val = await ctx.storage.get('key')
    expect(val).toEqual({ hello: 'world' })
  })

  it('storage delete removes key', async () => {
    await ctx.storage.set('key', 'val')
    await ctx.storage.delete('key')
    expect(await ctx.storage.get('key')).toBeUndefined()
  })

  it('storage list returns all keys', async () => {
    await ctx.storage.set('a', 1)
    await ctx.storage.set('b', 2)
    const items = await ctx.storage.list()
    expect(items).toHaveLength(2)
    expect(items.map(i => i.key).sort()).toEqual(['a', 'b'])
  })

  it('storage list filters by prefix', async () => {
    await ctx.storage.set('user:name', 'Steve')
    await ctx.storage.set('user:age', 30)
    await ctx.storage.set('config:theme', 'dark')
    const items = await ctx.storage.list('user:')
    expect(items).toHaveLength(2)
  })

  it('events emit and on work', () => {
    const received: unknown[] = []
    ctx.events.on('test-event', (data) => received.push(data))
    ctx.events.emit('test-event', { msg: 'hello' })
    expect(received).toEqual([{ msg: 'hello' }])
  })

  it('events on returns NOTHING — the host has no unsubscribe', () => {
    // The host's backend `on` has no return statement, and there is no
    // unsubscribe message in the worker protocol. The shell used to hand back a
    // working `off()`, which would let a plugin clean up here and crash in Omniscio.
    const received: unknown[] = []
    const unsub = ctx.events.on('test', (data) => received.push(data))
    expect(unsub).toBeUndefined()
    ctx.events.emit('test', 1)
    ctx.events.emit('test', 2)
    expect(received).toEqual([1, 2])
  })

  it('log methods are callable', () => {
    expect(() => ctx.log.info('hello')).not.toThrow()
    expect(() => ctx.log.warn('warning')).not.toThrow()
    expect(() => ctx.log.error('error')).not.toThrow()
    expect(() => ctx.log.debug('debug')).not.toThrow()
  })

  it('sidebar setBadge and setItems are callable', () => {
    expect(() => ctx.sidebar.setBadge(5)).not.toThrow()
    // `status` is required — the host silently drops a whole batch without it.
    expect(() => ctx.sidebar.setItems([{ id: '1', title: 'Test', status: 'idle' }])).not.toThrow()
  })

  it('ai.getImageSpend answers the spend and daily limit the panel reads', async () => {
    await expect(ctx.ai.getImageSpend()).resolves.toEqual({
      ok: true,
      todayUsd: 0,
      monthUsd: 0,
      dailyLimitUsd: 2
    })
  })
})

describe('createMockContext — faithful db', () => {
  let ctx: ReturnType<typeof createMockContext>

  beforeEach(() => {
    ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
  })

  it('insert assigns id + created_at/updated_at and returns the row', async () => {
    const row = await ctx.db.insert('todos', { title: 'Buy milk', done: false })
    expect(row.id).toEqual(expect.any(String))
    expect(row.title).toBe('Buy milk')
    expect(row.done).toBe(false)
    expect(row.created_at).toEqual(expect.any(String))
    expect(row.updated_at).toEqual(expect.any(String))
  })

  it('query returns previously inserted rows (not empty)', async () => {
    await ctx.db.insert('todos', { title: 'a' })
    await ctx.db.insert('todos', { title: 'b' })
    const rows = await ctx.db.query('todos')
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.title)).toEqual(['a', 'b'])
  })

  it('query is scoped per collection', async () => {
    await ctx.db.insert('todos', { title: 'a' })
    await ctx.db.insert('notes', { title: 'n' })
    expect(await ctx.db.query('todos')).toHaveLength(1)
    expect(await ctx.db.query('notes')).toHaveLength(1)
  })

  it('query filters by where (equality, all keys AND-ed)', async () => {
    await ctx.db.insert('todos', { title: 'a', done: true })
    await ctx.db.insert('todos', { title: 'b', done: false })
    await ctx.db.insert('todos', { title: 'c', done: true })
    const done = await ctx.db.query('todos', { where: { done: true } })
    expect(done.map((r) => r.title).sort()).toEqual(['a', 'c'])
    const oneMatch = await ctx.db.query('todos', { where: { done: true, title: 'a' } })
    expect(oneMatch).toHaveLength(1)
  })

  it('query orders by orderBy (asc default, desc honored)', async () => {
    await ctx.db.insert('nums', { n: 3 })
    await ctx.db.insert('nums', { n: 1 })
    await ctx.db.insert('nums', { n: 2 })
    const asc = await ctx.db.query('nums', { orderBy: { n: 'asc' } })
    expect(asc.map((r) => r.n)).toEqual([1, 2, 3])
    const desc = await ctx.db.query('nums', { orderBy: { n: 'desc' } })
    expect(desc.map((r) => r.n)).toEqual([3, 2, 1])
  })

  it('query applies offset then limit', async () => {
    for (let i = 0; i < 5; i++) await ctx.db.insert('nums', { n: i })
    const page = await ctx.db.query('nums', { orderBy: { n: 'asc' }, limit: 2, offset: 1 })
    expect(page.map((r) => r.n)).toEqual([1, 2])
  })

  it('query returns one page of 100 rows when no limit is given, like Omniscio', async () => {
    for (let i = 0; i < 150; i++) await ctx.db.insert('nums', { n: i })
    expect(await ctx.db.query('nums')).toHaveLength(100)
    const second = await ctx.db.query('nums', { offset: 100 })
    expect(second.map((r) => r.n)).toEqual(Array.from({ length: 50 }, (_, i) => 100 + i))
    expect(await ctx.db.query('nums', { limit: 50_000 })).toHaveLength(150)
  })

  it('getById returns the stored row or null', async () => {
    const row = await ctx.db.insert('todos', { title: 'a' })
    const found = await ctx.db.getById('todos', row.id as string)
    expect(found?.title).toBe('a')
    expect(await ctx.db.getById('todos', 'missing')).toBeNull()
  })

  it('update merges fields, bumps updated_at, and persists', async () => {
    const row = await ctx.db.insert('todos', { title: 'a', done: false })
    await ctx.db.update('todos', row.id as string, { done: true })
    const reread = await ctx.db.getById('todos', row.id as string)
    expect(reread?.done).toBe(true)
    expect(reread?.title).toBe('a')
  })

  it('update throws for an unknown id', async () => {
    await expect(ctx.db.update('todos', 'nope', { done: true })).rejects.toThrow()
  })

  it('delete removes a single row', async () => {
    const row = await ctx.db.insert('todos', { title: 'a' })
    await ctx.db.delete('todos', row.id as string)
    expect(await ctx.db.query('todos')).toHaveLength(0)
  })

  it('deleteWhere removes all matching rows', async () => {
    await ctx.db.insert('todos', { title: 'a', done: true })
    await ctx.db.insert('todos', { title: 'b', done: false })
    await ctx.db.insert('todos', { title: 'c', done: true })
    await ctx.db.deleteWhere('todos', { done: true })
    const left = await ctx.db.query('todos')
    expect(left.map((r) => r.title)).toEqual(['b'])
  })

  it('returned rows are copies — mutating them does not corrupt the store', async () => {
    const row = await ctx.db.insert('todos', { title: 'a' })
    ;(row as Record<string, unknown>).title = 'mutated'
    const reread = await ctx.db.getById('todos', row.id as string)
    expect(reread?.title).toBe('a')
  })

  it('updateIf writes when the expectation holds and reports the loss when it does not', async () => {
    const row = await ctx.db.insert('runs', { status: 'running' })

    const lost = await ctx.db.updateIf('runs', row.id, { status: 'done' }, { status: 'stopped' })
    const won = await ctx.db.updateIf('runs', row.id, { status: 'running' }, { status: 'stopped' })

    expect(lost.updated).toBe(false)
    expect(lost.row?.status).toBe('running')
    expect(won.updated).toBe(true)
    expect(won.row?.status).toBe('stopped')
  })

  it('updateIf reports a missing row as not updated and rejects an empty expect', async () => {
    expect(await ctx.db.updateIf('runs', 'nope', { status: 'running' }, {})).toEqual({
      updated: false,
      row: null
    })
    const row = await ctx.db.insert('runs', { status: 'running' })
    await expect(ctx.db.updateIf('runs', row.id, {}, { status: 'x' })).rejects.toThrow()
  })

  it('upsert inserts when the key tuple is absent', async () => {
    const row = await ctx.db.upsert('results', ['worktree', 'file'], {
      worktree: 'w1',
      file: 'a.ts',
      status: 'pass',
    })
    expect(row.id).toBeTruthy()
    expect(row.status).toBe('pass')
    expect(await ctx.db.query('results')).toHaveLength(1)
  })

  it('upsert updates in place on a collision, preserving id and created_at', async () => {
    const first = await ctx.db.upsert('results', ['worktree', 'file'], {
      worktree: 'w1',
      file: 'a.ts',
      status: 'pass',
    })
    const second = await ctx.db.upsert('results', ['worktree', 'file'], {
      worktree: 'w1',
      file: 'a.ts',
      status: 'fail',
    })

    const rows = await ctx.db.query('results')
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('fail')
    expect(second.id).toBe(first.id)
    expect(second.created_at).toBe(first.created_at)
  })

  it('upsert treats the tuple as composite — a partial match is a new row', async () => {
    await ctx.db.upsert('results', ['worktree', 'file'], { worktree: 'w1', file: 'a.ts' })
    await ctx.db.upsert('results', ['worktree', 'file'], { worktree: 'w1', file: 'b.ts' })
    expect(await ctx.db.query('results')).toHaveLength(2)
  })

  it('upsert rejects the inputs the host rejects', async () => {
    await expect(ctx.db.upsert('results', [], { worktree: 'w1' })).rejects.toThrow()
    await expect(ctx.db.upsert('results', ['worktree'], {})).rejects.toThrow()
    // Conflict column absent from the data — the host cannot resolve the row.
    await expect(ctx.db.upsert('results', ['worktree'], { file: 'a.ts' })).rejects.toThrow()
  })

  it('count returns the per-collection total', async () => {
    await ctx.db.insert('todos', { title: 'a' })
    await ctx.db.insert('todos', { title: 'b' })
    await ctx.db.insert('other', { title: 'c' })
    expect(await ctx.db.count('todos')).toBe(2)
    expect(await ctx.db.count('other')).toBe(1)
    // Deliberately NOT asserting count() on a never-written collection: the host throws
    // there ("no such table") and this store returns 0, so pinning either number would
    // lock a contract one of the two does not honour.
  })

  it('stats reports the degraded payload-estimate method, never a faked dbstat', async () => {
    await ctx.db.insert('todos', { title: 'a' })
    const stats = await ctx.db.stats()
    expect(stats.method).toBe('payload-estimate')
    expect(stats.totalRows).toBe(1)
    expect(stats.collections.find((c) => c.name === 'todos')?.rows).toBe(1)
    expect(stats.totalBytes).toBeGreaterThan(0)
  })

  it('writeBatch applies atomically, counts each step and refuses an empty or oversized batch', async () => {
    await ctx.db.insert('notes', { tag: 'old', title: 'Old' })
    const counts = await ctx.db.writeBatch([
      { op: 'insert', collection: 'notes', data: { tag: 'new', title: 'New' } },
      {
        op: 'upsert',
        collection: 'notes',
        conflictColumns: ['tag'],
        data: { tag: 'old', title: 'Updated' },
      },
      { op: 'deleteWhere', collection: 'notes', where: { tag: 'new' } },
      { op: 'deleteWhere', collection: 'notes', where: { tag: 'missing' } },
    ])
    expect(counts).toEqual([1, 1, 1, 0])
    const rows = await ctx.db.query('notes')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.title).toBe('Updated')

    const atomic = createMockContext({ pluginId: 'atomic', pluginVersion: '1.0.0', logToConsole: false })
    await atomic.db.insert('notes', { tag: 'old', title: 'Old' })
    await expect(
      atomic.db.writeBatch([
        { op: 'insert', collection: 'notes', data: { tag: 'new', title: 'New' } },
        { op: 'upsert', collection: 'results', conflictColumns: ['tag'], data: { tag: 'a', value: 1 } },
        { op: 'upsert', collection: 'notes', conflictColumns: [], data: { tag: 'bad', title: 'Bad' } },
      ]),
    ).rejects.toThrow()
    const notesAfter = await atomic.db.query('notes')
    expect(notesAfter).toHaveLength(1)
    expect(notesAfter[0]?.tag).toBe('old')
    expect(await atomic.db.query('results')).toHaveLength(0)

    await expect(ctx.db.writeBatch([])).rejects.toThrow(/1 to 500 steps/)
    const oversized = Array.from({ length: 501 }, (_, i) => ({
      op: 'insert' as const,
      collection: 'notes',
      data: { tag: `bulk-${i}` },
    }))
    await expect(ctx.db.writeBatch(oversized)).rejects.toThrow(/1 to 500 steps/)
    expect(await ctx.db.count('notes')).toBe(1)
  })
})

describe('createMockContext — persisted storage', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-mock-storage-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('persists storage to dataDir and reloads it in a fresh context', async () => {
    const a = createMockContext({
      pluginId: 'test',
      pluginVersion: '1.0.0',
      logToConsole: false,
      dataDir: dir,
    })
    await a.storage.set('greeting', { hello: 'world' })
    await a.storage.set('count', 42)

    const b = createMockContext({
      pluginId: 'test',
      pluginVersion: '1.0.0',
      logToConsole: false,
      dataDir: dir,
    })
    expect(await b.storage.get('greeting')).toEqual({ hello: 'world' })
    expect(await b.storage.get('count')).toBe(42)
  })

  it('delete is persisted across contexts', async () => {
    const a = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false, dataDir: dir })
    await a.storage.set('k', 'v')
    await a.storage.delete('k')
    const b = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false, dataDir: dir })
    expect(await b.storage.get('k')).toBeUndefined()
  })

  it('does NOT write to disk when no dataDir is provided', async () => {
    const c = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
    await c.storage.set('k', 'v')
    expect(await c.storage.get('k')).toBe('v')
    // no throw, purely in-memory — nothing to assert on disk
  })
})

describe('createMockContext — sandboxed fs (with dataDir)', () => {
  let dir: string
  let ctx: ReturnType<typeof createMockContext>

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-mock-fs-'))
    ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false, dataDir: dir })
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('writeFile then readFile round-trips through the real filesystem', async () => {
    await ctx.fs.writeFile('notes/todo.txt', 'buy milk')
    expect(await ctx.fs.readFile('notes/todo.txt')).toBe('buy milk')
    // The bytes really landed under dataDir.
    expect(fs.readFileSync(path.join(dir, 'notes', 'todo.txt'), 'utf-8')).toBe('buy milk')
  })

  it('writeFile creates intermediate directories', async () => {
    await ctx.fs.writeFile('a/b/c/deep.txt', 'x')
    expect(fs.existsSync(path.join(dir, 'a', 'b', 'c', 'deep.txt'))).toBe(true)
  })

  it('exists reflects the real file, and is false for a missing one', async () => {
    expect(await ctx.fs.exists('gone.txt')).toBe(false)
    await ctx.fs.writeFile('gone.txt', 'here')
    expect(await ctx.fs.exists('gone.txt')).toBe(true)
  })

  it('listDir lists a directory and returns [] for a missing one', async () => {
    await ctx.fs.writeFile('out/a.txt', '1')
    await ctx.fs.writeFile('out/b.txt', '2')
    expect((await ctx.fs.listDir('out')).sort()).toEqual(['a.txt', 'b.txt'])
    expect(await ctx.fs.listDir('nope')).toEqual([])
  })

  it('deleteFile removes the file (and is a no-op when absent)', async () => {
    await ctx.fs.writeFile('temp.txt', 'x')
    await ctx.fs.deleteFile('temp.txt')
    expect(await ctx.fs.exists('temp.txt')).toBe(false)
    await expect(ctx.fs.deleteFile('temp.txt')).resolves.toBeUndefined()
  })

  it('survives a dev-shell restart — a fresh context reads prior files', async () => {
    await ctx.fs.writeFile('state.json', '{"n":1}')
    const restarted = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false, dataDir: dir })
    expect(await restarted.fs.readFile('state.json')).toBe('{"n":1}')
  })

  it('readFile rejects for a missing file', async () => {
    await expect(ctx.fs.readFile('missing.txt')).rejects.toThrow()
  })

  it('rejects paths that escape the sandbox', async () => {
    await expect(ctx.fs.writeFile('../escape.txt', 'nope')).rejects.toThrow(/sandbox/)
    await expect(ctx.fs.readFile('../../etc/passwd')).rejects.toThrow(/sandbox/)
    // No file was written outside the sandbox.
    expect(fs.existsSync(path.join(dir, '..', 'escape.txt'))).toBe(false)
  })
})

describe('createMockContext — in-memory fs (no dataDir)', () => {
  let ctx: ReturnType<typeof createMockContext>

  beforeEach(() => {
    ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
  })

  it('writeFile/readFile/exists/listDir/deleteFile work purely in memory', async () => {
    await ctx.fs.writeFile('a.txt', 'hello')
    expect(await ctx.fs.readFile('a.txt')).toBe('hello')
    expect(await ctx.fs.exists('a.txt')).toBe(true)
    await ctx.fs.writeFile('b.txt', 'world')
    expect((await ctx.fs.listDir('')).sort()).toEqual(['a.txt', 'b.txt'])
    await ctx.fs.deleteFile('a.txt')
    expect(await ctx.fs.exists('a.txt')).toBe(false)
  })

  it('readFile rejects for a missing file', async () => {
    await expect(ctx.fs.readFile('nope.txt')).rejects.toThrow()
  })
})

describe('createMockContext — settings from dev config', () => {
  it('settings.getAll returns the seeded dev config', async () => {
    const ctx = createMockContext({
      pluginId: 'test',
      pluginVersion: '1.0.0',
      logToConsole: false,
      settings: { apiKey: 'dev-key', maxItems: 10 },
    })
    expect(await ctx.settings.getAll()).toEqual({ apiKey: 'dev-key', maxItems: 10 })
    expect(await ctx.settings.get('apiKey')).toBe('dev-key')
    expect(await ctx.settings.get('maxItems')).toBe(10)
  })

  it('settings.get returns undefined for an unknown key', async () => {
    const ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
    expect(await ctx.settings.get('nope')).toBeUndefined()
    expect(await ctx.settings.getAll()).toEqual({})
  })

  it('settings.getAll returns a copy — mutation does not leak back', async () => {
    const ctx = createMockContext({
      pluginId: 'test',
      pluginVersion: '1.0.0',
      logToConsole: false,
      settings: { a: 1 },
    })
    const all = await ctx.settings.getAll()
    ;(all as Record<string, unknown>).a = 999
    expect(await ctx.settings.get('a')).toBe(1)
  })
})

describe('sessions mock does not freeze the status', () => {
  it('reports ended after stop(), not running forever', async () => {
    const ctx = createMockContext({ pluginId: 'p', pluginVersion: '1.0.0', logToConsole: false })
    const { sessionId } = await ctx.sessions.create({ prompt: 'hi' })
    expect(await ctx.sessions.getStatus(sessionId)).toBe('running')

    await ctx.sessions.stop(sessionId)
    // Hardcoding 'running' here made a plugin that polls until the session ends
    // loop forever against the dev shell while working fine against the host.
    expect(await ctx.sessions.getStatus(sessionId)).toBe('ended')
  })

  it('tracks each session independently', async () => {
    const ctx = createMockContext({ pluginId: 'p', pluginVersion: '1.0.0', logToConsole: false })
    const a = await ctx.sessions.create({ prompt: 'a' })
    const b = await ctx.sessions.create({ prompt: 'b' })
    await ctx.sessions.stop(a.sessionId)

    expect(await ctx.sessions.getStatus(a.sessionId)).toBe('ended')
    expect(await ctx.sessions.getStatus(b.sessionId)).toBe('running')
  })

  it('reports archived after archive(), and leaves other sessions alone', async () => {
    const ctx = createMockContext({ pluginId: 'p', pluginVersion: '1.0.0', logToConsole: false })
    const a = await ctx.sessions.create({ prompt: 'a' })
    const b = await ctx.sessions.create({ prompt: 'b' })
    await ctx.sessions.archive(a.sessionId)

    expect(await ctx.sessions.getStatus(a.sessionId)).toBe('archived')
    expect(await ctx.sessions.getStatus(b.sessionId)).toBe('running')
  })
})

describe('sessions mock issues distinct ids', () => {
  it('does not collide for sessions created in the same millisecond', async () => {
    const ctx = createMockContext({ pluginId: 'p', pluginVersion: '1.0.0', logToConsole: false })
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => ctx.sessions.create({ prompt: 'x' }).then((r) => r.sessionId))
    )
    // Date.now() as an id made all five identical, silently merging their
    // status and message history into one session.
    expect(new Set(ids).size).toBe(5)
  })
})

describe('sessions mock refuses an unknown session before the URL check', () => {
  it('rejects with the host refusal instead of answering no-session', async () => {
    const ctx = createMockContext({ pluginId: 'p', pluginVersion: '1.0.0', logToConsole: false })
    await expect(
      ctx.sessions.linkPullRequest('missing-session', { url: 'https://github.com/acme/widget/pull/1' })
    ).rejects.toThrow('Session not found: missing-session')
  })

  it('still links a pull request to a session the plugin created', async () => {
    const ctx = createMockContext({ pluginId: 'p', pluginVersion: '1.0.0', logToConsole: false })
    const { sessionId } = await ctx.sessions.create({ prompt: 'fix the widget' })
    const result = await ctx.sessions.linkPullRequest(sessionId, {
      url: 'https://github.com/acme/widget/pull/1'
    })
    expect(result.linked).toBe(true)
  })
})

describe('ctx.workspace refuses to fake a capability it cannot model', () => {
  // Deliberately NOT a working in-memory fake — but note the reason is no longer
  // "the host has no workspace namespace". The host shipped one on 2026-08-05;
  // the shell still declines because the per-project grant, the native confirms
  // on delete/run, and the single-flight limits are not reproducible here, so a
  // plugin that worked in the shell could still fail on install. Mirrors the
  // identical stub in packages/sdk/src/testing/index.ts — the two mocks must
  // agree about what the host can do.
  const ws = () =>
    createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false }).workspace

  it('is present as an own enumerable key', () => {
    const ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
    expect(Object.keys(ctx)).toContain('workspace')
  })

  it.each([
    'listProjects',
    'listWorktrees',
    'requestAccess',
    'resolve',
    'glob',
    'stat',
    'exists',
    'findInstructionFiles',
    'readFile',
    'readFiles',
    'writeFile',
    'writeFiles',
    'mkdir',
    'deleteFile',
    'run',
    'exec',
    'execStatus',
    'execResults',
    'execCancel',
  ] as const)('rejects %s', async (method) => {
    const fn = ws()[method] as (...args: unknown[]) => Promise<unknown>
    await expect(fn()).rejects.toThrow(/does not\s+fake it/i)
  })

  it('does not tell the author the host is missing the namespace', async () => {
    // The shell said exactly that for six days after the host shipped it.
    await expect(ws().listProjects()).rejects.toThrow(/implemented by the Omniscio host/i)
  })

  it('exposes the SAME workspace method set as the SDK test harness', () => {
    // The two stubs are kept in lockstep by CONVENTION — a comment in each
    // pointing at the other. That convention has already failed once: `ac947b6`
    // had to land db.upsert/count/stats in both mocks after they drifted.
    //
    // This asserts the property the comments only ask for. It compares against
    // the SDK's real harness rather than a hardcoded list, so adding a method
    // to one mock and forgetting the other fails HERE instead of surfacing as a
    // plugin that passes its unit tests and throws on install.
    const shell = createMockContext({
      pluginId: 'test',
      pluginVersion: '1.0.0',
      logToConsole: false,
    }).workspace
    const harness = createTestContext().ctx.workspace
    expect(Object.keys(shell).sort()).toEqual(Object.keys(harness).sort())
  })
})

describe('createMockContext — core (coreRead)', () => {
  const core = () =>
    createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false }).core!

  it('lists sample sessions and projects, filtering sessions by project', async () => {
    const all = await core().sessions.list()
    expect(all.length).toBeGreaterThan(1)
    const projectId = all[0]!.projectId
    const one = await core().sessions.list({ projectId })
    expect(one.length).toBeGreaterThan(0)
    expect(one.every((s) => s.projectId === projectId)).toBe(true)
    expect((await core().projects.list()).length).toBeGreaterThan(0)
  })

  it('gets one session and project by id, and answers null for an unknown id', async () => {
    const [first] = await core().sessions.list()
    expect((await core().sessions.get(first!.id))?.id).toBe(first!.id)
    expect(await core().sessions.get('nope')).toBeNull()
    expect(await core().projects.get('nope')).toBeNull()
  })

  it('returns messages for a sample session, honours window, and [] for an unknown id', async () => {
    const sessions = await core().sessions.list()
    const withMessages = await Promise.all(
      sessions.map(async (s) => ({ id: s.id, messages: await core().messages.list(s.id) }))
    ).then((rows) => rows.find((r) => r.messages.length > 1))
    expect(withMessages, 'at least one sample session carries 2+ messages').toBeDefined()
    expect(await core().messages.list(withMessages!.id, 1)).toHaveLength(1)
    expect(await core().messages.list('nope')).toEqual([])
  })

  it('hands back copies, so a plugin cannot corrupt the sample data', async () => {
    const [first] = await core().sessions.list()
    first!.name = 'mutated'
    expect((await core().sessions.list())[0]!.name).not.toBe('mutated')
  })
})
