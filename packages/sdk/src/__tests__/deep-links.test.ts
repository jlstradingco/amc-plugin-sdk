import { describe, it, expect, vi } from 'vitest'
import {
  buildPluginDeepLink,
  copyPluginDeepLink,
  normalizeDeepLinkResult,
  onDeepLink,
  type DeepLinkClipboardHost,
  type DeepLinkHandler,
  type DeepLinkHost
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
    await last()('deep-link', {
      requestId: 'r1',
      path: 'person/abc',
      query: { tab: 'gifts', count: 3 }
    })
    expect(handler).toHaveBeenCalledWith({ path: 'person/abc', query: { tab: 'gifts' } })
  })

  it('returns a handled result the host can acknowledge', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => ({ status: 'handled' }))
    await expect(Promise.resolve(last()('deep-link', { requestId: 'r1', path: 'home' }))).resolves.toEqual({
      status: 'handled'
    })
  })

  it('treats a handler that returns nothing as handled', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => {})
    await expect(Promise.resolve(last()('deep-link', { requestId: 'r1', path: 'home' }))).resolves.toEqual({
      status: 'handled'
    })
  })

  it('preserves a not-found result with its message', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => ({ status: 'not-found', message: 'No such person.' }))
    await expect(
      Promise.resolve(last()('deep-link', { requestId: 'r1', path: 'person/missing' }))
    ).resolves.toEqual({ status: 'not-found', message: 'No such person.' })
  })

  it('turns a thrown handler into an error result', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, () => {
      throw new Error('Could not load that person.')
    })
    await expect(Promise.resolve(last()('deep-link', { requestId: 'r1', path: 'person/x' }))).resolves.toEqual({
      status: 'error',
      message: 'Could not load that person.'
    })
  })

  it('turns an unrecognized handler result into an error', async () => {
    const { host, last } = makeHost()
    onDeepLink(host, (() => ({ status: 'maybe' })) as unknown as DeepLinkHandler)
    await expect(Promise.resolve(last()('deep-link', { requestId: 'r1', path: 'home' }))).resolves.toMatchObject({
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
