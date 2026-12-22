import { describe, it, expect, expectTypeOf } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { createTestContext } from '../testing/index.js'
import { CommandError } from '../commands/errors.js'
import { settledResult } from '../commands/protocol.js'
import { REQUIRED_PERMISSION_PARTNERS, manifestSchema, validateManifest } from '../validators/manifest.js'
import type { ManifestValidationResult } from '../validators/manifest.js'
import type {
  AnyWidgetSpec,
  BridgeSession,
  CompactWidgetSpec,
  RichWidgetSpec,
  WidgetShape,
  WidgetSpec,
} from '../types/bridge.js'
import type { PluginAlertAck } from '../types/context.js'

const here = path.dirname(fileURLToPath(import.meta.url))

describe('3.5.0 WidgetSpec compatibility (fc445fdf9c572fe1)', () => {
  it('accepts the legacy compact interface through the widget namespace', async () => {
    const h = createTestContext()
    const widget = h.ctx.widget
    if (!widget) throw new Error('test harness widget namespace missing')
    const legacySpec: WidgetSpec = {
      shape: 'gauge',
      value: '42',
      label: 'Open',
      progress: 0.5,
      tone: 'neutral',
      icon: 'Star',
      panel: 'popover',
    }
    const result: Promise<void> = widget.set(legacySpec)
    expectTypeOf(result).toEqualTypeOf<Promise<void>>()
    await result
    expect(h.widgetSpecs['']).toEqual(legacySpec)

    const readValue = (spec: WidgetSpec): string => spec.value ?? ''
    const readProgress = (spec: WidgetSpec): number | undefined => spec.progress
    expect(readValue({ shape: 'stat', value: '7' })).toBe('7')
    expect(readProgress({ shape: 'gauge', progress: 0.4 })).toBe(0.4)
    expectTypeOf<WidgetSpec['shape']>().toEqualTypeOf<WidgetShape>()
  })

  it('keeps the rich union and selector on the additive overload', async () => {
    const h = createTestContext()
    const widget = h.ctx.widget
    if (!widget) throw new Error('test harness widget namespace missing')
    const richSpec: RichWidgetSpec = { shape: 'list', items: [{ label: 'One' }], title: 'Open' }
    await widget.set(richSpec, { widgetId: 'second' })
    expect(h.widgetSpecs['second']).toEqual(richSpec)

    const compactSpec: CompactWidgetSpec = {
      shape: 'stat',
      value: '7',
      buttons: [{ id: 'open', label: 'Open', action: 'open-place', target: 'projects' }],
    }
    await widget.set(compactSpec)
    expect(h.widgetSpecs['']).toEqual(compactSpec)

    const anySpec: AnyWidgetSpec = legacyOrRich('stat')
    await widget.set(anySpec)
    expect(h.widgetSpecs['']).toEqual(anySpec)
  })
})

function legacyOrRich(shape: WidgetShape): WidgetSpec {
  return { shape, value: '3', label: 'Three' }
}

describe('3.5.0 postAlert compatibility (cb98ab535ca98b62, 6bf6e43475b86648)', () => {
  it('keeps Promise<void> for the 3.5.0 option shape and resolves undefined in the harness', async () => {
    const h = createTestContext()
    const legacyPromise = h.ctx.inbox.postAlert({
      title: 'Legacy',
      body: 'Body',
      dedupKey: 'legacy',
      chatRouteTag: 'plugin-id',
      inboxVisible: true,
    })
    expectTypeOf(legacyPromise).toEqualTypeOf<Promise<void>>()
    await expect(legacyPromise).resolves.toBeUndefined()
    expect(h.inboxAlerts).toEqual([
      {
        title: 'Legacy',
        body: 'Body',
        dedupKey: 'legacy',
        chatRouteTag: 'plugin-id',
        inboxVisible: true,
      },
    ])
  })

  it('keeps the new options on the void overload and returns the acknowledgement only on request', async () => {
    const h = createTestContext()
    const withNewOptions = h.ctx.inbox.postAlert({
      title: 'Open',
      body: 'Body',
      openPlugin: true,
      ownerNeedsToSee: false,
      hub: 'omniscio',
    })
    expectTypeOf(withNewOptions).toEqualTypeOf<Promise<void>>()
    await expect(withNewOptions).resolves.toBeUndefined()

    const ack = h.ctx.inbox.postAlert({
      title: 'Ack',
      body: 'Body',
      dedupKey: 'ack',
      acknowledge: true,
    })
    expectTypeOf(ack).toEqualTypeOf<Promise<PluginAlertAck>>()
    await expect(ack).resolves.toEqual({ stored: true, created: true })
    expect(h.inboxAlerts).toHaveLength(2)
  })
})

describe('3.5.0 command error contract (a4999fcbf42359c4)', () => {
  it('throws CommandError code failed for the 3.5.0 wire shape with no causeCode', () => {
    let caught: unknown = undefined
    try {
      settledResult({ state: 'failed', message: 'boom' })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(CommandError)
    if (!(caught instanceof CommandError)) throw new Error('expected CommandError')
    expect(caught.code).toBe('failed')
    expect(caught.message).toBe('boom')
    expect('causeCode' in caught).toBe(false)
  })

  it('keeps failed code and exposes a specific backend failure as additive causeCode', () => {
    let caught: unknown = undefined
    try {
      settledResult({ state: 'failed', message: 'busy', code: 'refused' })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(CommandError)
    if (!(caught instanceof CommandError)) throw new Error('expected CommandError')
    expect(caught.code).toBe('failed')
    expect(caught.message).toBe('busy')
    expect('causeCode' in caught).toBe(true)
    if (!('causeCode' in caught)) throw new Error('expected causeCode')
    expect(caught.causeCode).toBe('refused')
  })
})

describe('3.5.0 launchWithDraft compatibility (2c85f4c2b8cb2749)', () => {
  it('accepts a 3.5.0 call passing autoSend and types it Promise<void>', () => {
    const draft = (session: BridgeSession): Promise<void> =>
      session.launchWithDraft({ projectId: 'p1', draftText: 'hello', autoSend: true })
    expectTypeOf<ReturnType<typeof draft>>().toEqualTypeOf<Promise<void>>()
    expectTypeOf<Parameters<BridgeSession['launchWithDraft']>[0]>().toHaveProperty('autoSend')
  })
})

describe('3.5.0 manifest and Zod 3 compatibility (62098d2f53349c4d, 7f943d162bc15f02, ffe5608c1ab88065, 44af97f353251190)', () => {
  const legacyManifest = {
    plugin: {
      id: 'legacy-plugin',
      name: 'Legacy Plugin',
      version: '1.0.0',
      author: 'Ada',
      description: 'Legacy plugin',
      icon: 'zap',
      category: 'productivity',
      license: { type: 'free' },
    },
    sdkVersion: '3.5.0',
    permissions: ['storage', 'sessions', 'inbox', 'chrome', 'chrome.widget', 'auth', 'auth.session', 'network'],
    settings: [],
    storage: { collections: {} },
    migrations: [],
    ui: { entryPoint: 'ui/index.html', widget: { entryPoint: 'ui/widget.html' } },
    backend: { entryPoint: 'backend/index.js' },
  }

  it('stays on the 4.x line with the Zod 3 dependency range', () => {
    const pkg: { version: string; dependencies: { zod: string } } = JSON.parse(
      fs.readFileSync(path.join(here, '../../package.json'), 'utf-8')
    )
    expect(pkg.version).toMatch(/^4\./)
    expect(pkg.dependencies.zod).toBe('^3.23.0')
  })

  it('validates a 3.5.0-era manifest unchanged and keeps the Zod 3 schema shape', () => {
    const result: ManifestValidationResult = validateManifest(legacyManifest)
    expect(result.valid).toBe(true)
    expect(result.errors).toEqual([])
    expect(manifestSchema).toBeInstanceOf(z.ZodEffects)
    expectTypeOf(manifestSchema).toMatchTypeOf<z.ZodEffects<z.ZodTypeAny>>()
    const parsed: z.infer<typeof manifestSchema> = manifestSchema.parse(legacyManifest)
    expect(parsed.sdkVersion).toBe('3.5.0')
    expect(parsed.permissions).toEqual(legacyManifest.permissions)
  })

  it('keeps REQUIRED_PERMISSION_PARTNERS as inert 3.5.0-compatible data', () => {
    expect(REQUIRED_PERMISSION_PARTNERS).toEqual([
      ['workspace.write', 'workspace.read'],
      ['workspace.exec', 'workspace.read'],
      ['chrome.widget', 'chrome'],
      ['sessions.images', 'sessions'],
      ['email.fromName', 'email.send'],
      ['boards.link', 'boards.read'],
    ])
    expectTypeOf(REQUIRED_PERMISSION_PARTNERS).toEqualTypeOf<
      readonly [
        readonly ['workspace.write', 'workspace.read'],
        readonly ['workspace.exec', 'workspace.read'],
        readonly ['chrome.widget', 'chrome'],
        readonly ['sessions.images', 'sessions'],
        readonly ['email.fromName', 'email.send'],
        readonly ['boards.link', 'boards.read'],
      ]
    >()
    const unpaired = { ...legacyManifest, permissions: ['workspace.write'] }
    const result = validateManifest(unpaired)
    expect(result.valid).toBe(true)
    expect(result.errors).toEqual([])
  })
})
