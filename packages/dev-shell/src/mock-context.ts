import { EventEmitter } from 'node:events'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type {
  PluginContext,
  PluginSessionRevealResult,
  PluginDbRow,
  PluginDbWriteStep,
  QueryOptions,
  SessionMessage,
  CoreSession,
  CoreProject,
  CoreMessage,
} from '@omniscio/plugin-sdk'
// The dev shell is itself a development tool, so depending on the SDK's testing
// entry is in-band: it keeps ONE definition of the backend message row rather
// than a second copy that can drift from the host.
import {
  applyPluginFileWrite,
  coreMessagesPage,
  createPluginHttpFetch,
  createMockChannels,
  createMockPullRequestLink,
  createMockSessionMessage,
  decodePluginFileWrite,
  encodePluginFileRead,
  estimatePayloadBytes,
  FS_FILE_MAX_BYTES,
  hostQueryPage,
  listDirNames,
  pageSessionMessages,
  parseMockClientRequestId,
  parseMockSessionCreateOptions,
} from '@omniscio/plugin-sdk/testing'
import type { PreviewState } from './preview-state.js'

interface MockContextOptions {
  pluginId: string
  pluginVersion: string
  dataDir?: string
  logToConsole?: boolean
  /**
   * Dev config the plugin reads via `ctx.settings.getAll()` / `ctx.settings.get()`.
   * The dev-shell loads this from an `amc-dev-settings.json` file next to the
   * plugin, so a plugin's settings-gated logic can actually be exercised.
   */
  settings?: Record<string, unknown>
  preview?: PreviewState
}

type AppClonerStudyStatus = Awaited<ReturnType<NonNullable<PluginContext['appCloner']>['startStudy']>>

/** The status a study reports: running while it has workers, and nothing has failed yet. */
function appClonerStatus(studyId: string, workers: number): AppClonerStudyStatus {
  return {
    studyId,
    running: workers > 0,
    signInOpen: false,
    workers,
    writeLockHeld: false,
    lastError: null
  }
}

/** A copy so callers can't mutate rows/values still held by the in-memory store. */
function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}


// Fixed sample data for `ctx.core` (the `coreRead` permission), so a plugin that
// lists sessions and projects has something to render. These are made-up rows,
// not the developer's real Omniscio data. Timestamps are fixed for the same
// reason the spend mock uses the epoch: a wall-clock value makes a plugin's
// own snapshot tests non-deterministic.
const SAMPLE_PROJECTS: CoreProject[] = [
  { id: 'sample-project-1', name: 'Sample Web App', folderPath: '/home/dev/sample-web-app' },
  { id: 'sample-project-2', name: 'Sample CLI Tool', folderPath: '/home/dev/sample-cli-tool' },
]

const SAMPLE_SESSIONS: CoreSession[] = [
  {
    id: 'sample-session-1',
    projectId: 'sample-project-1',
    name: 'Fix the login redirect',
    status: 'running',
    lastActiveAt: '2026-01-01T12:00:00.000Z',
  },
  {
    id: 'sample-session-2',
    projectId: 'sample-project-1',
    name: 'Add dark mode',
    status: 'idle',
    lastActiveAt: '2026-01-01T09:30:00.000Z',
  },
  {
    id: 'sample-session-3',
    projectId: 'sample-project-2',
    name: 'Write the README',
    status: 'idle',
    lastActiveAt: '2025-12-31T17:15:00.000Z',
  },
]

const SAMPLE_MESSAGES: Record<string, CoreMessage[]> = {
  'sample-session-1': [
    {
      id: 'sample-message-1',
      role: 'user',
      content: 'The login page redirects to the wrong place after sign in.',
      timestamp: '2026-01-01T11:58:00.000Z',
    },
    {
      id: 'sample-message-2',
      role: 'assistant',
      content: 'The redirect target is read before the session is created. I will move it.',
      timestamp: '2026-01-01T12:00:00.000Z',
    },
  ],
}

/**
 * `ctx.workspace` rejects here rather than pretending to work.
 *
 * The host DOES implement this namespace (it landed 2026-08-05) — the older
 * version of this comment said otherwise for six days and was wrong. It still
 * rejects, for a narrower reason: workspace touches the user's real checkouts
 * behind a per-project runtime grant, native confirm dialogs on delete and run,
 * and single-flight limits. The dev shell can reproduce none of that, and a
 * plugin that looks finished in the shell and fails on install is worse than one
 * that fails immediately — the same trap `ctx.events` set when the SDK mocked it
 * as a live EventEmitter while the production path was dead.
 *
 * Kept identical to the test harness's stub in
 * packages/sdk/src/testing/index.ts — the two mocks must agree about the host.
 */
const WORKSPACE_NOT_FAKEABLE =
  'ctx.workspace is implemented by the Omniscio host, but the dev shell does not ' +
  'fake it: the capability is gated by a per-project runtime grant, native ' +
  'confirm dialogs, and single-flight limits the shell cannot reproduce, so a ' +
  'plugin that works here could still fail on install. Test it in a real Omniscio ' +
  'build.'

const PROCESS_NOT_FAKEABLE =
  'ctx.process is implemented by the Omniscio host, but the dev shell does not ' +
  'fake it: running a program is gated by the host and the real operating ' +
  'system, so a plugin that works here could still fail on install. Test it ' +
  'in a real Omniscio build.'

function processNotFakeable(): PluginContext['process'] {
  const reject = (): Promise<never> => Promise.reject(new Error(PROCESS_NOT_FAKEABLE))
  const unsubscribe = (): void => {}
  return {
    exec: reject,
    spawn: reject,
    kill: reject,
    write: reject,
    closeStdin: reject,
    onOutput: () => unsubscribe,
    onExit: () => unsubscribe
  }
}

function workspaceNotFakeable(): PluginContext['workspace'] {
  // One nullary thunk for all 18 methods — assignable to every signature, and
  // declares no parameter so `noUnusedParameters` stays satisfied.
  const reject = (): Promise<never> => Promise.reject(new Error(WORKSPACE_NOT_FAKEABLE))
  return {
    listProjects: reject,
    listWorktrees: reject,
    requestAccess: reject,
    resolve: reject,
    glob: reject,
    stat: reject,
    exists: reject,
    findInstructionFiles: reject,
    readFile: reject,
    readFiles: reject,
    writeFile: reject,
    writeFiles: reject,
    mkdir: reject,
    deleteFile: reject,
    run: reject,
    // The exec JOB path. Refused for the same reason as the rest, plus one of
    // its own: a fake job would have to invent a lifecycle (idle watchdog,
    // cursors, truncation) that is the entire thing worth testing.
    exec: reject,
    execStatus: reject,
    execResults: reject,
    execCancel: reject,
  }
}

/**
 * Build a placeholder object matching a generateStructured tool's inputSchema, so
 * the dev shell returns something the plugin can actually render. Only the top
 * level is walked — deeper nesting falls back to the same per-type placeholders.
 */
function mockToolInput(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = (schema['properties'] ?? {}) as Record<string, { type?: string }>
  const out: Record<string, unknown> = {}
  for (const [key, spec] of Object.entries(properties)) {
    switch (spec?.type) {
      case 'array':
        out[key] = [`[AI mock] ${key} 1`, `[AI mock] ${key} 2`]
        break
      case 'number':
      case 'integer':
        out[key] = 0
        break
      case 'boolean':
        out[key] = false
        break
      case 'object':
        out[key] = {}
        break
      default:
        out[key] = `[AI mock] ${key}`
    }
  }
  return out
}

export function createMockContext(opts: MockContextOptions): PluginContext {
  const eventBus = new EventEmitter()
  const prefix = `[plugin:${opts.pluginId}]`
  const shouldLog = opts.logToConsole ?? true
  const seededSettings = { ...(opts.settings ?? {}) }
  const sessionMessages = new Map<string, SessionMessage[]>()
  const sessionStatus = new Map<string, string>()
  const sessionMeta = new Map<string, { visible: boolean; locked: boolean; startedBy?: 'me' | 'agent' }>()
  const sessionCreateReplays = new Map<
    string,
    { expiresAt: number; result: Awaited<ReturnType<PluginContext['sessions']['create']>> }
  >()
  const sessionSendReplays = new Map<string, number>()
  const SESSION_REQUEST_DEDUP_MS = 10 * 60 * 1000
  let sessionCounter = 0

  // --- Persisted KV storage -------------------------------------------------
  // With a real `dataDir` the KV store is flushed to `<dataDir>/amc-dev-storage.json`
  // so a plugin's state survives a dev-shell restart, mirroring the host's
  // durable plugin_kv table. Without one it stays purely in-memory.
  const storageFile = opts.dataDir
    ? path.join(opts.dataDir, 'amc-dev-storage.json')
    : null
  const store = new Map<string, unknown>()
  const secretStore = new Map<string, string>()
  if (storageFile && fs.existsSync(storageFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(storageFile, 'utf-8')) as Record<string, unknown>
      for (const [k, v] of Object.entries(raw)) store.set(k, v)
    } catch (err) {
      if (shouldLog) console.warn(`${prefix} [storage] failed to load ${storageFile}:`, err)
    }
  }
  const flushStorage = (): void => {
    if (!storageFile) return
    fs.mkdirSync(path.dirname(storageFile), { recursive: true })
    fs.writeFileSync(storageFile, JSON.stringify(Object.fromEntries(store), null, 2))
  }

  // --- Faithful in-memory relational store ----------------------------------
  // Mirrors the host's per-collection tables: rows carry framework-managed
  // id/created_at/updated_at, query supports where/orderBy/limit/offset, and
  // reads/writes are cloned so held references can't corrupt the store.
  const collections = new Map<string, Map<string, PluginDbRow>>()
  type Collections = Map<string, Map<string, PluginDbRow>>
  const collectionIn = (target: Collections, name: string): Map<string, PluginDbRow> => {
    let col = target.get(name)
    if (!col) { col = new Map(); target.set(name, col) }
    return col
  }
  const collectionOf = (name: string): Map<string, PluginDbRow> => collectionIn(collections, name)
  const collectionsCopy = (): Collections =>
    new Map(
      [...collections.entries()].map(([name, rows]) => [
        name,
        new Map([...rows.entries()].map(([id, row]) => [id, clone(row)])),
      ]),
    )
  const matchesWhere = (row: Record<string, unknown>, where?: Record<string, unknown>): boolean => {
    if (!where) return true
    return Object.entries(where).every(([k, v]) => row[k] === v)
  }
  const insertRow = (target: Collections, col: string, data: Record<string, unknown>): PluginDbRow => {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const row: PluginDbRow = { ...clone(data), id, created_at: now, updated_at: now }
    collectionIn(target, col).set(id, row)
    if (shouldLog) console.log(`${prefix} [db] insert(${col})`, row)
    return clone(row)
  }
  const deleteRowsWhere = (target: Collections, col: string, where: Record<string, unknown>): number => {
    const rows = collectionIn(target, col)
    let removed = 0
    for (const [id, row] of [...rows.entries()]) {
      if (matchesWhere(row, where)) {
        rows.delete(id)
        removed += 1
      }
    }
    if (shouldLog) console.log(`${prefix} [db] deleteWhere(${col})`, where)
    return removed
  }
  const upsertRow = (
    targetCollections: Collections,
    col: string,
    conflictColumns: string[],
    data: Record<string, unknown>,
  ): PluginDbRow => {
    if (conflictColumns.length === 0) {
      throw new Error('db.upsert: requires at least one conflict column')
    }
    if (Object.keys(data).length === 0) {
      throw new Error('db.upsert: requires at least one column of data')
    }
    for (const key of conflictColumns) {
      if (!(key in data)) {
        throw new Error(`db.upsert: conflict column "${key}" must be present in the inserted data`)
      }
    }

    const target = collectionIn(targetCollections, col)
    const hit = [...target.entries()].find(([, row]) =>
      conflictColumns.every((key) => row[key] === data[key]),
    )
    if (hit) {
      const [id, existing] = hit
      const updated = { ...existing }
      for (const [key, value] of Object.entries(clone(data))) {
        if (conflictColumns.includes(key) || key === 'id' || key === 'created_at') continue
        updated[key] = value
      }
      updated.updated_at = new Date().toISOString()
      target.set(id, updated)
      if (shouldLog) console.log(`${prefix} [db] upsert(${col}) -> updated ${id}`)
      return clone(updated)
    }

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const row: PluginDbRow = { ...clone(data), id, created_at: now, updated_at: now }
    target.set(id, row)
    if (shouldLog) console.log(`${prefix} [db] upsert(${col}) -> inserted ${id}`)
    return clone(row)
  }

  // --- Sandboxed filesystem -------------------------------------------------
  // Mirrors the host's PluginFs: every path is relative to the plugin's data
  // directory and cannot escape it. With a `dataDir` reads/writes hit the real
  // filesystem under `<dataDir>/`, so a plugin's ctx.fs output survives a
  // dev-shell restart just like the host. Without one it stays purely in-memory
  // so fs still works in a throwaway dev session.
  const fsRoot = opts.dataDir ? path.resolve(opts.dataDir) : null
  const memFiles = new Map<string, Uint8Array>()
  const resolveInSandbox = (relativePath: string): string => {
    const full = path.resolve(fsRoot as string, relativePath)
    const rel = path.relative(fsRoot as string, full)
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`fs path escapes the plugin sandbox: ${relativePath}`)
    }
    return full
  }
  const realFs: PluginContext['fs'] = {
    readFile: async (rp, readOpts) => {
      const bytes = await fs.promises.readFile(resolveInSandbox(rp))
      return encodePluginFileRead(new Uint8Array(bytes), readOpts?.encoding)
    },
    writeFile: async (rp, content, writeOpts) => {
      const piece = decodePluginFileWrite(content, writeOpts?.encoding)
      const full = resolveInSandbox(rp)
      await fs.promises.mkdir(path.dirname(full), { recursive: true })
      if (writeOpts?.append === true) {
        let held = 0
        try {
          held = (await fs.promises.stat(full)).size
        } catch (err) {
          if ((err as { code?: string }).code !== 'ENOENT') throw err
        }
        if (held + piece.length > FS_FILE_MAX_BYTES) {
          throw new Error(
            `That file would be too large (limit ${FS_FILE_MAX_BYTES} bytes once all pieces are added).`,
          )
        }
        await fs.promises.appendFile(full, piece)
        return
      }
      await fs.promises.writeFile(full, piece)
    },
    exists: async (rp) => fs.existsSync(resolveInSandbox(rp)),
    listDir: async (rp) => {
      const full = resolveInSandbox(rp ?? '')
      if (!fs.existsSync(full)) return []
      return fs.promises.readdir(full)
    },
    deleteFile: async (rp) => {
      await fs.promises.rm(resolveInSandbox(rp), { force: true })
    },
  }
  const memFs: PluginContext['fs'] = {
    readFile: (rp, readOpts) => {
      const bytes = memFiles.get(rp)
      return bytes === undefined
        ? Promise.reject(new Error(`No such file: ${rp}`))
        : Promise.resolve(encodePluginFileRead(bytes, readOpts?.encoding))
    },
    writeFile: (rp, content, writeOpts) => {
      try {
        memFiles.set(rp, applyPluginFileWrite(memFiles.get(rp), content, writeOpts))
        return Promise.resolve()
      } catch (err) {
        return Promise.reject(err)
      }
    },
    exists: (rp) => Promise.resolve(memFiles.has(rp)),
    listDir: (rp) => Promise.resolve(listDirNames(memFiles.keys(), rp)),
    deleteFile: (rp) => { memFiles.delete(rp); return Promise.resolve() },
  }

  type MockAlertOpts = Omit<Parameters<PluginContext['inbox']['postAlert']>[0], 'acknowledge'>
  type MockAlertAck = Awaited<ReturnType<PluginContext['inbox']['postAlert']>>
  function postAlert(alertOpts: MockAlertOpts): Promise<void>
  function postAlert(alertOpts: MockAlertOpts & { acknowledge: true }): Promise<MockAlertAck>
  function postAlert(alertOpts: MockAlertOpts): Promise<MockAlertAck | void> {
    if (shouldLog) console.log(`${prefix} [inbox] postAlert: ${alertOpts.title}`)
    return Promise.resolve({ stored: true, created: true })
  }

  return {
    pluginId: opts.pluginId,
    pluginVersion: opts.pluginVersion,
    dataDir: opts.dataDir ?? `/tmp/amc-dev-shell/${opts.pluginId}`,

    storage: {
      get: (key) => Promise.resolve(store.get(key)),
      set: (key, value) => { store.set(key, value); flushStorage(); return Promise.resolve() },
      delete: (key) => { store.delete(key); flushStorage(); return Promise.resolve() },
      list: (pfx) => {
        const items = [...store.entries()]
          .filter(([k]) => !pfx || k.startsWith(pfx))
          .map(([key, value]) => ({ key, value }))
        return Promise.resolve(items)
      },
    },

    // In-memory only, and a SEPARATE map from `store`: the real host keeps secrets in
    // their own keychain-backed table, so nothing a dev-shell run writes here should
    // ever land in the storage file `flushStorage()` persists.
    secrets: {
      get: (key) => Promise.resolve(secretStore.get(key) ?? null),
      set: (key, value) => { secretStore.set(key, value); return Promise.resolve() },
      delete: (key) => { secretStore.delete(key); return Promise.resolve() },
      list: () => Promise.resolve([...secretStore.keys()].sort()),
    },

    db: {
      insert: (col, data) => Promise.resolve(insertRow(collections, col, data)),
      writeBatch: (steps: PluginDbWriteStep[]) => {
        if (!Array.isArray(steps) || steps.length < 1 || steps.length > 500) {
          return Promise.reject(new Error('writeBatch takes 1 to 500 steps'))
        }
        const working = collectionsCopy()
        const changes: number[] = []
        try {
          for (const step of steps) {
            if (step.op === 'insert') {
              insertRow(working, step.collection, step.data)
              changes.push(1)
              continue
            }
            if (step.op === 'upsert') {
              upsertRow(working, step.collection, step.conflictColumns, step.data)
              changes.push(1)
              continue
            }
            if (step.op === 'deleteWhere') {
              changes.push(deleteRowsWhere(working, step.collection, step.where))
              continue
            }
            return Promise.reject(new Error('writeBatch step has an unknown op'))
          }
        } catch (error) {
          return Promise.reject(error)
        }
        collections.clear()
        for (const [name, rows] of working) collections.set(name, rows)
        if (shouldLog) console.log(`${prefix} [db] writeBatch(${steps.length})`, changes)
        return Promise.resolve(changes)
      },
      query: (col, options?: QueryOptions) => {
        let rows = [...collectionOf(col).values()].filter((r) => matchesWhere(r, options?.where))
        if (options?.orderBy) {
          const entry = Object.entries(options.orderBy)[0]
          if (entry) {
            const [key, direction] = entry
            const dir = direction === 'desc' ? -1 : 1
            rows = [...rows].sort((a, b) => {
              const av = a[key]
              const bv = b[key]
              if (av === bv) return 0
              return ((av as number | string) < (bv as number | string) ? -1 : 1) * dir
            })
          }
        }
        // One page, the way Omniscio returns it: 100 rows unless the query sets a limit.
        const { offset, limit } = hostQueryPage(options)
        const sliced = rows.slice(offset, offset + limit)
        if (shouldLog) console.log(`${prefix} [db] query(${col}) -> ${sliced.length} rows`)
        return Promise.resolve(sliced.map(clone))
      },
      getById: (col, id) => {
        const row = collectionOf(col).get(id)
        if (shouldLog) console.log(`${prefix} [db] getById(${col}, ${id}) -> ${row ? 'hit' : 'null'}`)
        return Promise.resolve(row ? clone(row) : null)
      },
      update: (col, id, fields) => {
        const existing = collectionOf(col).get(id)
        if (!existing) {
          return Promise.reject(new Error(`db.update: no row "${id}" in collection "${col}"`))
        }
        const updated: PluginDbRow = {
          ...existing,
          ...clone(fields),
          id,
          updated_at: new Date().toISOString()
        }
        collectionOf(col).set(id, updated)
        if (shouldLog) console.log(`${prefix} [db] update(${col}, ${id})`, fields)
        return Promise.resolve(clone(updated))
      },
      updateIf: (col, id, expect, fields) => {
        if (Object.keys(expect).length === 0) {
          return Promise.reject(new Error('db.updateIf: expect needs at least one column'))
        }
        const existing = collectionOf(col).get(id)
        if (!existing) return Promise.resolve({ updated: false, row: null })
        const holds = Object.entries(expect).every(
          ([column, value]) => (existing[column] ?? null) === value
        )
        if (!holds) return Promise.resolve({ updated: false, row: clone(existing) })
        const updated: PluginDbRow = {
          ...existing,
          ...clone(fields),
          id,
          updated_at: new Date().toISOString()
        }
        collectionOf(col).set(id, updated)
        if (shouldLog) console.log(`${prefix} [db] updateIf(${col}, ${id})`, fields)
        return Promise.resolve({ updated: true, row: clone(updated) })
      },
      delete: (col, id) => {
        collectionOf(col).delete(id)
        if (shouldLog) console.log(`${prefix} [db] delete(${col}, ${id})`)
        return Promise.resolve()
      },
      deleteWhere: (col, where) => {
        deleteRowsWhere(collections, col, where)
        return Promise.resolve()
      },
      // Mirrors the host's `ON CONFLICT (tuple) DO UPDATE`: on a collision the row keeps
      // its id + created_at and every supplied column except the tuple is refreshed. The
      // three rejections match the host's, so a write that throws in production also
      // throws here rather than passing in the dev shell and failing once installed.
      //
      // NOT modelled — this store has no manifest and no SQL: the host additionally
      // requires the conflict tuple to be backed by a `uniqueIndexes` declaration and
      // errors when it is not, and rejects unsafe SQL identifiers. A write that works
      // in the dev shell can still fail on a real host for either reason.
      upsert: (col, conflictColumns, data) => {
        try {
          return Promise.resolve(upsertRow(collections, col, conflictColumns, data))
        } catch (error) {
          return Promise.reject(error)
        }
      },
      // The host throws ("no such table") for a collection the manifest never declared,
      // where this returns 0 — collections here are created by first write. Same caveat
      // as `query` on an unknown collection, which has always returned [] not thrown.
      count: (col) => Promise.resolve(collectionOf(col).size),
      // A Map has no SQLite pages, so this always reports the host's DEGRADED
      // `payload-estimate` method rather than faking `dbstat`, and only enumerates
      // collections that have been written to (the host lists every DECLARED one,
      // `rows: 0` included). Unlike the SDK test harness this is not seedable: the dev
      // shell is a live runner reporting what it can actually measure, where the harness
      // exists to let a test drive both branches.
      stats: () => {
        const perCollection = [...collections.entries()]
          .map(([name, rows]) => ({
            name,
            rows: rows.size,
            bytes: estimatePayloadBytes([...rows.values()]),
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
        return Promise.resolve({
          method: 'payload-estimate' as const,
          totalRows: perCollection.reduce((total, c) => total + c.rows, 0),
          totalBytes: perCollection.reduce((total, c) => total + c.bytes, 0),
          collections: perCollection,
          kvBytes: estimatePayloadBytes([...store.entries()]),
          secretsBytes: estimatePayloadBytes([...secretStore.entries()]),
        })
      },
    },

    settings: {
      getAll: () => Promise.resolve(clone(seededSettings)),
      get: (key) => Promise.resolve(clone(seededSettings[key])),
      set: (key, value) => {
        seededSettings[key] = clone(value)
        return Promise.resolve()
      },
    },

    log: {
      info: (msg, ...args) => { if (shouldLog) console.log(`${prefix} [info]`, msg, ...args) },
      warn: (msg, ...args) => { if (shouldLog) console.warn(`${prefix} [warn]`, msg, ...args) },
      error: (msg, ...args) => { if (shouldLog) console.error(`${prefix} [error]`, msg, ...args) },
      debug: (msg, ...args) => { if (shouldLog) console.debug(`${prefix} [debug]`, msg, ...args) },
    },

    // `on` returns NOTHING, matching the host: its backend `ctx.events.on` has
    // no return statement and the worker protocol has no unsubscribe message,
    // so a subscription lives until the worker exits. Handing back an `off()`
    // here would let a plugin clean up in the shell and crash in Omniscio.
    events: {
      emit: (channel, data) => {
        eventBus.emit(channel, data)
        return Promise.resolve()
      },
      on: (channel, handler) => {
        eventBus.on(channel, handler)
      },
    },

    sessions: {
      create: (createOpts) => {
        try {
          const parsed = parseMockSessionCreateOptions(createOpts)
          const replayKey =
            parsed.clientRequestId === undefined
              ? null
              : `${opts.pluginId}:cr:${parsed.clientRequestId}`
          if (replayKey !== null) {
            const cached = sessionCreateReplays.get(replayKey)
            if (cached !== undefined && cached.expiresAt > Date.now()) {
              return Promise.resolve({ ...cached.result })
            }
            if (cached !== undefined) sessionCreateReplays.delete(replayKey)
          }
          const sessionId = `mock-session-${++sessionCounter}`
          if (shouldLog) console.log(`${prefix} [sessions] create -> ${sessionId}`)
          sessionMessages.set(sessionId, [])
          sessionStatus.set(sessionId, 'running')
          sessionMeta.set(sessionId, {
            visible: parsed.visible,
            locked: parsed.locked,
            startedBy: parsed.startedBy,
          })
          const result = {
            sessionId,
            ...(parsed.locked ? { locked: true as const } : {}),
            ...(parsed.startedBy === 'agent' ? { startedBy: 'agent' as const } : {}),
          }
          if (replayKey !== null) {
            sessionCreateReplays.set(replayKey, {
              expiresAt: Date.now() + SESSION_REQUEST_DEDUP_MS,
              result,
            })
          }
          return Promise.resolve({ ...result })
        } catch (err) {
          return Promise.reject(err)
        }
      },
      sendMessage: (sid, text, _options, clientRequestId) => {
        try {
          const requestId = parseMockClientRequestId(clientRequestId, 'sendMessage')
          if (!sessionStatus.has(sid)) {
            return Promise.reject(new Error(`Session not found: ${sid}`))
          }
          if (requestId !== undefined) {
            const key = `${opts.pluginId}:${sid}:cr:${requestId}`
            const expiresAt = sessionSendReplays.get(key)
            if (expiresAt !== undefined && expiresAt > Date.now()) return Promise.resolve()
            if (expiresAt !== undefined) sessionSendReplays.delete(key)
          }
          if (shouldLog) console.log(`${prefix} [sessions] sendMessage(${sid}): ${text.slice(0, 80)}...`)
          const messages = sessionMessages.get(sid) ?? []
          messages.push(createMockSessionMessage('mock-message', messages.length + 1, text))
          if (requestId !== undefined) {
            sessionSendReplays.set(
              `${opts.pluginId}:${sid}:cr:${requestId}`,
              Date.now() + SESSION_REQUEST_DEDUP_MS,
            )
          }
          return Promise.resolve()
        } catch (err) {
          return Promise.reject(err)
        }
      },
      getStatus: ((sid: string, opts?: { detail?: boolean }) => {
        const status = sessionStatus.get(sid)
        if (status === undefined) return Promise.reject(new Error(`Session not found: ${sid}`))
        return Promise.resolve(opts?.detail === true ? { status, pendingAction: null, recoveryTerminal: false } : status)
      }) as PluginContext['sessions']['getStatus'],
      getStatuses: (ids) => {
        const statuses: Record<string, string> = {}
        for (const id of ids) {
          const status = sessionStatus.get(id)
          if (status !== undefined) statuses[id] = status
        }
        return Promise.resolve(statuses)
      },
      getUsage: (sid) =>
        sessionStatus.has(sid)
          ? Promise.resolve({ ok: true, kind: 'unknown', sessionId: sid, cumulativeUSD: null })
          : Promise.reject(new Error(`Session not found: ${sid}`)),
      getDailyBudget: () =>
        Promise.resolve({
          ok: true,
          advisory: true,
          limit: 20,
          used: 0,
          reserved: 0,
          remaining: 20,
          nextFreeAt: null,
          nextFreeReason: null
        }),
      getMessages: (sid, pagingOpts) => {
        if (!sessionStatus.has(sid)) {
          return Promise.reject(new Error(`Session not found: ${sid}`))
        }
        try {
          return Promise.resolve(pageSessionMessages(sessionMessages.get(sid) ?? [], pagingOpts))
        } catch (err) {
          return Promise.reject(err)
        }
      },
      stop: (sid) => {
        if (!sessionStatus.has(sid)) {
          return Promise.reject(new Error(`Session not found: ${sid}`))
        }
        if (shouldLog) console.log(`${prefix} [sessions] stop(${sid})`)
        sessionStatus.set(sid, 'ended')
        return Promise.resolve()
      },
      archive: (sid) => {
        if (!sessionStatus.has(sid)) {
          return Promise.reject(new Error(`Session not found: ${sid}`))
        }
        if (shouldLog) console.log(`${prefix} [sessions] archive(${sid})`)
        sessionStatus.set(sid, 'archived')
        return Promise.resolve()
      },
      delete: (sid) => {
        if (shouldLog) console.log(`${prefix} [sessions] delete(${sid})`)
        if (!sessionStatus.has(sid)) {
          return Promise.reject(new Error(`Session not found: ${sid}`))
        }
        if (sessionMeta.get(sid)?.visible === true) {
          return Promise.reject(
            new Error(
              `Session ${sid} does not belong to plugin "${opts.pluginId}" as a hidden plugin session, so it cannot be deleted. Archive it instead.`,
            ),
          )
        }
        sessionStatus.delete(sid)
        sessionMessages.delete(sid)
        sessionMeta.delete(sid)
        return Promise.resolve()
      },
      reveal: (sid) => {
        if (shouldLog) console.log(`${prefix} [sessions] reveal(${sid})`)
        if (!sessionStatus.has(sid)) {
          return Promise.reject(new Error(`Session not found: ${sid}`))
        }
        const meta = sessionMeta.get(sid)
        if (meta !== undefined) meta.visible = true
        return Promise.resolve<PluginSessionRevealResult>({ outcome: 'navigated' })
      },
      linkPullRequest: (sid, input) => {
        if (shouldLog) console.log(`${prefix} [sessions] linkPullRequest(${sid}): ${input.url}`)
        // The host refuses an unknown session before it ever looks at the URL.
        if (!sessionStatus.has(sid)) {
          return Promise.reject(new Error(`Session not found: ${sid}`))
        }
        const built = createMockPullRequestLink(sid, input)
        if (!built) return Promise.resolve({ linked: false as const, reason: 'bad-url' as const })
        // Log-and-answer only: the dev shell holds no pull-request store, so a
        // re-link answers the fields this call sent rather than merging with an
        // earlier one. The testing harness keeps the store and merges.
        return Promise.resolve({ linked: true as const, link: built.link })
      },
      onStatusChange: () => () => {},
      fanout: (fanoutOpts) => {
        const launched = fanoutOpts.targets.map((target) => {
          const sessionId = `mock-session-${++sessionCounter}`
          sessionMessages.set(sessionId, [])
          sessionStatus.set(sessionId, 'running')
          sessionMeta.set(sessionId, { visible: true, locked: false })
          if (shouldLog) console.log(`${prefix} [sessions] fanout -> ${sessionId}`)
          return {
            sessionId,
            projectId: target.projectId,
            provider: target.provider ?? 'claude',
            model: target.model ?? null
          }
        })
        return Promise.resolve({
          launched,
          queued: [],
          skipped: [],
          ...(fanoutOpts.swarm === true ? { swarmBoard: `mock-swarm-${sessionCounter}` } : {})
        })
      },
    },

    ai: {
      generateMessage: (_sys, user) => Promise.resolve(`[AI mock] Response to: ${user.slice(0, 100)}`),
      generateTextViaSubscription: (_sys, user) =>
        Promise.resolve(`[AI mock] Plan response to: ${user.slice(0, 100)}`),
      generateTitle: (text) => Promise.resolve(`[AI mock] Title: ${text.slice(0, 50)}`),
      isConfigured: () => Promise.resolve(true),
      hasOpenAiKey: () => Promise.resolve(true),
      askOpenAiWebSearch: ({ question, model }) =>
        Promise.resolve({
          provider: 'openai',
          model: model ?? 'dev-shell',
          question,
          answerText: `[AI mock] Web search answer to: ${question.slice(0, 100)}`,
          citations: [],
          checkedAt: new Date(0).toISOString()
        }),
      listEngines: () =>
        Promise.resolve({
          version: 0,
          defaults: {
            session: { provider: 'dev-shell', model: null, label: 'Dev shell' },
            writing: { provider: 'dev-shell', model: null, label: 'Dev shell' }
          },
          engines: []
        }),
      getImageSpend: () =>
        Promise.resolve({ ok: true, todayUsd: 0, monthUsd: 0, dailyLimitUsd: 2 }),
      // Shape the mock from the tool's own inputSchema rather than returning {} —
      // a plugin that renders `tldr` and `bullets` gets something to render in
      // `omniscio-plugin dev` instead of a screen of undefined.
      generateStructured: (opts) => {
        if (shouldLog) console.log(`${prefix} [ai] generateStructured(${opts.tool.name})`)
        return Promise.resolve(mockToolInput(opts.tool.inputSchema))
      },
      availability: ((ask?: { model: string }) =>
        Promise.resolve(
          ask
            ? ({
                route: 'api-key',
                model: ask.model,
                seatId: '0000000000000000',
                pricing: { inUsdPerMTok: 0, outUsdPerMTok: 0 },
                policy: {
                  servedAs: [ask.model],
                  retainsPrompts: true,
                  serverTools: [],
                  localAccess: false,
                  source: 'https://example.invalid/dev-shell-retention-terms'
                }
              } satisfies Awaited<ReturnType<PluginContext['ai']['availability']>>)
            : {
                route: 'api-key',
                model: 'dev-shell',
                pricing: { inUsdPerMTok: 0, outUsdPerMTok: 0 },
                billed: true,
                limits: { maxConcurrent: 1, maxRowsPerRun: null }
              }
        )) as PluginContext['ai']['availability'],
      usage: () =>
        Promise.resolve({
          month: new Date().toISOString().slice(0, 7),
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          billedTo: 'api-key',
          monthlyCapUsd: null
        }),
      completeText: (request) =>
        Promise.resolve({
          ok: true,
          text: `[AI mock] Response to: ${request.prompt.slice(0, 100)}`,
          route: request.expectRoute ?? 'api-key',
          model: 'dev-shell',
          inTokens: 0,
          outTokens: 0,
          tokensEstimated: true,
          truncated: false
        }),
    },

    fs: fsRoot ? realFs : memFs,

    http: {
      fetch: createPluginHttpFetch((url, init) => globalThis.fetch(url, init)),
    },

    // Async on the host — every cron method crosses an RPC. `isRegistered`
    // especially: typed as a bare boolean it returned a Promise, so every
    // `if (ctx.cron.isRegistered(id))` guard was unconditionally true.
    cron: {
      register: (id, schedule, _handler) => {
        if (shouldLog) console.log(`${prefix} [cron] register(${id}, ${schedule})`)
        return Promise.resolve()
      },
      unregister: (id) => {
        if (shouldLog) console.log(`${prefix} [cron] unregister(${id})`)
        return Promise.resolve()
      },
      isRegistered: () => Promise.resolve(false),
    },

    cli: {
      handle: (p, _handler) => {
        if (shouldLog) console.log(`${prefix} [cli] handle(${p})`)
      },
      removeHandler: (p) => {
        if (shouldLog) console.log(`${prefix} [cli] removeHandler(${p})`)
      },
    },

    sidebar: {
      setBadge: (count) => {
        opts.preview?.setBadge(count)
        if (shouldLog) console.log(`${prefix} [sidebar] setBadge(${count})`)
      },
      setItems: (items) => {
        opts.preview?.setRows(items)
        if (shouldLog) console.log(`${prefix} [sidebar] setItems(${items.length} items)`)
      },
    },

    widget: {
      set: (spec, selector) =>
        new Promise<void>((resolve) => {
          opts.preview?.setWidget(spec, selector)
          if (shouldLog) console.log(`${prefix} [widget] set(${selector?.widgetId ?? 'default'})`)
          resolve()
        }),
      clear: (selector) =>
        new Promise<void>((resolve) => {
          opts.preview?.clearWidget(selector)
          if (shouldLog) console.log(`${prefix} [widget] clear(${selector?.widgetId ?? 'all'})`)
          resolve()
        }),
    },

    media: {
      sendKey: (key) => {
        if (shouldLog) console.log(`${prefix} [media] sendKey(${key})`)
        return Promise.resolve({ ok: true })
      },
      nowPlaying: () => Promise.resolve({ supported: true, session: null, like: 'unavailable', updatedAt: 0 }),
      like: () => Promise.resolve({ ok: false, reason: 'unavailable' }),
    },

    agentTools: {
      status: () => {
        if (shouldLog) console.log(`${prefix} [agentTools] status`)
        return Promise.resolve([])
      },
      retry: () => {
        if (shouldLog) console.log(`${prefix} [agentTools] retry`)
        return Promise.resolve()
      },
    },

    print: {
      listPrinters: () => {
        if (shouldLog) console.log(`${prefix} [print] listPrinters`)
        return Promise.resolve({ ok: true, printers: [] })
      },
      labelImage: (job) => {
        if (shouldLog) console.log(`${prefix} [print] labelImage(${job.printer}, ${job.copies})`)
        return Promise.resolve({ ok: true, status: 'spooled', printer: job.printer, copies: job.copies })
      },
      raw: (job) => {
        if (shouldLog) console.log(`${prefix} [print] raw(${job.printer})`)
        return Promise.resolve({
          ok: true,
          status: 'spooled',
          printer: job.printer,
          bytes: Math.ceil((job.zplBase64.length * 3) / 4)
        })
      },
    },

    appCloner: {
      openSignIn: (studyId, url) => {
        if (shouldLog) console.log(`${prefix} [appCloner] openSignIn(${studyId}, ${url})`)
        return Promise.resolve({ ok: true })
      },
      finishSignIn: (studyId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] finishSignIn(${studyId})`)
        return Promise.resolve({ url: '' })
      },
      startStudy: (config) => {
        if (shouldLog) console.log(`${prefix} [appCloner] startStudy(${config.studyId}, ${config.workers})`)
        return Promise.resolve(appClonerStatus(config.studyId, config.workers))
      },
      stopStudy: (studyId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] stopStudy(${studyId})`)
        return Promise.resolve(appClonerStatus(studyId, 0))
      },
      deleteStudy: (studyId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] deleteStudy(${studyId})`)
        return Promise.resolve()
      },
      snapshot: (studyId, worker) => {
        if (shouldLog) console.log(`${prefix} [appCloner] snapshot(${studyId}, ${worker})`)
        return Promise.resolve({})
      },
      navigate: (studyId, worker, url) => {
        if (shouldLog) console.log(`${prefix} [appCloner] navigate(${studyId}, ${worker}, ${url})`)
        return Promise.resolve({})
      },
      act: (studyId, action) => {
        if (shouldLog) console.log(`${prefix} [appCloner] act(${studyId}, ${action.controlRef})`)
        return Promise.resolve({})
      },
      extractInventory: (studyId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] extractInventory(${studyId})`)
        return Promise.resolve({})
      },
      coverage: (studyId, seenTemplateIds, seenCalls) => {
        if (shouldLog)
          console.log(
            `${prefix} [appCloner] coverage(${studyId}, ${seenTemplateIds.length}, ${seenCalls.length})`
          )
        return Promise.resolve({})
      },
      journal: (studyId, sinceSeq) => {
        if (shouldLog) console.log(`${prefix} [appCloner] journal(${studyId}, ${sinceSeq})`)
        return Promise.resolve([])
      },
      undo: (studyId, journalId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] undo(${studyId}, ${journalId})`)
        return Promise.resolve({})
      },
      probeErrors: (studyId, worker, serverCall) => {
        if (shouldLog) console.log(`${prefix} [appCloner] probeErrors(${studyId}, ${worker}, ${serverCall})`)
        return Promise.resolve([])
      },
      status: (studyId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] status(${studyId})`)
        return Promise.resolve(appClonerStatus(studyId, 0))
      },
      screenshot: (studyId, captureId) => {
        if (shouldLog) console.log(`${prefix} [appCloner] screenshot(${studyId}, ${captureId})`)
        return Promise.resolve(null)
      },
    },

    channels: createMockChannels({
      onCall: (method, args) => {
        if (shouldLog) console.log(`${prefix} [channels] ${method}`, ...args)
      },
    }),

    toast: {
      show: (toastOpts) => {
        if (shouldLog) console.log(`${prefix} [toast] ${toastOpts.type}: ${toastOpts.message}`)
      },
      notify: (notifyOpts) => {
        if (shouldLog) console.log(`${prefix} [notify] ${notifyOpts.title}: ${notifyOpts.body}`)
      },
    },

    inbox: {
      postAlert,
      setItems: (items) => {
        if (shouldLog) console.log(`${prefix} [inbox] setItems(${items.length} items)`)
        return Promise.resolve()
      },
      resolveAlert: (alertOpts) => {
        if (shouldLog) console.log(`${prefix} [inbox] resolveAlert: ${alertOpts.dedupKey}`)
        return Promise.resolve({ resolved: true })
      },
      onDismiss: () => () => {},
      listMine: () => {
        if (shouldLog) console.log(`${prefix} [inbox] listMine`)
        return Promise.resolve({ items: [], truncated: false })
      },
    },

    auth: {
      getUser: () => Promise.resolve(null),
      getGoogleIdToken: () => Promise.resolve(null),
      getWorkerToken: () => Promise.resolve({ ok: false, reason: 'signed-out' }),
      isAuthenticated: () => Promise.resolve(false),
      onAuthStateChange: () => () => {},
      requestSignIn: () => Promise.resolve({ success: false }),
      getSession: () => Promise.resolve(null),
    },

    // Mirrors the host's real contract: a discriminated `start` result, a bare
    // id for `stop`, and `get` instead of the getShareUrl/delete pair the host
    // has never had (the share token and the files are redacted by design).
    recording: {
      start: () =>
        Promise.resolve({ ok: true as const, recordingId: `mock-recording-${Date.now()}` }),
      stop: () => Promise.resolve({ ok: true }),
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
    },

    // NOTE: no `tts`, `sessionHistory` or `firebase` here. All three are
    // webview-only — the host builds no backend ctx entry for them, so a plugin
    // that worked against these mocks hit `undefined` in production. `spend`
    // below still mirrors the host's real posture rather than a friendly stub.
    spend: {
      getBreakdown: () => {
        // A window's real out-of-pocket is `outOfPocket + codingOutOfPocket`;
        // the second term is a separate field, never folded into the first.
        const zeroWindow = {
          codingValue: 0,
          backgroundTotal: 0,
          outOfPocket: 0,
          codingOutOfPocket: 0,
        }
        return Promise.resolve({
          // Epoch, matching createTestContext's emptySpendBreakdown. A wall-clock
          // timestamp made the dev shell and the test harness disagree about the same
          // host, and made a plugin's own snapshot tests non-deterministic.
          generatedAt: new Date(0).toISOString(),
          windows: {
            yesterday: { ...zeroWindow },
            week: { ...zeroWindow },
            month: { ...zeroWindow },
          },
          codingEngines: [],
          backgroundFeatures: [],
          notableCharges: [],
        })
      },
      reportLiveVoiceUsage: () => Promise.resolve(),
    },

    // Log-and-answer, so a plugin's panel shows the request it actually made. The
    // answer carries no totals because the dev shell has no server to ask.
    marketing: {
      getReport: (request) => {
        const asked = { report: request.report, windowDays: request.windowDays, period: request.period }
        if (shouldLog) console.log(`${prefix} [marketing] getReport`, asked)
        return Promise.resolve({
          ...asked,
          window: null,
          comparable: false,
          generatedAt: new Date(0).toISOString(),
          data: {},
        })
      },
      getDrip: (request) => {
        const windowDays = request?.windowDays ?? 28
        const generatedAt = new Date(0).toISOString()
        if (shouldLog) console.log(`${prefix} [marketing] getDrip`, { windowDays })
        return Promise.resolve({
          generatedAt,
          windowDays,
          switch: {
            enabled: false,
            dailySendCap: 50,
            launchAt: null,
            updatedAt: null,
            disabledReason: null,
            flows: { visitorNurture: false, firstWin: false, winBack: false },
          },
          flows: [],
          report: {
            report: 'email-marketing',
            windowDays,
            period: 'current' as const,
            window: null,
            comparable: false,
            generatedAt,
            data: {},
          },
        })
      },
      setDrip: (request) => {
        if (shouldLog) console.log(`${prefix} [marketing] setDrip`, { enabled: request.enabled })
        return Promise.resolve({
          generatedAt: new Date(0).toISOString(),
          switch: {
            enabled: request.enabled,
            dailySendCap: 50,
            launchAt: null,
            updatedAt: null,
            disabledReason: null,
            flows: { visitorNurture: false, firstWin: false, winBack: false },
          },
          flows: [],
        })
      },
    },

    // The dev shell has no browser, so it echoes the address back with an empty page. The real
    // host refuses any site id it does not list and reads the page signed out.
    publicPage: {
      read: (request) => {
        if (shouldLog) console.log(`${prefix} [publicPage] read`, { site: request.site, url: request.url })
        return Promise.resolve({ finalUrl: request.url, status: 200, html: '<html></html>' })
      },
    },

    listingFill: {
      preview: (request) => {
        if (shouldLog) console.log(`${prefix} [listingFill] preview`, { url: request.url })
        const target = new URL(request.url)
        return Promise.resolve({
          ok: true as const,
          previewId: 'mock-preview',
          finalUrl: request.url,
          origin: target.origin,
          path: `${target.pathname}${target.search}`,
          fields: [],
          risks: []
        })
      },
      requestConsent: (request) => {
        if (shouldLog) console.log(`${prefix} [listingFill] requestConsent`, { previewId: request.previewId })
        return Promise.resolve({
          ok: true as const,
          consent: `mock-consent:${request.previewId}`,
          expiresAt: new Date(Date.now() + 120000).toISOString()
        })
      },
      fill: (request) => {
        if (shouldLog) console.log(`${prefix} [listingFill] fill`, { previewId: request.previewId })
        return Promise.resolve({ ok: true as const, filled: request.fields.length })
      },
    },

    // Read-only sample data. Like the host, an unknown id is `null` / `[]`, not an error.
    core: {
      sessions: {
        list: (filter) =>
          Promise.resolve(
            clone(SAMPLE_SESSIONS.filter((s) => !filter?.projectId || s.projectId === filter.projectId))
          ),
        get: (sessionId) =>
          Promise.resolve(clone(SAMPLE_SESSIONS.find((s) => s.id === sessionId) ?? null)),
      },
      projects: {
        list: () => Promise.resolve(clone(SAMPLE_PROJECTS)),
        get: (projectId) =>
          Promise.resolve(clone(SAMPLE_PROJECTS.find((p) => p.id === projectId) ?? null)),
      },
      messages: {
        list: (sessionId, window) =>
          Promise.resolve(clone(coreMessagesPage(SAMPLE_MESSAGES[sessionId] ?? [], window))),
      },
    },

    workspace: workspaceNotFakeable(),
    process: processNotFakeable(),
  }
}
