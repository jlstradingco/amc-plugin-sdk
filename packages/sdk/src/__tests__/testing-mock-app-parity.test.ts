import { describe, expect, it } from 'vitest'
import { createRpcDouble, createTestContext } from '../testing/index.js'
import type { PluginCallOrigin } from '../types/context.js'

const USER = { uid: 'alice', email: 'alice@example.com', displayName: null, photoURL: null }

function teamCloudOf() {
  const h = createTestContext({ pluginId: 'demo', auth: { user: USER } })
  const tc = h.ctx.teamCloud
  if (tc === undefined) throw new Error('teamCloud missing in test context')
  return tc
}

describe('sessions.delete matches the host', () => {
  it('refuses a missing or visible session and deletes its own hidden one', async () => {
    const h = createTestContext({ pluginId: 'demo' })

    await expect(h.ctx.sessions.delete('gone')).rejects.toThrow('Session not found: gone')

    const hidden = await h.ctx.sessions.create({ prompt: 'background' })
    await h.ctx.sessions.delete(hidden.sessionId)
    await expect(h.ctx.sessions.stop(hidden.sessionId)).rejects.toThrow(
      `Session not found: ${hidden.sessionId}`
    )

    const visible = await h.ctx.sessions.create({ prompt: 'shown', userInitiated: true })
    await expect(h.ctx.sessions.delete(visible.sessionId)).rejects.toThrow(
      `Session ${visible.sessionId} does not belong to plugin "demo" as a hidden plugin session, so it cannot be deleted. Archive it instead.`
    )

    const revealed = await h.ctx.sessions.create({ prompt: 'later' })
    await h.ctx.sessions.reveal(revealed.sessionId)
    await expect(h.ctx.sessions.delete(revealed.sessionId)).rejects.toThrow(/cannot be deleted/)
    await expect(h.ctx.sessions.reveal('never-there')).rejects.toThrow(
      'Session not found: never-there'
    )
  })
})

describe('sessions unknown ids are refused', () => {
  it('rejects stop, archive and sendMessage for a session that does not exist', async () => {
    const h = createTestContext()

    await expect(h.ctx.sessions.stop('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(h.ctx.sessions.archive('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(h.ctx.sessions.sendMessage('ghost', 'hello')).rejects.toThrow(
      'Session not found: ghost'
    )
    await expect(h.ctx.sessions.getStatus('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(h.ctx.sessions.getUsage('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(h.ctx.sessions.getMessages('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(h.ctx.sessions.delete('ghost')).rejects.toThrow('Session not found: ghost')
  })
})

describe('sessions.create records its options', () => {
  it('echoes locked and agent startedBy and rejects values the host rejects', async () => {
    const h = createTestContext()

    const both = await h.ctx.sessions.create({
      prompt: 'x',
      locked: true,
      startedBy: 'agent',
      userInitiated: true
    })
    expect(both).toEqual({ sessionId: expect.any(String), locked: true, startedBy: 'agent' })

    const mine = await h.ctx.sessions.create({ prompt: 'x', startedBy: 'me' })
    expect(mine).toEqual({ sessionId: expect.any(String) })

    // @ts-expect-error locked must be a boolean
    await expect(h.ctx.sessions.create({ prompt: 'x', locked: 'yes' })).rejects.toThrow(
      'session.create `locked` must be true or false.'
    )
    // @ts-expect-error startedBy is me or agent
    await expect(h.ctx.sessions.create({ prompt: 'x', startedBy: 'robot' })).rejects.toThrow(
      "session.create `startedBy` must be 'me' or 'agent'."
    )
    await expect(h.ctx.sessions.create({ prompt: 'x', clientRequestId: '' })).rejects.toThrow(
      'session.create `clientRequestId` must be text of 1 to 128 characters.'
    )
    await expect(
      h.ctx.sessions.create({ prompt: 'x', clientRequestId: 'a'.repeat(129) })
    ).rejects.toThrow('session.create `clientRequestId` must be text of 1 to 128 characters.')
  })

  it('replays create and sendMessage for a repeated clientRequestId', async () => {
    const h = createTestContext()

    const first = await h.ctx.sessions.create({ prompt: 'x', clientRequestId: 'spawn-1' })
    const repeat = await h.ctx.sessions.create({ prompt: 'x', clientRequestId: 'spawn-1' })
    expect(repeat.sessionId).toBe(first.sessionId)

    const other = await h.ctx.sessions.create({ prompt: 'x', clientRequestId: 'spawn-2' })
    expect(other.sessionId).not.toBe(first.sessionId)

    await h.ctx.sessions.sendMessage(first.sessionId, 'one', undefined, 'message-1')
    await h.ctx.sessions.sendMessage(first.sessionId, 'one', undefined, 'message-1')
    await h.ctx.sessions.sendMessage(first.sessionId, 'two', undefined, 'message-2')
    expect((await h.ctx.sessions.getMessages(first.sessionId)).map((row) => row.text)).toEqual([
      'one',
      'two'
    ])
    await expect(
      h.ctx.sessions.sendMessage(first.sessionId, 'x', undefined, '')
    ).rejects.toThrow('session.sendMessage `clientRequestId` must be text of 1 to 128 characters.')
  })
})

describe('sessions.getMessages pages like the host', () => {
  it('clamps limit and refuses a cursor it never issued', async () => {
    const h = createTestContext()
    const { sessionId } = await h.ctx.sessions.create({ prompt: 'x' })
    for (const text of ['one', 'two', 'three']) await h.ctx.sessions.sendMessage(sessionId, text)

    expect(
      (await h.ctx.sessions.getMessages(sessionId, { limit: 0 })).map((row) => row.text)
    ).toEqual(['one'])
    expect(
      (await h.ctx.sessions.getMessages(sessionId, { limit: 50_000 })).map((row) => row.text)
    ).toEqual(['one', 'two', 'three'])
    await expect(
      h.ctx.sessions.getMessages(sessionId, { after: 'not-a-cursor' })
    ).rejects.toThrow('That message cursor is not valid. Omit it to read from the start.')
  })
})

describe('ctx.fs keeps bytes and encoding', () => {
  it('reads as base64, writes base64 bytes, and refuses invalid base64 untouched', async () => {
    const { ctx } = createTestContext()

    await ctx.fs.writeFile('hello.txt', 'héllo')
    const helloBase64 = btoa(String.fromCharCode(...new TextEncoder().encode('héllo')))
    expect(await ctx.fs.readFile('hello.txt', { encoding: 'base64' })).toBe(helloBase64)

    const raw = [0, 128, 255, 1, 254, 0]
    const scanBase64 = btoa(String.fromCharCode(...raw))
    await ctx.fs.writeFile('scan.bin', scanBase64, { encoding: 'base64' })
    expect(await ctx.fs.readFile('scan.bin', { encoding: 'base64' })).toBe(scanBase64)

    await ctx.fs.writeFile('keep.txt', 'keep')
    await expect(
      ctx.fs.writeFile('keep.txt', 'not base64!', { encoding: 'base64' })
    ).rejects.toThrow('content is not valid base64 or is too large to write.')
    expect(await ctx.fs.readFile('keep.txt')).toBe('keep')
  })

  it('keeps a leading byte-order mark on text reads', async () => {
    const { ctx } = createTestContext()
    await ctx.fs.writeFile('bom.txt', '\uFEFFa,b')
    expect(await ctx.fs.readFile('bom.txt')).toBe('\uFEFFa,b')
  })
})

describe('ctx.fs.listDir names direct children only', () => {
  it('returns file and folder names without look-alike prefixes', async () => {
    const { ctx } = createTestContext()
    await ctx.fs.writeFile('out/a.txt', '1')
    await ctx.fs.writeFile('out/deep/b.txt', '2')
    await ctx.fs.writeFile('out2/c.txt', '3')
    await ctx.fs.writeFile('top.txt', '4')

    expect(await ctx.fs.listDir('out')).toEqual(['a.txt', 'deep'])
    expect(await ctx.fs.listDir('')).toEqual(['out', 'out2', 'top.txt'])
  })
})

describe('teamCloud keeps records and checks rev', () => {
  it('stores records per area, refuses stale revs, lists and follows pages', async () => {
    const tc = teamCloudOf()

    await expect(tc.read({ area: 'shared', id: 'a' })).resolves.toBeNull()
    await expect(tc.set({ area: 'shared', id: 'a', data: { n: 1 }, rev: 2 })).rejects.toThrow(
      /rev/
    )
    await expect(tc.set({ area: 'shared', id: 'bad/id', data: {}, rev: 1 })).rejects.toThrow(
      'team-cloud: the record id is not path safe'
    )
    // @ts-expect-error area is shared or locked
    await expect(tc.set({ area: 'other', id: 'a', data: {}, rev: 1 })).rejects.toThrow(
      'team-cloud: unknown area'
    )
    await expect(tc.set({ area: 'shared', id: 'a', data: [1], rev: 1 })).rejects.toThrow(
      'team-cloud: the record data must be an object'
    )

    await tc.set({ area: 'shared', id: 'b', data: { n: 1 }, rev: 1 })
    await tc.set({ area: 'shared', id: 'a', data: { n: 2 }, rev: 1 })
    await tc.set({ area: 'locked', id: 'a', data: { n: 3 }, rev: 1 })

    const stored = await tc.read({ area: 'shared', id: 'a' })
    expect(stored).toMatchObject({
      id: 'a',
      data: { n: 2 },
      rev: 1,
      deleted: false,
      updatedBy: 'alice'
    })
    expect(typeof stored?.updatedAt).toBe('string')
    expect(await tc.read({ area: 'locked', id: 'a' })).toMatchObject({ data: { n: 3 } })

    await expect(tc.set({ area: 'shared', id: 'a', data: { n: 4 }, rev: 1 })).rejects.toThrow(
      /greater than the stored revision/
    )
    await tc.set({ area: 'shared', id: 'a', data: { n: 4 }, rev: 2 })
    expect(await tc.read({ area: 'shared', id: 'a' })).toMatchObject({ rev: 2, data: { n: 4 } })

    const firstPage = await tc.list({ area: 'shared', limit: 1 })
    expect(firstPage.records.map((record) => record.id)).toEqual(['a'])
    expect(typeof firstPage.cursor).toBe('string')
    const secondPage = await tc.list({ area: 'shared', limit: 1, cursor: firstPage.cursor })
    expect(secondPage.records.map((record) => record.id)).toEqual(['b'])
    expect(secondPage.cursor).toBeNull()

    const feed = await tc.follow({ area: 'shared', limit: 1 })
    expect(feed.records.map((record) => record.id)).toEqual(['b'])
    const rest = await tc.follow({ area: 'shared', since: feed.cursor, limit: 1 })
    expect(rest.records.map((record) => record.id)).toEqual(['a'])
    const empty = await tc.follow({ area: 'shared', since: rest.cursor })
    expect(empty.records).toEqual([])
    expect(empty.cursor).toBe(rest.cursor)
    await expect(tc.follow({ area: 'shared', since: 'garbage' })).rejects.toThrow(
      'team-cloud: the follow cursor is not valid'
    )

    await expect(tc.delete({ area: 'shared', id: 'missing', rev: 1 })).rejects.toThrow(
      'team-cloud: the record does not exist'
    )
    await expect(tc.delete({ area: 'shared', id: 'a', rev: 2 })).rejects.toThrow(
      /greater than the stored revision/
    )
    await tc.delete({ area: 'shared', id: 'a', rev: 3 })
    expect(await tc.read({ area: 'shared', id: 'a' })).toMatchObject({
      id: 'a',
      data: {},
      rev: 3,
      deleted: true
    })
    await tc.purge({ area: 'shared', id: 'a' })
    expect(await tc.read({ area: 'shared', id: 'a' })).toBeNull()
  })

  it('keeps access flags separate from records', async () => {
    const tc = teamCloudOf()
    await tc.set({ area: 'shared', id: 'r1', data: { a: 1 }, rev: 1 })
    expect(await tc.access()).toEqual({ lockedOpenToMembers: false, stopped: false, present: false })
  })
})

describe('createRpcDouble reports call origin', () => {
  it('reports desktop for backend.invoke, phone through invokeFrom, and resets between calls', async () => {
    const double = createRpcDouble()
    double.rpc.handle('where', () => double.rpc.callOrigin?.() ?? null)
    double.rpc.handle(
      'later',
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(double.rpc.callOrigin?.() ?? null), 5)
        })
    )

    expect(typeof double.rpc.callOrigin).toBe('function')
    expect(double.rpc.callOrigin?.()).toBeNull()
    expect(await double.backend.invoke('where')).toEqual({ where: 'desktop' })

    const phone: PluginCallOrigin = { where: 'phone', device: '0123456789abcdef' }
    expect(await double.invokeFrom(phone, 'where')).toEqual(phone)
    expect(await double.invokeFrom(null, 'where')).toBeNull()
    expect(await double.invokeFrom(phone, 'later')).toEqual(phone)
    expect(await double.backend.invoke('where')).toEqual({ where: 'desktop' })
  })
})

function channelsOf() {
  const channels = createTestContext({ pluginId: 'demo' }).ctx.channels
  if (channels === undefined) throw new Error('channels missing in test context')
  return channels
}

describe('ctx.channels answers and refuses like the app', () => {
  const BAD_ARGS = 'The publishing door could not read that request.'
  const UNKNOWN_CHANNEL = 'That channel is not connected on this account.'

  it('lists nothing and answers connectBegin with the app refusal and validation', async () => {
    const channels = channelsOf()
    expect(await channels.list()).toEqual({ channels: [] })
    expect(await channels.connectBegin({ network: 'x' })).toEqual({
      ok: false,
      reason: 'x-app-missing',
      message:
        'Add your X developer app client id to channels/x-app.json in the app data folder before connecting X.'
    })
    expect(await channels.connectBegin({ network: 'linkedin' } as never)).toEqual({
      ok: false,
      reason: 'linkedin-app-missing',
      message:
        'Add your LinkedIn developer app client id and client secret to channels/linkedin-app.json in the app data folder before connecting LinkedIn.'
    })
    expect(await channels.connectBegin({ network: 'myspace' } as never)).toEqual({
      ok: false,
      reason: 'bad-args',
      message: BAD_ARGS
    })
    expect(
      await channels.connectBegin({ network: 'x', label: 'a'.repeat(81) } as never)
    ).toEqual({ ok: false, reason: 'bad-args', message: BAD_ARGS })
  })

  it('answers connectStatus and connectCancel like the app', async () => {
    const channels = channelsOf()
    expect(await channels.connectStatus({ flowId: 'flow-1' })).toEqual({
      ok: true,
      status: 'unknown'
    })
    expect(await channels.connectStatus({ flowId: '' })).toEqual({
      ok: false,
      status: 'unknown',
      message: BAD_ARGS
    })
    expect(await channels.connectCancel({ flowId: 'flow-1' })).toEqual({ ok: true })
    expect(await channels.connectCancel({ flowId: '' })).toEqual({ ok: false })
  })

  it('refuses channel operations on unknown channels and malformed requests', async () => {
    const channels = channelsOf()

    expect(await channels.disconnect({ channelId: 'chan-1' })).toEqual({
      ok: false,
      message: UNKNOWN_CHANNEL
    })
    expect(await channels.disconnect({ channelId: '' })).toEqual({
      ok: false,
      message: BAD_ARGS
    })

    expect(await channels.publish({ channelId: 'chan-1', segments: [{ text: 'hello' }] })).toEqual({
      ok: false,
      message: UNKNOWN_CHANNEL
    })
    expect(await channels.publish({ channelId: 'chan-1', segments: [] })).toEqual({
      ok: false,
      message: BAD_ARGS
    })
    expect(
      await channels.publish({ channelId: 'chan-1', segments: [{ text: 'hi' }], extra: true } as never)
    ).toEqual({ ok: false, message: BAD_ARGS })

    const future = new Date(Date.now() + 3_600_000).toISOString()
    expect(
      await channels.schedule({ channelId: 'chan-1', segments: [{ text: 'hello' }], scheduledFor: future })
    ).toEqual({ ok: false, message: UNKNOWN_CHANNEL })
    expect(
      await channels.schedule({
        channelId: 'chan-1',
        segments: [{ text: 'hello' }],
        scheduledFor: new Date(Date.now() - 60_000).toISOString()
      })
    ).toEqual({ ok: false, message: 'A scheduled post needs a time in the future.' })
    expect(
      await channels.schedule({ channelId: 'chan-1', segments: [{ text: 'hello' }], scheduledFor: 'tomorrow' })
    ).toEqual({ ok: false, message: BAD_ARGS })

    expect(await channels.delete({ channelId: 'chan-1', postId: '123' })).toEqual({
      ok: false,
      message: UNKNOWN_CHANNEL
    })
    expect(await channels.delete({ channelId: 'chan-1', postId: 'not a post' })).toEqual({
      ok: false,
      message: BAD_ARGS
    })

    expect(await channels.metrics({ channelId: 'chan-1', postIds: ['123'] })).toEqual({
      ok: false,
      message: UNKNOWN_CHANNEL
    })
    expect(await channels.metrics({ channelId: 'chan-1', postIds: [] })).toEqual({
      ok: false,
      message: BAD_ARGS
    })

    expect(await channels.getPolicy({ channelId: 'chan-1' })).toEqual({
      ok: false,
      message: UNKNOWN_CHANNEL
    })
    expect(await channels.getPolicy({ channelId: '' })).toEqual({
      ok: false,
      message: BAD_ARGS
    })

    expect(
      await channels.setPolicy({ channelId: 'chan-1', policy: { autonomy: 'draft-only' } })
    ).toEqual({ ok: false, message: UNKNOWN_CHANNEL })
    expect(
      await channels.setPolicy({ channelId: 'chan-1', policy: { autonomy: 'auto' } } as never)
    ).toEqual({ ok: false, message: BAD_ARGS })
  })
})
