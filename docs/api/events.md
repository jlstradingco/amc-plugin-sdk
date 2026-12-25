# Events

Pub/sub messaging across your whole plugin. Emit on a channel and every subscriber of your plugin hears it -- in your backend, in your UI, or both.

<ApiGate namespace="events" />

::: tip One bus, two surfaces
An `emit` fans out to **both** halves of your plugin: your backend worker's `ctx.events.on` handlers and your webview's `Omniscio.events.on` subscribers. Delivery is self-inclusive, like any pub/sub -- the surface that emitted also receives, if it subscribed to that channel.

The flip side: re-emitting from inside your own handler for that channel will loop. The host does not guard against it, so that one is yours to avoid.
:::

## Backend Methods

### `emit(channel: string, data: unknown): Promise<void>`

Emit an event on a named channel. It reaches every subscriber of your plugin on both surfaces, including the backend itself.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `channel` | `string` | The event channel name |
| `data` | `unknown` | The event payload (must be JSON-serializable) |

**Returns:** `Promise<void>`

**Example:**

```typescript
// Tell the UI a task finished, so it can update without polling
await ctx.events.emit('task:complete', {
  taskId: 'abc-123',
  result: 'success',
  duration: 4500,
})

// A bare progress signal
await ctx.events.emit('sync:started', { source: 'cron' })
```

---

### `on(channel: string, handler: (data: unknown) => void): void`

Subscribe to a channel. The handler fires for events emitted anywhere in your plugin -- elsewhere in the backend, or from your UI via `Omniscio.events.emit`.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `channel` | `string` | The event channel name to listen on |
| `handler` | `(data: unknown) => void` | Callback invoked when an event is emitted on the channel |

**Returns:** `void`. There is **no unsubscribe on this surface** -- see below.

**Example:**

```typescript
// Act on a request from the UI
ctx.events.on('task:cancel', (data) => {
  const { taskId } = data as { taskId: string }
  ctx.log.info(`UI asked to cancel ${taskId}`)
  cancelTask(taskId)
})
```

::: danger There is no backend unsubscribe
The host's `ctx.events.on` returns nothing (`void`). The worker protocol has no unsubscribe
message, and the handler set is append-only -- so a subscription lives until the worker exits.
Both the mock context and the test harness return nothing too, so the compiler catches `off()`
instead of letting it throw at runtime.

If you need to detach a handler, gate inside it -- hold your own flag or `Set` and return
early. Do not build teardown into `onDisable` expecting it to work.
:::

## Frontend Methods

`Omniscio.events` is the same bus as the backend half, typed as `BridgeEvents`. A channel means the same thing on either side, while the UI adds subscription teardown and readiness that the backend has no use for.

### `emit(channel: string, data: unknown): Promise<void>`

Emit on a channel. It reaches your backend worker's `ctx.events.on` handlers and your own webview subscribers.

It resolves once Omniscio accepts the bridge call. It does not tell you whether anyone was listening. A call whose arguments break a rule rejects the returned promise: an empty channel name or one over 200 characters, a payload over 1 MiB, a payload nested deeper than 32 levels, or a value that cannot be serialized as JSON. The bridge's stable error `code` is `VALIDATION_FAILED` when the host refuses the arguments. No permission is required, so a permission is never why an emit rejects.

```typescript
async function emitEvents() {
  await window.Omniscio.events.emit('sync:request', null)
  await window.Omniscio.events.emit('task:cancel', { taskId: 'abc-123' })
}
```

### `on(channel: string, handler: (data: unknown) => void): BridgeEventSubscription`

Subscribe to a channel. Call the returned function to stop. Unlike the backend half, the UI's `on` does return a working unsubscribe. Its `ready` promise resolves only after Omniscio has acknowledged the subscription, so await it before emitting an event that the new listener must receive.

```typescript
async function listenForSync() {
  const unsubscribe = window.Omniscio.events.on('sync:complete', (data) => {
    const { count } = data as { count: number }
    showToast(`Synced ${count} records`)
  })

  await unsubscribe.ready
  unsubscribe()
}
```

### `onSessionStatus(callback: (event: unknown) => void): () => void`

Subscribe to session status changes. Call the returned function to stop.

::: danger Two things this does NOT do
**It is not scoped to your plugin.** The host broadcasts *every* session's status change to
*every* open subscriber, including the user's own sessions and other plugins'. There is no
ownership filter and no permission gate. Filter on `sessionId` yourself against sessions you
created.

**It only fires in an overlay window.** The host sends this channel solely to plugin overlay
windows. The method exists in an in-panel webview because both share a preload, but nothing
delivers the channel there, so a subscription from a panel is **silently never called**. For a
panel, poll `Omniscio.session.getStatus()` instead.
:::

```typescript
const unsubscribe = window.Omniscio.events.onSessionStatus((event) => {
  const { sessionId, status } = event as { sessionId: string; status: string }
  if (sessionId !== mySessionId) return
  console.log('My session is now:', status)
})

unsubscribe()
```

## Host channels

Everything above is *your* bus: you emit, your plugin hears it. The host also sends on a
reserved namespace, prefixed `host.`. You subscribe with the ordinary `on` -- there is no
separate API -- but you cannot emit on it, and a channel the host does not allow is never
delivered no matter what emits it.

The host sends these channels today:

| Channel | Sent to | Payload |
|---|---|---|
| `host.activeProjectChanged` | every plugin, on both surfaces, when the user switches the active project | `{ projectId, name }` |
| `host.sessionOutput` | the owning plugin's webview only, for a session your plugin started | streamed session output |
| `host.sessionTurnFinished` | the owning plugin's webview only, for a session your plugin started | `{ sessionId, turnId }` |

Channel names are plain strings of 1 to 200 characters; the host's own channels do not follow one
fixed pattern. Besides the three above, a plugin can receive `quickClip.clip`, `phone-upload`, and
`presence:locked`, `presence:unlocked`, `presence:suspended`, `presence:resumed` and
`presence:idle`. Subscribe to those exact names. Subscribing needs no permission: the host does not
refuse an event subscription for a missing declared permission.

`@omniscio/plugin-sdk` exports these channel names and their payload types so a plugin does not
copy the strings or re-declare the shapes:

```typescript
import {
  PHONE_UPLOAD_CHANNEL,
  PHONE_UPLOAD_MEDIA_TYPES,
  PRESENCE_EVENT_CHANNELS,
  QUICK_CLIP_EVENT,
  type PhoneUploadMediaType,
  type PhoneUploadPayload,
  type PresenceSignal,
  type PresenceSignalPayload,
  type QuickClipPayload
} from '@omniscio/plugin-sdk'
```

- `QUICK_CLIP_EVENT` is `'quickClip.clip'`. Its payload is the `QuickClipPayload` union:
  `{ text: string | null; imageDataUrl: string; tooLarge: false }` when a picture fits the bridge,
  `{ text: string | null; imageDataUrl: null; tooLarge: true }` when the copied picture is too large
  (you get the text alone), or `{ text: string | null; imageDataUrl: null; tooLarge: false }` when
  the clipboard holds no picture, or the copy was left out as private, or the read failed.
- `PHONE_UPLOAD_CHANNEL` is `'phone-upload'`. `PHONE_UPLOAD_MEDIA_TYPES` is
  `['image/png', 'image/jpeg', 'image/webp', 'image/heic']`; `PhoneUploadMediaType` is one of those
  four strings, and `PhoneUploadPayload` is `{ name: string; mediaType: PhoneUploadMediaType; data:
  string }`. `data` is base64 and the host estimates decoded bytes as `(base64 length / 4) * 3`
  minus padding, refusing anything over `10 * 1024 * 1024` bytes (10 MiB decoded) — the limit is on
  decoded photo bytes, not on the base64 string length.
- `PRESENCE_EVENT_CHANNELS` maps each `PresenceSignal` key (`locked`, `unlocked`, `suspended`,
  `resumed`, `idle`) to `presence:<key>`. `PresenceSignalPayload<S>` is `{ at: number }` for every
  signal, and `{ at: number; idleSeconds: number }` when `S` is `'idle'`; with no type argument it
  covers every signal.

`phoneUpload.send` is not gated by the `phoneUpload` permission. The host refuses it when the plugin
is not served on a phone (`resolvePluginMobileServe`), when the estimated decoded size is over
10 MiB, when the decoded bytes are empty or are not a PNG, JPEG, WebP or HEIC picture, or when the
plugin has no running backend subscribed to `phone-upload`; see
[`phoneUpload`](../guide/permissions#phoneupload).

### `host.activeProjectChanged`

Fires when the user switches the active project in Omniscio. Delivered to **every** plugin, on both
surfaces.

```typescript
ctx.events.on('host.activeProjectChanged', (data) => {
  const { projectId, name } = data as { projectId: string; name: string }
  ctx.log.info(`user switched to ${name}`)
})
```

::: warning It is a notification, not a grant
Hearing this channel tells you the user moved. It does **not** mean you can read that project:
`ctx.workspace` is gated by a separate per-project runtime grant, and this event fires for
projects you have never been granted. Treat `projectId` as a hint to re-check
[`listProjects()`](./workspace#workspace-read), never as an authorisation.
:::

`host.sessionOutput` and `host.sessionTurnFinished` are described under [Session turn
completion](#session-turn-completion) below.

## Patterns

### Coordinating cron jobs and CLI endpoints

Several entry points produce the same outcome; one listener reacts to all of them.

```typescript
export function activate(ctx: PluginContext) {
  let runningSync: Promise<void> | null = null

  const runSync = (): Promise<void> => {
    if (runningSync) return runningSync
    runningSync = (async () => {
      const data = await fetchExternalData()
      await ctx.db.insert('synced', { data, timestamp: Date.now() })
      await ctx.events.emit('sync:complete', { count: data.length })
    })().finally(() => {
      runningSync = null
    })
    return runningSync
  }

  // Cron job runs the sync
  ctx.cron.register('sync', '0 */6 * * *', runSync)

  // CLI endpoint runs it on manual trigger
  ctx.cli.handle('sync/trigger', async () => {
    await runSync()
    return { status: 200, body: { ok: true } }
  })

  // Single listener handles every run
  ctx.events.on('sync:complete', (data) => {
    const { count } = data as { count: number }
    ctx.toast.show({ type: 'success', message: `Synced ${count} records` })
    ctx.sidebar.setBadge(count)
  })
}
```

The shared `runningSync` promise allows one sync at a time: a cron fire, a CLI trigger and a panel
button all await the run already in flight instead of starting a second one. Use the same `runSync()`
in the `sync:request` listener below. Each run inserts a row with `ctx.db.insert`; if you want one
row per record key instead of a new row every run, `ctx.db.upsert(collection, conflictColumns, data)`
writes by key.

### Keeping the UI live without polling

The same `sync:complete` events already reach your webview -- no extra work in the backend. The UI subscribes, and can drive the backend on another channel.

```typescript
// UI
window.Omniscio.events.on('sync:complete', (data) => {
  const { count } = data as { count: number }
  render(`Synced ${count} records`)
})

syncButton.onclick = () => {
  window.Omniscio.events.emit('sync:request', null)
  render('Syncing...')
}
```

```typescript
// backend -- the UI's Sync button lands here
ctx.events.on('sync:request', () => {
  void runSync()
})
```

Once accepted, `emit` is fire-and-forget: it tells you nothing about whether the other surface was listening. If the backend has not started, or the panel is closed, the event is simply not received by that side. Render an optimistic state as above, and let the next real event correct it.

## Notes

- Events are scoped to your plugin. You cannot emit or listen for events from other plugins, and no other plugin can reach yours.
- Event data must be JSON-serializable. It crosses a process boundary, so a `Date` arrives as an ISO string, `undefined` object properties are dropped, and a `Map` or `Set` arrives as `{}`.
- `emit` returns a promise and is fire-and-forget in delivery on both surfaces: it does not wait for handlers and does not report whether anyone was listening.
- A channel name is capped at 200 characters and a payload at 1 MiB. Exceed either and the returned promise rejects (it does not fail silently, and it does not throw synchronously); a value that cannot be serialized as JSON rejects the same way.
- You may hold at most 200 live subscriptions at a time.
- If a handler throws, the other handlers on that channel still run and the error is logged.
- Always unsubscribe when you no longer need to listen, to avoid memory leaks; the backend half has no unsubscribe, so gate inside the handler there (see above).
- No permission is required. Every plugin can use the Events API.

## Session turn completion

The webview event `host.sessionTurnFinished` carries `{ sessionId: string, turnId: string }` for a session owned by your plugin. Subscribe with `Omniscio.events.on`. Treat `turnId` as opaque. It identifies the finalized reply, including all phase rows, rather than each assistant message. Pending `host.sessionOutput` text is flushed before completion. Streamed text is incremental; `streaming: false` carries a replacement body for its `messageId`, not another delta. The host does not announce empty recovery frames, errored results or replayed replies as successful turns. Subscribe before starting a session; these events are live notifications with no replay. The event uses the same ownership and workspace-grant checks as output and is scoped to the owning webview. Older hosts emit no completion event.

The finish event is a generation-completion marker emitted after the finalization attempt. It makes no promise that the transcript was saved. Use it to close streamed output, never as a persistence receipt.
