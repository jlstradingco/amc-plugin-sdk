import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createMockContext } from '../mock-context'

function baseContext() {
  return createMockContext({ pluginId: 'demo', pluginVersion: '1.0.0', logToConsole: false })
}

describe('sessions.delete matches the host', () => {
  it('refuses a missing or visible session and deletes its own hidden one', async () => {
    const ctx = baseContext()

    await expect(ctx.sessions.delete('gone')).rejects.toThrow('Session not found: gone')

    const hidden = await ctx.sessions.create({ prompt: 'background' })
    await ctx.sessions.delete(hidden.sessionId)
    expect(hidden.sessionId).toBeTruthy()
    await expect(
      ctx.sessions.linkPullRequest(hidden.sessionId, {
        url: 'https://github.com/acme/widget/pull/1'
      })
    ).rejects.toThrow(`Session not found: ${hidden.sessionId}`)

    const visible = await ctx.sessions.create({ prompt: 'shown', userInitiated: true })
    await expect(ctx.sessions.delete(visible.sessionId)).rejects.toThrow(
      `Session ${visible.sessionId} does not belong to plugin "demo" as a hidden plugin session, so it cannot be deleted. Archive it instead.`
    )

    const revealed = await ctx.sessions.create({ prompt: 'later' })
    await ctx.sessions.reveal(revealed.sessionId)
    await expect(ctx.sessions.delete(revealed.sessionId)).rejects.toThrow(/cannot be deleted/)
    await expect(ctx.sessions.reveal('never-there')).rejects.toThrow(
      'Session not found: never-there'
    )
  })
})

describe('sessions unknown ids are refused', () => {
  it('rejects every guarded call for a session that does not exist and creates nothing', async () => {
    const ctx = baseContext()

    await expect(ctx.sessions.sendMessage('ghost', 'hello')).rejects.toThrow(
      'Session not found: ghost'
    )
    await expect(ctx.sessions.stop('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(ctx.sessions.archive('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(ctx.sessions.getStatus('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(ctx.sessions.getUsage('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(ctx.sessions.getMessages('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(ctx.sessions.delete('ghost')).rejects.toThrow('Session not found: ghost')
    await expect(ctx.sessions.getStatus('ghost')).rejects.toThrow('Session not found: ghost')
  })
})

describe('sessions.create and sendMessage honor retry keys and options', () => {
  it('echoes locked and agent startedBy and validates values the host rejects', async () => {
    const ctx = baseContext()

    const both = await ctx.sessions.create({
      prompt: 'x',
      locked: true,
      startedBy: 'agent',
      userInitiated: true
    })
    expect(both).toEqual({ sessionId: expect.any(String), locked: true, startedBy: 'agent' })

    const mine = await ctx.sessions.create({ prompt: 'x', startedBy: 'me' })
    expect(mine).toEqual({ sessionId: expect.any(String) })

    // @ts-expect-error locked must be a boolean
    await expect(ctx.sessions.create({ prompt: 'x', locked: 'yes' })).rejects.toThrow(
      'session.create `locked` must be true or false.'
    )
    // @ts-expect-error startedBy is me or agent
    await expect(ctx.sessions.create({ prompt: 'x', startedBy: 'robot' })).rejects.toThrow(
      "session.create `startedBy` must be 'me' or 'agent'."
    )
    await expect(ctx.sessions.create({ prompt: 'x', clientRequestId: '' })).rejects.toThrow(
      'session.create `clientRequestId` must be text of 1 to 128 characters.'
    )
  })

  it('replays create and sendMessage for a repeated clientRequestId', async () => {
    const ctx = baseContext()

    const first = await ctx.sessions.create({ prompt: 'x', clientRequestId: 'spawn-1' })
    const repeat = await ctx.sessions.create({ prompt: 'x', clientRequestId: 'spawn-1' })
    expect(repeat.sessionId).toBe(first.sessionId)

    const other = await ctx.sessions.create({ prompt: 'x', clientRequestId: 'spawn-2' })
    expect(other.sessionId).not.toBe(first.sessionId)

    await ctx.sessions.sendMessage(first.sessionId, 'one', undefined, 'message-1')
    await ctx.sessions.sendMessage(first.sessionId, 'one', undefined, 'message-1')
    await ctx.sessions.sendMessage(first.sessionId, 'two', undefined, 'message-2')
    expect((await ctx.sessions.getMessages(first.sessionId)).map((row) => row.text)).toEqual([
      'one',
      'two'
    ])
    await expect(
      ctx.sessions.sendMessage(first.sessionId, 'x', undefined, '')
    ).rejects.toThrow('session.sendMessage `clientRequestId` must be text of 1 to 128 characters.')
  })
})

describe('sessions.getMessages pages like the host', () => {
  it('honors limit, cursor and the limit bounds', async () => {
    const ctx = baseContext()
    const { sessionId } = await ctx.sessions.create({ prompt: 'x' })
    for (const text of ['one', 'two', 'three']) await ctx.sessions.sendMessage(sessionId, text)

    const first = await ctx.sessions.getMessages(sessionId, { limit: 1 })
    expect(first.map((row) => row.text)).toEqual(['one'])
    const second = await ctx.sessions.getMessages(sessionId, {
      after: first[0]?.cursor,
      limit: 1
    })
    expect(second.map((row) => row.text)).toEqual(['two'])
    expect(
      (await ctx.sessions.getMessages(sessionId, { limit: 0 })).map((row) => row.text)
    ).toEqual(['one'])
    expect(
      (await ctx.sessions.getMessages(sessionId, { limit: 50_000 })).map((row) => row.text)
    ).toEqual(['one', 'two', 'three'])
    await expect(ctx.sessions.getMessages(sessionId, { after: 'not-a-cursor' })).rejects.toThrow(
      'That message cursor is not valid. Omit it to read from the start.'
    )
  })
})

describe('ctx.fs keeps bytes and encoding', () => {
  it('honors append and base64 in the in-memory fs', async () => {
    const ctx = baseContext()

    await ctx.fs.writeFile('log.txt', 'one ')
    await ctx.fs.writeFile('log.txt', 'two', { append: true })
    expect(await ctx.fs.readFile('log.txt')).toBe('one two')
    expect(await ctx.fs.readFile('log.txt', { encoding: 'base64' })).toBe(btoa('one two'))

    const raw = [0, 128, 255, 1]
    const encoded = btoa(String.fromCharCode(...raw))
    await ctx.fs.writeFile('scan.bin', encoded, { encoding: 'base64' })
    expect(await ctx.fs.readFile('scan.bin', { encoding: 'base64' })).toBe(encoded)

    await ctx.fs.writeFile('keep.txt', 'keep')
    await expect(
      ctx.fs.writeFile('keep.txt', 'not base64!', { encoding: 'base64' })
    ).rejects.toThrow('content is not valid base64 or is too large to write.')
    expect(await ctx.fs.readFile('keep.txt')).toBe('keep')

    await ctx.fs.writeFile('bom.txt', '\uFEFFa,b')
    expect(await ctx.fs.readFile('bom.txt')).toBe('\uFEFFa,b')
  })

  it('honors append and base64 on the real sandbox filesystem', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-mock-fs-parity-'))
    try {
      const ctx = createMockContext({
        pluginId: 'demo',
        pluginVersion: '1.0.0',
        logToConsole: false,
        dataDir: dir
      })

      await ctx.fs.writeFile('log.txt', 'one ')
      await ctx.fs.writeFile('log.txt', 'two', { append: true })
      expect(await ctx.fs.readFile('log.txt')).toBe('one two')
      expect(await ctx.fs.readFile('log.txt', { encoding: 'base64' })).toBe(btoa('one two'))

      const raw = [0, 128, 255, 1]
      const encoded = btoa(String.fromCharCode(...raw))
      await ctx.fs.writeFile('scan.bin', encoded, { encoding: 'base64' })
      expect(await ctx.fs.readFile('scan.bin', { encoding: 'base64' })).toBe(encoded)
      expect([...new Uint8Array(fs.readFileSync(path.join(dir, 'scan.bin')))]).toEqual(raw)

      await ctx.fs.writeFile('keep.txt', 'keep')
      await expect(
        ctx.fs.writeFile('keep.txt', 'not base64!', { encoding: 'base64' })
      ).rejects.toThrow('content is not valid base64 or is too large to write.')
      expect(await ctx.fs.readFile('keep.txt')).toBe('keep')

      await ctx.fs.writeFile('bom.txt', '\uFEFFa,b')
      expect(await ctx.fs.readFile('bom.txt')).toBe('\uFEFFa,b')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('ctx.fs.listDir names direct children only', () => {
  it('returns direct names and ignores look-alike prefixes', async () => {
    const ctx = baseContext()
    await ctx.fs.writeFile('out/a.txt', '1')
    await ctx.fs.writeFile('out/deep/b.txt', '2')
    await ctx.fs.writeFile('out2/c.txt', '3')
    await ctx.fs.writeFile('top.txt', '4')

    expect(await ctx.fs.listDir('out')).toEqual(['a.txt', 'deep'])
    expect(await ctx.fs.listDir('')).toEqual(['out', 'out2', 'top.txt'])
  })
})
