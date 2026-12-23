import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const writeFileSyncSpy = vi.hoisted(() => vi.fn())

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      writeFileSyncSpy(...args)
      return actual.writeFileSync(...args)
    }
  }
})

import { createMockContext } from '../mock-context'
import { createTestContext } from '@omniscio/plugin-sdk/testing'
import { describeFakeDbContract } from '../../../sdk/src/__tests__/db-fake-contract.js'

describe('createMockContext', () => {
  let ctx: ReturnType<typeof createMockContext>

  beforeEach(() => {
    ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
  })

  afterEach(() => {
    vi.restoreAllMocks()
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
    await ctx.storage.set('keep', 'val')
    await ctx.storage.delete('key')
    expect(await ctx.storage.get('key')).toBeUndefined()
    expect(await ctx.storage.get('keep')).toBe('val')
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
    // The host's `on` returns nothing, so there is no unsubscribe to hand back.
    const received: unknown[] = []
    const unsub = ctx.events.on('test', (data) => received.push(data))
    expect(unsub).toBeUndefined()
    ctx.events.emit('test', 1)
    ctx.events.emit('test', 2)
    expect(received).toEqual([1, 2])
  })

  it('log methods write to the matching console method when logging is on', () => {
    const spies = {
      info: vi.spyOn(console, 'info').mockImplementation(() => {}),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
      error: vi.spyOn(console, 'error').mockImplementation(() => {}),
      debug: vi.spyOn(console, 'debug').mockImplementation(() => {})
    }
    const loud = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: true })
    loud.log.info('hello')
    loud.log.warn('warning')
    loud.log.error('error')
    loud.log.debug('debug')
    expect(spies.info).toHaveBeenCalledWith('[plugin:test] [info]', 'hello')
    expect(spies.warn).toHaveBeenCalledWith('[plugin:test] [warn]', 'warning')
    expect(spies.error).toHaveBeenCalledWith('[plugin:test] [error]', 'error')
    expect(spies.debug).toHaveBeenCalledWith('[plugin:test] [debug]', 'debug')
    ctx.log.info('quiet')
    expect(spies.info).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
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

describeFakeDbContract('createMockContext db fake', () =>
  createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
)

describe('createMockContext db fake — writeBatch', () => {
  let ctx: ReturnType<typeof createMockContext>

  beforeEach(() => {
    ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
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
    writeFileSyncSpy.mockClear()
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
    expect(writeFileSyncSpy).toHaveBeenCalled()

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
    await a.storage.set('keep', 'stays')
    await a.storage.delete('k')
    const b = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false, dataDir: dir })
    expect(await b.storage.get('k')).toBeUndefined()
    expect(await b.storage.get('keep')).toBe('stays')
  })

  it('does NOT write to disk when no dataDir is provided', async () => {
    const c = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
    await c.storage.set('k', 'v')
    expect(await c.storage.get('k')).toBe('v')
    expect(writeFileSyncSpy).not.toHaveBeenCalled()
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
    await ctx.fs.writeFile('keep.txt', 'y')
    await ctx.fs.deleteFile('temp.txt')
    expect(await ctx.fs.exists('temp.txt')).toBe(false)
    expect(await ctx.fs.exists('keep.txt')).toBe(true)
    await expect(ctx.fs.deleteFile('temp.txt')).resolves.toBeUndefined()
    expect(await ctx.fs.exists('keep.txt')).toBe(true)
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
    await expect(ctx.fs.deleteFile('../escape.txt')).rejects.toThrow(/sandbox/)
    await expect(ctx.fs.listDir('..')).rejects.toThrow(/sandbox/)
    await expect(ctx.fs.exists('../escape.txt')).rejects.toThrow(/sandbox/)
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
    expect(await ctx.fs.exists('b.txt')).toBe(true)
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
  const kitWorkspace = createTestContext().ctx.workspace
  const workspaceMethods = Object.keys(kitWorkspace).filter(
    (name): name is keyof typeof kitWorkspace => name in kitWorkspace
  )

  it('is present as an own enumerable key', () => {
    const ctx = createMockContext({ pluginId: 'test', pluginVersion: '1.0.0', logToConsole: false })
    expect(Object.keys(ctx)).toContain('workspace')
  })

  it.each(workspaceMethods)('rejects %s', async (method) => {
    const fn = ws()[method] as (...args: unknown[]) => Promise<unknown>
    await expect(fn()).rejects.toThrow(/does not\s+fake it/i)
  })

  it('does not tell the author the host is missing the namespace', async () => {
    // The shell said exactly that for six days after the host shipped it.
    await expect(ws().listProjects()).rejects.toThrow(/implemented by the Omniscio host/i)
  })

  it('exposes the SAME workspace method set as the SDK test harness', () => {
    // Adding a method to one mock and forgetting the other fails here, not at install.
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
