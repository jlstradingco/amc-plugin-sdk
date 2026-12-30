import { describe, it, expect, vi } from 'vitest'
import {
  buildPluginDeepLink,
  copyPluginDeepLink,
  createDeepLinkQueue,
  DEEP_LINK_COMMAND,
  normalizeDeepLinkResult,
  onDeepLink,
  onDeepLinkCommand,
  type DeepLinkClipboardHost,
  type DeepLinkHandler,
  type DeepLinkHost,
  type DeepLinkResult
} from '../deep-links.js'

type CommandCallback = (command: string, payload: Record<string, unknown>) => unknown

function makeHost() {
  const callbacks: CommandCallback[] = []
  let unsubscribeCount = 0
  const host: DeepLinkHost = {
    commands: {
      onCommand(callback) {
        callbacks.push(callback)
        return () => {
          unsubscribeCount += 1
        }
      }
    }
  }
  return {
    host,
    last: () => callbacks[callbacks.length - 1]!,
    unsubscribeCount: () => unsubscribeCount
  }
}

describe('buildPluginDeepLink', () => {
  it('builds the canonical panel link for a plugin id', () => {
    expect(buildPluginDeepLink('gift-tracker')).toBe('omniscio://plugin/gift-tracker')
  })

  it('appends a path and encodes each segment', () => {
    expect(buildPluginDeepLink('gift-tracker', 'person/abc')).toBe(
      'omniscio://plugin/gift-tracker/person/abc'
    )
    expect(buildPluginDeepLink('gift-tracker', 'person/Ada Lovelace')).toBe(
      'omniscio://plugin/gift-tracker/person/Ada%20Lovelace'
    )
  })

  it('drops empty leading and trailing path segments', () => {
    expect(buildPluginDeepLink('gift-tracker', '/received/')).toBe(
      'omniscio://plugin/gift-tracker/received'
    )
  })

  it('carries query values in insertion order, keeping an empty value', () => {
    const link = buildPluginDeepLink('gift-tracker', 'person/x', { tab: 'gifts', q: '' })
    expect(link).toBe('omniscio://plugin/gift-tracker/person/x?tab=gifts&q=')
    expect([...new URL(link!).searchParams.entries()]).toEqual([
      ['tab', 'gifts'],
      ['q', '']
    ])
  })

  it.each([
    ['an empty id', ''],
    ['an upper-case id', 'Gift-Tracker'],
    ['a leading hyphen', '-gift'],
    ['a trailing hyphen', 'gift-'],
    ['an over-long id', 'a'.repeat(101)]
  ])('refuses %s', (_label, pluginId) => {
    expect(buildPluginDeepLink(pluginId)).toBeNull()
  })

  it('accepts a single-character id', () => {
    expect(buildPluginDeepLink('g')).toBe('omniscio://plugin/g')
  })

  it.each([['a parent segment', 'person/../settings'], ['a current segment', './person']])(
    'refuses %s',
    (_label, path) => {
      expect(buildPluginDeepLink('gift-tracker', path)).toBeNull()
    }
  )

  it('builds the agentmc scheme when asked', () => {
    expect(buildPluginDeepLink('gift-tracker', 'people', undefined, { scheme: 'agentmc' })).toBe(
      'agentmc://plugin/gift-tracker/people'
    )
  })

  it('builds the phone #to= form on the given origin', () => {
    expect(
      buildPluginDeepLink('gift-tracker', 'person/x', { tab: 'gifts' }, {
        phoneOrigin: 'https://phone.example.com/'
      })
    ).toBe(
      `https://phone.example.com/#to=${encodeURIComponent(
        'omniscio://plugin/gift-tracker/person/x?tab=gifts'
      )}`
    )
  })

  it.each([['a bare host', 'phone.example.com'], ['an empty origin', '  ']])(
    'refuses a phone origin that is %s',
    (_label, phoneOrigin) => {
      expect(buildPluginDeepLink('gift-tracker', 'people', undefined, { phoneOrigin })).toBeNull()
    }
  )
})

describe('copyPluginDeepLink', () => {
  function clipboardHost(writeText: (text: string) => Promise<void>): DeepLinkClipboardHost {
    return { commands: { onCommand: () => () => {} }, clipboard: { writeText } }
  }

  it('copies the built link and returns it', async () => {
    const writeText = vi.fn(async () => {})
    const copied = await copyPluginDeepLink(
      clipboardHost(writeText),
      'gift-tracker',
      'person/abc'
    )
    expect(copied).toBe('omniscio://plugin/gift-tracker/person/abc')
    expect(writeText).toHaveBeenCalledWith('omniscio://plugin/gift-tracker/person/abc')
  })

  it('returns null and copies nothing when the link cannot be built', async () => {
    const writeText = vi.fn(async () => {})
    const copied = await copyPluginDeepLink(clipboardHost(writeText), 'Bad Id')
    expect(copied).toBeNull()
    expect(writeText).not.toHaveBeenCalled()
  })
})

describe('onDeepLink', () => {
  it('ignores every command other than deep-link', async () => {
    const { host, last } = makeHost()
    const handler = vi.fn()
    onDeepLink(host, handler)
    await expect(Promise.resolve(last()('createNew', { requestId: 'r1' }))).resolves.toBeUndefined()
    expect(handler).not.toHaveBeenCalled()
  })

  it('hands the handler the path and string query values only', async () => {
    const { host, last } = makeHost()
    const handler = vi.fn(() => ({ status: 'handled' as const }))
    onDeepLink(host, handler)
    await last()(DEEP_LINK_COMMAND, {
      requestId: 'r1',
      path: 'person/abc',
      query: { tab: 'gifts', count: 3 }
    })
    expect(handler).toHaveBeenCalledWith({ path: 'person/abc', query: { tab: 'gifts' } })
  })

  it('returns a handled result the host can acknowledge', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => ({ status: 'handled' }))
    await expect(Promise.resolve(last()(DEEP_LINK_COMMAND, { requestId: 'r1', path: 'home' }))).resolves.toEqual({
      status: 'handled'
    })
  })

  it('treats a handler that returns nothing as handled', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => {})
    await expect(Promise.resolve(last()(DEEP_LINK_COMMAND, { requestId: 'r1', path: 'home' }))).resolves.toEqual({
      status: 'handled'
    })
  })

  it('preserves a not-found result with its message', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => ({ status: 'not-found', message: 'No such person.' }))
    await expect(
      Promise.resolve(last()(DEEP_LINK_COMMAND, { requestId: 'r1', path: 'person/missing' }))
    ).resolves.toEqual({ status: 'not-found', message: 'No such person.' })
  })

  it('turns a thrown handler into an error result', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => {
      throw new Error('Could not load that person.')
    })
    await expect(Promise.resolve(last()(DEEP_LINK_COMMAND, { requestId: 'r1', path: 'person/x' }))).resolves.toEqual({
      status: 'error',
      message: 'Could not load that person.'
    })
  })

  it('turns an unrecognized handler result into an error', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, (() => ({ status: 'maybe' })) as unknown as DeepLinkHandler)
    await expect(Promise.resolve(last()(DEEP_LINK_COMMAND, { requestId: 'r1', path: 'home' }))).resolves.toMatchObject({
      status: 'error'
    })
  })

  it('returns the host unsubscribe function', () => {
    const { host, unsubscribeCount } = makeHost()
    const unsubscribe = onDeepLink(host, () => ({ status: 'handled' }))
    unsubscribe()
    expect(unsubscribeCount()).toBe(1)
  })

  it('refuses a host with no commands channel', () => {
    expect(() => onDeepLink({} as DeepLinkHost, () => ({ status: 'handled' }))).toThrow(/window\.Omniscio/)
  })
})

describe('normalizeDeepLinkResult', () => {
  it('defaults an empty result to handled', () => {
    expect(normalizeDeepLinkResult(undefined)).toEqual({ status: 'handled' })
    expect(normalizeDeepLinkResult(null)).toEqual({ status: 'handled' })
  })

  it('rejects a status outside the three the host accepts', () => {
    expect(normalizeDeepLinkResult({ status: 'done' })).toMatchObject({ status: 'error' })
  })

  it('drops a blank, over-long or multi-line message but keeps the status', () => {
    expect(normalizeDeepLinkResult({ status: 'handled', message: '   ' })).toEqual({ status: 'handled' })
    expect(normalizeDeepLinkResult({ status: 'error', message: 'x'.repeat(301) })).toEqual({
      status: 'error'
    })
    expect(normalizeDeepLinkResult({ status: 'error', message: 'two\nlines' })).toEqual({
      status: 'error'
    })
  })

  it('trims a usable message', () => {
    expect(normalizeDeepLinkResult({ status: 'not-found', message: '  nope  ' })).toEqual({
      status: 'not-found',
      message: 'nope'
    })
  })
})

describe('createDeepLinkQueue', () => {
  const HANDLED = { status: 'handled' as const }
  const REPLACED = { status: 'not-found' as const, message: 'A newer link replaced this one.' }

  it('holds a link until flush and applies it exactly once', async () => {
    const apply = vi.fn((link: string) => ({ status: 'handled' as const, message: link }))
    const queue = createDeepLinkQueue({
      apply,
      whenSuperseded: () => HANDLED,
      readyAfterFlush: false
    })

    const answer = queue.submit('person/ada')
    expect(queue.pending()).toBe(1)
    expect(apply).not.toHaveBeenCalled()

    queue.flush()
    await expect(answer).resolves.toEqual({ status: 'handled', message: 'person/ada' })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(queue.pending()).toBe(0)

    queue.flush()
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('applies immediately once ready after flush when readyAfterFlush is on', async () => {
    const apply = vi.fn((link: string) => ({ status: 'handled' as const, message: link }))
    const queue = createDeepLinkQueue({ apply, whenSuperseded: () => HANDLED })

    const first = queue.submit('first')
    queue.flush()
    await expect(first).resolves.toEqual({ status: 'handled', message: 'first' })
    await expect(queue.submit('second')).resolves.toEqual({
      status: 'handled',
      message: 'second'
    })
    expect(queue.pending()).toBe(0)
  })

  it('supersedes the waiting link with whenSuperseded and keeps the newest', async () => {
    const apply = vi.fn((link: string): DeepLinkResult => ({ status: 'handled', message: link }))
    const queue = createDeepLinkQueue({
      apply,
      whenSuperseded: () => REPLACED,
      readyAfterFlush: false
    })

    const oldLink = queue.submit('old')
    const newLink = queue.submit('new')
    await expect(oldLink).resolves.toEqual(REPLACED)
    expect(queue.pending()).toBe(1)
    queue.flush()
    await expect(newLink).resolves.toEqual({ status: 'handled', message: 'new' })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledWith('new')
  })

  it('honours an external isReady without a local ready flag when readyAfterFlush is off', async () => {
    let ready = false
    const apply = vi.fn((link: string) => ({ status: 'handled' as const, message: link }))
    const queue = createDeepLinkQueue({
      apply,
      whenSuperseded: () => HANDLED,
      isReady: () => ready,
      readyAfterFlush: false
    })

    const held = queue.submit('held')
    expect(queue.pending()).toBe(1)
    ready = true
    queue.flush()
    await expect(held).resolves.toEqual({ status: 'handled', message: 'held' })
    ready = false
    const again = queue.submit('again')
    expect(queue.pending()).toBe(1)
    ready = true
    await expect(queue.submit('next')).resolves.toEqual({ status: 'handled', message: 'next' })
    queue.flush()
    await expect(again).resolves.toEqual({ status: 'handled', message: 'again' })
  })

  it('skips the queue for links the wait predicate rejects', async () => {
    const apply = vi.fn((_link: { kind: string }) => ({ status: 'handled' as const }))
    const queue = createDeepLinkQueue({
      apply,
      whenSuperseded: () => HANDLED,
      waitFor: (link) => link.kind !== 'home'
    })

    await expect(queue.submit({ kind: 'home' })).resolves.toEqual(HANDLED)
    expect(apply).toHaveBeenCalledWith({ kind: 'home' })
    const held = queue.submit({ kind: 'tab' })
    expect(queue.pending()).toBe(1)
    queue.flush()
    await expect(held).resolves.toEqual(HANDLED)
  })

  it('adopts an async apply both immediately and on flush', async () => {
    const apply = vi.fn(async (link: string) => ({ status: 'handled' as const, message: link }))
    const queue = createDeepLinkQueue({ apply, whenSuperseded: () => HANDLED })

    const held = queue.submit('slow')
    queue.flush()
    await expect(held).resolves.toEqual({ status: 'handled', message: 'slow' })
    await expect(queue.submit('fast')).resolves.toEqual({
      status: 'handled',
      message: 'fast'
    })
    expect(apply).toHaveBeenCalledTimes(2)
  })

  it('rejects the submit promise instead of throwing when a ready apply throws', async () => {
    const apply = vi.fn((_link: string): { status: 'handled' } => {
      throw new Error('apply exploded')
    })
    const queue = createDeepLinkQueue({ apply, whenSuperseded: () => HANDLED })

    const rejected = queue.submit('now')
    await expect(rejected).rejects.toThrow('apply exploded')
    expect(queue.pending()).toBe(0)
  })

  it('settles a held link as rejected when flush apply throws and stays usable', async () => {
    const apply = vi.fn((link: string): { status: 'handled' } => {
      if (link === 'bad') throw new Error('flush exploded')
      return { status: 'handled' }
    })
    const queue = createDeepLinkQueue({ apply, whenSuperseded: () => HANDLED })

    const held = queue.submit('bad')
    expect(queue.pending()).toBe(1)
    expect(() => queue.flush()).not.toThrow()
    await expect(held).rejects.toThrow('flush exploded')
    expect(queue.pending()).toBe(0)
    await expect(queue.submit('good')).resolves.toEqual(HANDLED)
  })

  it('rejects a bypassed waitFor submit instead of throwing when apply throws', async () => {
    const apply = vi.fn((_link: string): { status: 'handled' } => {
      throw new Error('bypass exploded')
    })
    const queue = createDeepLinkQueue({
      apply,
      whenSuperseded: () => HANDLED,
      waitFor: () => false
    })

    const rejected = queue.submit('home')
    await expect(rejected).rejects.toThrow('bypass exploded')
  })

  it('keeps the host receiver and passes the raw payload to the listener', () => {
    const calls: Array<[string, unknown]> = []
    const stop = vi.fn()
    const host = {
      commands: {
        prefix: 'kept',
        onCommand(this: { prefix: string }, callback: CommandCallback) {
          calls.push([this.prefix, callback])
          return stop
        }
      }
    }
    const handler = vi.fn(() => ({ status: 'handled' }))
    const unsubscribed = onDeepLinkCommand(host, handler)

    expect(calls[0]?.[0]).toBe('kept')
    expect(unsubscribed).toBe(stop)
    const callback = calls[0]?.[1] as CommandCallback
    const payload = { path: undefined as unknown, query: { raw: 'yes' } }
    expect(callback(DEEP_LINK_COMMAND, payload)).toEqual({ status: 'handled' })
    expect(handler).toHaveBeenCalledWith(payload)
    expect(callback('navigate', payload)).toBeUndefined()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('returns a no-op unsubscribe when the host returns none or cannot listen', () => {
    expect(onDeepLinkCommand({ commands: { onCommand: () => undefined } }, () => undefined)).toBeTypeOf(
      'function'
    )
    expect(onDeepLinkCommand(undefined, () => undefined)).toBeTypeOf('function')
    expect(onDeepLinkCommand({}, () => undefined)).toBeTypeOf('function')
    expect(onDeepLinkCommand({ commands: { onCommand: 3 } }, () => undefined)).toBeTypeOf('function')
  })
})
