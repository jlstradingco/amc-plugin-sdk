import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLUGIN_PERMISSIONS, manifestSchema } from '../index.js'
import { createTestContext } from '../testing/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))

function bridgeNamespaceNames(): string[] {
  const source = fs.readFileSync(path.join(here, '..', 'types', 'bridge.ts'), 'utf-8')
  const iface = source.slice(source.indexOf('export interface Omniscio {'))
  const body = iface.slice(0, iface.indexOf('\n}'))
  const names = [...body.matchAll(/^ {2}([a-zA-Z][A-Za-z0-9_]*)\??\s*:/gm)].map((m) => m[1])
  expect(names.length).toBeGreaterThan(0)
  return names
}
import {
  HOST_PERMISSIONS,
  HOST_PERMISSION_LIST_PATH,
  HOST_PERMISSION_LIST_UPDATE_HINT,
  HOST_UNION_SIZE,
  VENDORED_HOST_PERMISSIONS,
  VENDORED_HOST_PERMISSIONS_PATH,
  parsePluginPermissionUnion,
  SDK_AHEAD_PERMISSIONS,
  HOST_AHEAD_PERMISSIONS,
  BRIDGE_PENDING_PERMISSIONS,
  KNOWN_TYPE_DELTAS,
} from './fixtures/host-permission-mirror.js'

describe('SDK <-> host permission parity', () => {
  const CTX = 'ctx' as const
  const BRIDGE = 'bridge' as const

  const SHARED_SURFACE_KEYS: ReadonlyArray<{ key: string; reason: string }> = [
    {
      key: 'widget',
      reason:
        'chrome.widget gates the header widget on BOTH surfaces under one name: ctx.widget.set/clear draws it from the backend, and the webview widget namespace draws it in the chrome. Delete this row the moment either surface renames its own.',
    },
    {
      key: 'marketing',
      reason:
        'the marketing permission gates the same report on BOTH surfaces under one name: ctx.marketing.getReport reads it from a backend, and the bridge marketing namespace reads it in a panel. Delete this row the moment either surface renames its own.',
    },
    {
      key: 'performance',
      reason:
        'performance.read gates the same read on BOTH surfaces under one name: ctx.performance.latestReading and friends read it from a backend, and the bridge performance namespace reads it in a panel. Delete this row the moment either surface renames its own.',
    },
    {
      key: 'credits',
      reason:
        'credits.read gates the same read on BOTH surfaces under one name: ctx.credits.getBalance reads it from a backend, and the bridge credits namespace reads it in a panel. Delete this row the moment either surface renames its own.',
    },
    {
      key: 'friction',
      reason:
        'the friction permission gates the same Agent Friction namespace on BOTH surfaces under one name: ctx.friction reads it from a backend, and the bridge friction namespace reads it in a panel. Delete this row the moment either surface renames its own.',
    },
  ]
  const namespaceForPermission: Record<
    string,
    { surface: typeof CTX | typeof BRIDGE; key: string } | null
  > = {
    storage: { surface: CTX, key: 'storage' },
    secrets: { surface: CTX, key: 'secrets' },
    sessions: { surface: CTX, key: 'sessions' },
    'sessions.readHistory': { surface: BRIDGE, key: 'sessionHistory' },
    ai: { surface: CTX, key: 'ai' },
    'ai.subscription': { surface: CTX, key: 'ai' },
    'ai.images': { surface: BRIDGE, key: 'ai' },
    'ai.imageDelete': { surface: BRIDGE, key: 'ai' },
    'ai.clips': { surface: BRIDGE, key: 'ai' },
    'ai.music': { surface: BRIDGE, key: 'ai' },
    tts: { surface: BRIDGE, key: 'tts' },
    stt: { surface: BRIDGE, key: 'stt' },
    microphone: null,
    network: { surface: CTX, key: 'http' },
    cron: { surface: CTX, key: 'cron' },
    cli: { surface: CTX, key: 'cli' },
    notifications: { surface: CTX, key: 'toast' },
    system: null,
    rss: null,
    chrome: null,
    navigation: null,
    auth: { surface: CTX, key: 'auth' },
    'auth.session': { surface: CTX, key: 'auth' },
    firebase: { surface: BRIDGE, key: 'firebase' },
    recording: { surface: CTX, key: 'recording' },
    inbox: { surface: CTX, key: 'inbox' },
    'inbox.read': { surface: CTX, key: 'inbox' },
    spend: { surface: CTX, key: 'spend' },
    'spend.report': { surface: CTX, key: 'spend' },
    'performance.read': { surface: BRIDGE, key: 'performance' },
    marketing: { surface: BRIDGE, key: 'marketing' },
    publicPage: { surface: CTX, key: 'publicPage' },
    listingFill: { surface: CTX, key: 'listingFill' },
    'boards.read': null,
    coreRead: { surface: CTX, key: 'core' },
    'chrome.widget': { surface: BRIDGE, key: 'widget' },
    'workspace.read': { surface: CTX, key: 'workspace' },
    'workspace.write': { surface: CTX, key: 'workspace' },
    'workspace.exec': { surface: CTX, key: 'workspace' },
    'sessions.images': { surface: CTX, key: 'sessions' },
    'sessions.launchAny': { surface: CTX, key: 'sessions' },
    'sessions.observeStatus': { surface: CTX, key: 'sessions' },
    'auth.sharedSignIn': { surface: CTX, key: 'auth' },
    'auth.actAsUser': { surface: BRIDGE, key: 'auth' },
    'auth.accountAddon': null,
    'documents.read': { surface: BRIDGE, key: 'documents' },
    'documents.write': { surface: BRIDGE, key: 'documents' },
    'documents.convert': { surface: BRIDGE, key: 'documents' },
    'documents.pages': { surface: BRIDGE, key: 'documents' },
    'documents.uploads': { surface: BRIDGE, key: 'documents' },
    'members.read': null,
    'members.manage': null,
    'plugins.read': { surface: CTX, key: 'plugins' },
    'teamChat.emoji': { surface: BRIDGE, key: 'teamChat' },
    handoff: { surface: BRIDGE, key: 'handoff' },
    reports: null,
    feedback: { surface: BRIDGE, key: 'feedback' },
    'email.send': { surface: CTX, key: 'email' },
    'email.outbound': { surface: CTX, key: 'outboundMail' },
    'sms.send': { surface: CTX, key: 'sms' },
    'encryption.read': { surface: CTX, key: 'encryption' },
    'pickedItem.read': { surface: CTX, key: 'pickedItem' },
    'email.fromName': null,
    'network.upload': { surface: BRIDGE, key: 'http' },
    launch: null,
    mediaKeys: { surface: CTX, key: 'media' },
    musicFolders: null,
    youtubeKeySetup: { surface: CTX, key: 'youtube' },
    oauth: null,
    'oauth.assistedSignIn': { surface: CTX, key: 'oauth' },
    channel: null,
    'channels.publish': null,
    'boards.link': null,
    'boards.write': null,
    'tasks.read': null,
    'tasks.write': null,
    'sessions.control': null,
    'coaching-profile': null,
    brands: { surface: CTX, key: 'brands' },
    netlify: { surface: CTX, key: 'netlify' },
    teamCloud: { surface: CTX, key: 'teamCloud' },
    'vault.read': null,
    'vault.write': null,
    'people.read': null,
    'calendar.read': null,
    'calendar.write': null,
    'timeTracker.read': null,
    'timeTracker.write': null,
    'teamChat.read': null,
    'teamChat.write': null,
    webassembly: null,
    itemFolders: null,
    print: { surface: CTX, key: 'print' },
    limits: { surface: BRIDGE, key: 'limits' },
    'credits.read': { surface: BRIDGE, key: 'credits' },
    live: { surface: BRIDGE, key: 'live' },
    appCloner: { surface: CTX, key: 'appCloner' },
    'storageBackup.read': { surface: CTX, key: 'storageBackup' },
    'share.images': { surface: BRIDGE, key: 'share' },
    'share.video': { surface: BRIDGE, key: 'share' },
    'share.pages': { surface: BRIDGE, key: 'share' },
    'docs.publish': { surface: BRIDGE, key: 'docsPublish' },
    'app.reads': { surface: BRIDGE, key: 'appReads' },
    'profile.photo': { surface: BRIDGE, key: 'profile' },
    image: null,
    presence: null,
    overlayCards: null,
    snip: null,
    quickClip: null,
    phoneUpload: null,
    sprintSignals: null,
    film: { surface: BRIDGE, key: 'film' },
    cardService: { surface: CTX, key: 'cardService' },
    sharedReview: { surface: BRIDGE, key: 'sharedReview' },
    localSigning: { surface: BRIDGE, key: 'localSigning' },
    friction: { surface: BRIDGE, key: 'friction' },
    'crm-leads': { surface: CTX, key: 'crm' },
    approvals: { surface: BRIDGE, key: 'approvals' },
    voiceJobs: null,
    'humanTesting.capture': null,
    'humanTesting.environment': null,
    'humanTesting.setupCopy': null,
  }

  const sdk = new Set<string>(PLUGIN_PERMISSIONS)
  const host = new Set<string>(VENDORED_HOST_PERMISSIONS)
  const sdkAhead = new Set<string>(SDK_AHEAD_PERMISSIONS)
  const hostAhead = new Set<string>(HOST_AHEAD_PERMISSIONS)
  const bridgePending = new Set<string>(BRIDGE_PENDING_PERMISSIONS)

  it('exports a non-empty runtime permission list', () => {
    expect(PLUGIN_PERMISSIONS.length).toBeGreaterThan(0)
    expect(sdk.size).toBe(PLUGIN_PERMISSIONS.length)
  })

  it('recognizes every permission the host gates OR a documented host-ahead one', () => {
    const undocumentedHostOnly = [...host].filter((p) => !sdk.has(p) && !hostAhead.has(p))
    expect(undocumentedHostOnly).toEqual([])
  })

  it('only exposes permissions the host gates OR a documented SDK-ahead one', () => {
    const undocumented = [...sdk].filter((p) => !host.has(p) && !sdkAhead.has(p))
    expect(undocumented).toEqual([])
  })

  it('SDK ∪ host-ahead == host ∪ SDK-ahead (symmetric parity, deltas aside)', () => {
    const lhs = new Set<string>([...sdk, ...hostAhead])
    const rhs = new Set<string>([...host, ...sdkAhead])
    expect([...lhs].sort()).toEqual([...rhs].sort())
  })

  it('every documented SDK-ahead permission is actually exposed by the SDK', () => {
    const dangling = [...sdkAhead].filter((p) => !sdk.has(p))
    expect(dangling).toEqual([])
  })

  it('every documented host-ahead permission is actually gated by the host, not the SDK', () => {
    const notHostGated = [...hostAhead].filter((p) => !host.has(p))
    expect(notHostGated).toEqual([])
    const leakedIntoSdk = [...hostAhead].filter((p) => sdk.has(p))
    expect(leakedIntoSdk).toEqual([])
  })

  it('every bridge-pending permission is recognized by BOTH sides (set parity holds)', () => {
    const notRecognized = [...bridgePending].filter((p) => !sdk.has(p) || !host.has(p))
    expect(notRecognized).toEqual([])
  })

  it('the Zod manifest schema accepts exactly the runtime permission list', () => {
    const base = {
      plugin: {
        id: 'parity-plugin',
        name: 'Parity',
        version: '1.0.0',
        author: 'test',
        description: 'test',
        icon: 'x',
        category: 'other' as const,
        license: { type: 'free' as const },
      },
      settings: [],
      storage: { collections: {} },
      migrations: [],
      sdkVersion: '1.0.0',
      uploadHosts: ['upload.example.com'],
      assistedSignIn: { allowedOrigins: ['https://signin.example.com'] },
    }
    const ok = manifestSchema.safeParse({ ...base, permissions: [...PLUGIN_PERMISSIONS] })
    expect(ok.success).toBe(true)
    const bad = manifestSchema.safeParse({ ...base, permissions: ['not-a-real-permission'] })
    expect(bad.success).toBe(false)
  })

  it('pins the host union size so a silent host shrink is a reviewed change', () => {
    expect(VENDORED_HOST_PERMISSIONS.length).toBe(HOST_UNION_SIZE)
    expect(host.size).toBe(VENDORED_HOST_PERMISSIONS.length)
  })

  it('keeps the static HOST_PERMISSIONS the merge gate reads identical to the plain permission list', () => {
    expect(
      [...new Set(HOST_PERMISSIONS)].sort(),
      `HOST_PERMISSIONS in host-permission-mirror.ts and ${HOST_PERMISSION_LIST_PATH} differ. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
    ).toEqual([...new Set(VENDORED_HOST_PERMISSIONS)].sort())
  })

  it('keeps the SDK permissions identical to the plain permission list', () => {
    expect(
      [...new Set(PLUGIN_PERMISSIONS)].sort(),
      `The SDK's PLUGIN_PERMISSIONS and ${HOST_PERMISSION_LIST_PATH} differ. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
    ).toEqual([...new Set(VENDORED_HOST_PERMISSIONS)].sort())
  })

  it('gives every recognized permission a typed namespace on SOME surface', () => {
    const unclassified = [...sdk].filter(
      (p) => !Object.prototype.hasOwnProperty.call(namespaceForPermission, p)
    )
    expect(unclassified).toEqual([])

    const entries = [...sdk]
      .map((p) => namespaceForPermission[p])
      .filter((n): n is { surface: typeof CTX | typeof BRIDGE; key: string } => n != null)

    const ctxKeys = new Set(Object.keys(createTestContext().ctx))
    const missingOnCtx = entries
      .filter((n) => n.surface === CTX)
      .map((n) => n.key)
      .filter((key) => !ctxKeys.has(key))
    expect(missingOnCtx).toEqual([])

    const bridgeKeys = new Set(bridgeNamespaceNames())
    const bridgeEntries = entries.filter((n) => n.surface === BRIDGE)
    expect(bridgeEntries.filter((n) => !bridgeKeys.has(n.key)).map((n) => n.key)).toEqual([])
    const ctxEntryKeys = new Set(entries.filter((n) => n.surface === CTX).map((n) => n.key))
    const sharedKeys = new Set(SHARED_SURFACE_KEYS.map((entry) => entry.key))
    expect(
      bridgeEntries
        .filter((n) => ctxKeys.has(n.key) && !ctxEntryKeys.has(n.key) && !sharedKeys.has(n.key))
        .map((n) => n.key)
    ).toEqual([])
  })

  it('keeps the webview-only uploadFile off the backend http namespace', () => {
    expect('uploadFile' in createTestContext().ctx.http).toBe(false)
  })

  it('classifies coreRead and chrome.widget as REAL namespaces, not nulls', () => {
    expect(namespaceForPermission.coreRead).toEqual({ surface: CTX, key: 'core' })
    expect(namespaceForPermission['chrome.widget']).toEqual({ surface: BRIDGE, key: 'widget' })
  })

  it('has no outstanding type-shape deltas (both historical ones resolved)', () => {
    expect(KNOWN_TYPE_DELTAS.length).toBe(0)
  })
})

describe('the plain permission list, not a copy of the host file, is the permission reference', () => {
  const liveHostPath = process.env.AMC_HOST_PERMISSIONS_PATH

  it('keeps the permission list a plain sorted list of bare names', () => {
    const text = fs.readFileSync(VENDORED_HOST_PERMISSIONS_PATH, 'utf-8')
    const lines = text.split(/\r?\n/).filter((line) => line.length > 0)
    expect(
      lines.length,
      `${HOST_PERMISSION_LIST_PATH} is empty. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
    ).toBeGreaterThan(0)
    const stray = lines.filter((line) => !/^[A-Za-z][A-Za-z0-9.-]*$/.test(line))
    expect(
      stray,
      `${HOST_PERMISSION_LIST_PATH} must hold only bare permission names, one per line; found ` +
        `stray lines: ${JSON.stringify(stray.slice(0, 3))}. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
    ).toEqual([])
    expect(
      [...lines].sort(),
      `${HOST_PERMISSION_LIST_PATH} is no longer sorted. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
    ).toEqual(lines)
    expect(
      new Set(lines).size,
      `${HOST_PERMISSION_LIST_PATH} lists a permission more than once. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
    ).toBe(lines.length)
  })

  it('fails when the list is out of step with the SDK permissions (not vacuously passing)', () => {
    const withoutOne = VENDORED_HOST_PERMISSIONS.slice(1)
    expect([...new Set(withoutOne)].sort()).not.toEqual([...new Set(PLUGIN_PERMISSIONS)].sort())
  })

  if (!liveHostPath) {
    console.warn(
      '[host-permission-parity] This checkout holds no live host file and AMC_HOST_PERMISSIONS_PATH ' +
        'is not set, so the live comparison below is skipped. The parity assertions above still ' +
        `read ${HOST_PERMISSION_LIST_PATH}. Point the var at a host checkout's ` +
        'src/shared/plugin-permissions.ts to compare the list with the live host union.'
    )
  }

  it.skipIf(!liveHostPath)(
    'the plain permission list matches the live host union and the SDK',
    () => {
      const filePath = liveHostPath as string
      const live = parsePluginPermissionUnion(fs.readFileSync(filePath, 'utf-8'), filePath)
      expect(live.length).toBeGreaterThan(0)
      expect(
        [...new Set(VENDORED_HOST_PERMISSIONS)].sort(),
        `The host file at ${filePath} and ${HOST_PERMISSION_LIST_PATH} differ. ${HOST_PERMISSION_LIST_UPDATE_HINT}`
      ).toEqual([...new Set(live)].sort())
      expect([...new Set(PLUGIN_PERMISSIONS)].sort()).toEqual([...new Set(live)].sort())
    }
  )
})
