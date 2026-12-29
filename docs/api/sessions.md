# Sessions

Create and manage Claude Code sessions programmatically.

::: warning The two surfaces answer differently
`ctx.sessions` (backend) and `Omniscio.session` (frontend) share method names but **do not share
return shapes**. `getStatus` resolves a bare string on the backend and an object on the frontend;
message bodies are named `text` on the backend and `content` on the frontend. Check which surface
you are on before reading a result — this page states the shape for each.
:::

<ApiGate namespace="session" />

## Backend Methods

The backend `PluginSessions` interface is available as `ctx.sessions`.

### `create(opts: PluginSessionCreateOptions): Promise<PluginSessionCreateResult>`

Create a new Claude Code session on your plugin's own virtual project.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `opts.prompt` | `string` (optional) | Initial prompt to send to the session |
| `opts.userInitiated` | `boolean` (optional) | Mark the session as user-provoked rather than plugin-background. This is what decides whether Omniscio surfaces it in the sidebar or hides it as plugin chatter |
| `opts.clientRequestId` | `string` (optional) | 1 to 128 characters. A create that repeats it within 10 minutes returns the first session's id instead of starting another |
| `opts.provider` | `string` (optional) | Which AI engine runs the session, such as `'claude'`. Leave it out to use the user's own default |
| `opts.model` | `string` (optional) | A tier word (`'genius'`, `'smart'`, `'worker'`, `'basic'`), which always means that tier's current model, or a model name the engine offers. A model that does not belong to the engine is refused |
| `opts.locked` | `boolean` (optional) | `true` locks the session to Omniscio's own tool lock for your plugin. Anything other than a real boolean is refused, never read as unlocked |
| `opts.access` | `'text' \| 'web'` (optional) | What the session may reach. `'text'` (the default) answers in text only; `'web'` also allows web search and public pages, and needs the `network` permission |
| `opts.startedBy` | `'me' \| 'agent'` (optional) | `'agent'` marks a session an AI agent asked for, rather than the person |
| `opts.name` | `string` (optional) | The name the session shows in Omniscio's Sessions list, such as `'Summarize Fix the login bug'`. One line of 1 to 256 characters; a line break is refused. Leave it out and Omniscio names the session itself. Not accepted together with `scope` |

**Returns:** `Promise<{ sessionId: string; locked?: true; startedBy?: 'agent' }>` -- the ID of the
newly created session. `locked: true` is present when you created it with `locked: true`, and
`startedBy: 'agent'` when you passed `startedBy: 'agent'`.

::: tip The session has no built-in tools by default
It can only answer in text unless your manifest declares [`sessionTools: true`](../guide/manifest#sessiontools).
:::

::: warning There is no `projectId` option
Earlier SDK versions declared one. Omniscio has **always** derived the project from your plugin ID
(`__plugin_<id>__`) and has never read a caller-supplied project, so code passing `projectId`
appeared to target a project and silently did not. It has been removed rather than left to mislead.
:::

`userInitiated` is read on this backend surface only — the frontend's `Omniscio.session.create`
silently discards it.

**Example:**

```typescript
const { sessionId } = await ctx.sessions.create({
  prompt: 'Analyze the codebase for security issues',
  userInitiated: true,
})
ctx.log.info(`Created session: ${sessionId}`)
```

---

### `sendMessage(sessionId: string, text: string, options?: { images?: PluginSessionImage[]; subject?: PluginSubjectIdentifiers }, clientRequestId?: string): Promise<void>`

Send a follow-up message to an existing session.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The session ID |
| `text` | `string` | The message text to send (still required when you send pictures) |
| `options.images` | `PluginSessionImage[]` | Optional. Pictures for the AI to look at, each `{ data, mimeType }` with `data` as bare base64 (no `data:` prefix) and `mimeType` one of `image/png`, `image/jpeg`, `image/webp` or `image/gif`. Needs the [`sessions.images`](../guide/permissions#sessions-images) permission and a session with no tools. |
| `clientRequestId` | `string` (optional) | 1 to 128 characters. A send that repeats it within 10 minutes returns the first delivery instead of injecting the message a second time. Read positionally, so pass `undefined` for `options` when you only need the key. |

**Returns:** `Promise<void>`

The picture limits (count, size, pixels, the per-session total) and the refusal codes a rejected
send starts with are listed under [`sessions.images`](../guide/permissions#sessions-images).
Check `host.getCapabilities()` for `session-pictures-v2` before sending more pictures than an older
host accepts (4 a message, 20 a session).

**Example:**

```typescript
await ctx.sessions.sendMessage(sessionId, 'Focus on SQL injection vulnerabilities')

// With a picture (needs sessions.images)
await ctx.sessions.sendMessage(sessionId, 'Critique this thumbnail', {
  images: [{ data: pngBase64, mimeType: 'image/png' }]
})

// Safe to retry: the same key inside 10 minutes delivers once
await ctx.sessions.sendMessage(sessionId, 'Summarize the findings', undefined, 'summary-run-1')
```

---

### `getStatus(sessionId: string): Promise<SessionStatus>`

Get the current status of a session.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The session ID |

**Returns:** `Promise<SessionStatus>` -- a **bare string**, e.g. `'running'`, `'needs_you'`, `'ended'`.

The frontend's `Omniscio.session.getStatus` resolves `{ status, pendingAction }` instead. Same
method name, two shapes.

### `getStatus(sessionId: string, opts: { detail: true }): Promise<SessionStatusDetail>`

Pass `{ detail: true }` to get an object instead: `{ status, pendingAction, recoveryTerminal }`.

`recoveryTerminal` is `true` once Omniscio's auto-recovery has given up on the session for good. A
session that shows `needs_you` or `error` while recovery is still retrying reads `false`. Free any
work you were holding for the session only when it is `true`.

Any other option, or none, keeps the bare string. An older Omniscio ignores the option and resolves
the bare string, so check `typeof result === 'string'` if you support older hosts.

```typescript
const s = await ctx.sessions.getStatus(sessionId, { detail: true })
if (typeof s !== 'string' && s.recoveryTerminal) releaseItem(sessionId)
```

**Example:**

```typescript
const status = await ctx.sessions.getStatus(sessionId)
ctx.log.info(`Session status: ${status}`)
```

---

### `getMessages(sessionId: string, opts?: { after?: string; limit?: number }): Promise<SessionMessage[]>`

Retrieve a page of the conversation history for a session.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The session ID |
| `opts.after` | `string` | Opaque cursor: return only rows after the row that carried this cursor (at most 256 characters) |
| `opts.limit` | `number` | Page size, 1 to 10,000. Defaults to 500 |

**Returns:** `Promise<SessionMessage[]>` -- rows of `{ id, role, text, answer?, partial?, timestamp, cursor?, fetchedPages? }`.

The host pages the transcript (500 rows by default; at most 10,000), so a long transcript arrives
in several calls: read the next page by passing the last row's `cursor` as `after`, and stop when a
page comes back shorter than `limit`. Each row also carries `answer` (the agent's own words without
activity or tool lines) and `partial` (true while a turn is still streaming). Older hosts ignore
`opts` and return the whole transcript without `cursor`.

Note the body field is **`text`** here. Of the three message reads this is the only genuinely
unfiltered one: still-streaming (partial) rows are **not** removed and `system` rows are included,
so a poll can observe a half-written assistant turn.

An assistant turn that fetched pages with WebFetch carries `fetchedPages: Array<{ url, title }>`, one entry per successful fetch in order; `url` is the WebFetch `url` argument and `title` is the fetched page title when the tool result carried one, otherwise empty. It is absent when the turn fetched no page; at most 50 entries, url at most 2048 characters, title at most 300.

**Example:**

```typescript
const messages = await ctx.sessions.getMessages(sessionId)
const lastReply = messages.filter((m) => m.role === 'assistant').at(-1)
ctx.log.info(`Latest reply: ${lastReply?.text ?? '(none yet)'}`)
```

---

### `stop(sessionId: string): Promise<void>`

Stop a session your plugin owns and END it, exactly as the user's own Stop button does. The row does
not linger: a session that has finished its turn and is sitting at *needs you* is ended too, not
just its process.

Only a session your plugin owns can be stopped — one in your plugin's own sandbox, or one you
launched into a real project. Any other id is refused (`does not belong to plugin`) and nothing is
stopped.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The session ID |

**Returns:** `Promise<void>`

**Example:**

```typescript
await ctx.sessions.stop(sessionId)
```

---

### `archive(sessionId: string): Promise<void>`

Backend only — the frontend `Omniscio.session` has no `archive`.

File away a session your plugin created, so it leaves the user's board. A running session is ended
first. Archiving is reversible from the Archive view and does not delete the session's messages.

Only a session your plugin owns can be archived: one in your plugin's own sandbox, or one you
launched into a real project. Any other id is refused (`does not belong to plugin`), and an id that
does not exist is refused with `Session not found`.

The host can also refuse with its own sentence when the session cannot be archived yet — for
example while it is shared, while it holds unshipped work, or while it is waiting on a final card
the user has not read. Catch the error and retry later rather than treating it as a bug.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The session ID |

**Returns:** `Promise<void>`

**Example:**

```typescript
try {
  await ctx.sessions.archive(sessionId)
} catch (err) {
  ctx.log.warn(`Could not archive ${sessionId}: ${String(err)}`)
}
```

---

### `onStatusChange(sessionId: string, handler: (status: string, info: SessionStatusInfo) => void): () => void`

Subscribe to status changes for a session.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The session ID to monitor |
| `handler` | `(status: string, info: SessionStatusInfo) => void` | Callback invoked when the status changes. `info` is `{ pendingAction, recoveryTerminal }`; an older Omniscio passes the status only |

**Returns:** `() => void` -- call this function to unsubscribe.

**Example:**

```typescript
const unsubscribe = ctx.sessions.onStatusChange(sessionId, (status) => {
  ctx.log.info(`Session ${sessionId} changed to: ${status}`)
  if (status === 'ended') {
    unsubscribe()
  }
})
```

The handler also fires, with the status unchanged, at the moment auto-recovery gives up on a session,
so `info.recoveryTerminal` turning `true` reaches you without polling:

```typescript
ctx.sessions.onStatusChange(sessionId, (_status, info) => {
  if (info?.recoveryTerminal) releaseItem(sessionId)
})
```

---

### `fanout(opts): Promise<{ launched, queued, skipped, swarmBoard? }>`

Start several sessions in one call — one per project — from a shared prompt. This is the batch road;
`create` makes one session.

<ApiGate namespace="session" method="fanout" />

Built-in and first-party only: a third-party plugin is refused even when it declares the
permission. Every session it starts is paid, so call it only when the person has asked for the batch.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `opts.prompt` | `string` | The prompt every target receives, up to 200,000 characters |
| `opts.targets` | `array` | 1 to 20 targets, each `{ projectId, provider?, model?, thinkingLevel?, mcpOverrides?, location? }` — `location` is `'local'` or `'cloud'` |
| `opts.name` | `string` | Optional label for the session names, up to 100 characters |
| `opts.peerAwareness` | `boolean` | Prefix each prompt with a briefing naming the other sessions |
| `opts.swarm` | `boolean` | Turns on peer awareness and creates one shared board for the batch |

**Returns:** `Promise<{ launched, skipped, queued, swarmBoard? }>`

| Field | Meaning |
|---|---|
| `launched` | The sessions that started now: `{ sessionId, projectId, provider, model }` |
| `queued` | Targets the spawn pacer accepted and DEFERRED: `{ projectId, position, etaSeconds }`. They start later, so they are in neither of the other two lists |
| `skipped` | Targets that will not start, each with `reason` — and, when the engine/model pair was the cause, `kind: 'foreign' \| 'retired'` |
| `swarmBoard?` | The shared board's channel, present only when you passed `swarm: true` |

**Example:**

```typescript
const { launched, queued, skipped } = await ctx.sessions.fanout({
  prompt: 'Review this migration plan and list the risks.',
  targets: [{ projectId: planProjectId, location: 'cloud' }],
  name: 'Migration review',
})
ctx.log.info(`${launched.length} started, ${queued.length} waiting, ${skipped.length} skipped`)
```

---

### `reveal(sessionId: string): Promise<PluginSessionRevealResult>`

Bring a plugin session the person has never seen into the main session list and open it, instead of
leaving it among the plugin's hidden background sessions.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | Your plugin's own session id |

**Returns:** `Promise<PluginSessionRevealResult>` — `{ outcome }` says what the host did: `'navigated'`
opened the session, `'suggested'` offered a click-to-go toast, `'inbox-card'` raised a card because
another app was in front, and `'refused'` changed nothing.

It works on a session your plugin created, and only while that session is still owned by you; a
session the person already sees is unaffected (it is opened, not duplicated). A session created with
`userInitiated: true` is visible already and needs no reveal.

**Example:**

```typescript
const { sessionId } = await ctx.sessions.create({ prompt: 'Draft the launch notes' })
const { outcome } = await ctx.sessions.reveal(sessionId)
if (outcome === 'inbox-card') ctx.log.info('The person was in another app; an inbox card was raised')
```

## Frontend Methods

The frontend `BridgeSession` interface is available as `Omniscio.session`.

::: info Differences from backend
- `create()` accepts **only** `prompt` — `userInitiated` is silently discarded on this surface.
- `getStatus()` resolves an **object**, where the backend resolves a bare string.
- `getMessages()` names the message body **`content`**, where the backend names it `text`, and it
  drops still-streaming rows the backend keeps.
- `sendMessage()` takes an options object instead of a plain string.
- `create()` accepts only `prompt` -- the bridge's schema strips `userInitiated`, so passing it
  here has no effect. (Neither surface accepts `projectId`.)
- `getStatus()` resolves to `{ status, pendingAction, recoveryTerminal }` here, but to a bare
  `string` on the backend unless you pass `{ detail: true }`. Check which surface you are on before
  destructuring. `recoveryTerminal` is absent on an older Omniscio.
- `getMessages()` puts the message body on `content` here; the backend puts it on `text`. This
  split is deliberate on the host's side, so do not write `m.text ?? m.content ?? ''` -- pick
  the surface you are on.
- `rename()` is available only on the frontend.
- `launchWithDraft()` is available only on the frontend.
- `onStatusChange()` is not available on the frontend.
:::

### `create(opts: { prompt?: string }): Promise<{ sessionId: string }>`

Like the backend `create()`, the session has no built-in tools unless your manifest declares
[`sessionTools: true`](../guide/manifest#sessiontools).

```typescript
async function createSession() {
  const { sessionId } = await window.Omniscio.session.create({
    prompt: 'Review the latest changes',
  })
}
```

### `sendMessage(sessionId: string, opts: { text: string; images?: PluginSessionImage[] }): Promise<void>`

Note the options-object signature instead of a plain string. `images` follows the same rules as
the backend (see [`sessions.images`](../guide/permissions#sessions-images)).

```typescript
async function sendMessage() {
  await window.Omniscio.session.sendMessage(sessionId, { text: 'Check for memory leaks' })
}
```

### `getMessages(sessionId: string): Promise<BridgeSessionMessage[]>`

Rows of `{ id, role, content, timestamp, fetchedPages? }` — the body is **`content`** on this
surface, not `text`. Still-streaming rows are dropped; `system` rows are kept and the body is raw
(tool calls and tool output are not stripped). An assistant turn that fetched pages with WebFetch
carries `fetchedPages: Array<{ url, title }>` in fetch order, with the same caps as the backend
read (absent when the turn fetched no page; at most 50 entries, url at most 2048 characters, title
at most 300).

```typescript
async function showSessionMessages() {
  const messages = await window.Omniscio.session.getMessages(sessionId)
  messages.forEach((m) => console.log(`${m.role}: ${m.content}`))
}
```

For a cleaned, user/assistant-only transcript use [`Omniscio.sessionHistory.getMessages()`](./session-history.md)
from your webview instead (it requires `sessions.readHistory` and a user grant).

### `getStatus(sessionId: string): Promise<{ status, pendingAction }>`

Resolves an **object**, not a bare string. `pendingAction` is `null` unless the session is waiting
on something.

```typescript
async function showSessionStatus() {
  const { status, pendingAction } = await window.Omniscio.session.getStatus(sessionId)
  if (status === 'needs_you') console.log(`Waiting on: ${pendingAction}`)
}
```

::: danger Comparing the result to a string never matches
`const s = await Omniscio.session.getStatus(id); if (s === 'ended')` is always false — `s` is an
object. Read `s.status`. Older SDK versions typed this as `Promise<string>`, so this mistake used
to compile; it is now a type error.
:::

### `rename(sessionId: string, name: string): Promise<void>`

Rename a session. Frontend only.

```typescript
async function renameSession() {
  await window.Omniscio.session.rename(sessionId, 'Security Audit - Round 2')
}
```

### `stop(sessionId: string): Promise<void>`

End a session your plugin owns — the same stop the user's own Stop button makes, so a session
waiting on the user is ended rather than left open. Only your own sessions can be stopped: any
other id is refused. The same call is `ctx.sessions.stop(sessionId)` on the backend.

```typescript
async function stopSession() {
  await window.Omniscio.session.stop(sessionId)
}
```

### `delete(sessionId: string): Promise<void>`

Permanently erase a background session your plugin created in its own sandbox: Omniscio stops it,
then removes the session and every message, search entry and attachment it stored, at once. Use it
when your user deletes the thing the session worked on, so their text does not linger. The same call
is `ctx.sessions.delete(sessionId)` on the backend.

It rejects, and removes nothing, for a session a person can see (`userInitiated`, or revealed), one
launched into a real project, another plugin's session, or one that cannot be stopped. Panels on a
paired phone cannot call it.

```typescript
async function deleteSession() {
  await window.Omniscio.session.delete(sessionId)
}
```

### `deleteVisible(sessionIds: string[]): Promise<void>`

Permanently erase chats your plugin created in its own sandbox, **after the person confirms**. Use it
when your user deletes the thing those chats belong to and the chats are ones they can see and open
(started with `userInitiated`, or revealed). Omniscio shows its own dialog, naming how many chats are
about to go and listing their titles (the first twelve, then "...and N more"); your plugin cannot supply
the answer or word the dialog. On the person's OK, each chat is erased the same way `delete` erases
one: stopped first, then the session and every message, search entry and attachment it stored are
removed. It resolves when every chat is gone.

It rejects, and removes nothing, when:

- the person chooses Cancel, or no Omniscio window is open to show the dialog;
- any id is unknown, belongs to another plugin, or is a session launched into a real project. The
  whole call is refused before any dialog appears, and the error names the refused ids;
- the list is empty or longer than 100 ids.

Repeated ids count once. This is a desktop call for a panel, on the screen the person is looking at:
there is no `ctx.sessions` version, and a panel on a paired phone cannot call it.

**Read the ids from the error, not from its text.** The rejected `Error` carries up to three
string-array fields next to its `message`:

| When | Fields on the error | Cancel? |
| --- | --- | --- |
| Any id refused (no dialog, nothing deleted) | `refusedIds`: the refused ids, in the order you sent them | |
| An erase failed part-way | `erasedIds`: the ids already erased (an empty array when the first erase failed), and `notErasedIds`: the ids not erased | |
| The person did not confirm | none of the three is present | yes |

A field that does not apply to the failure is absent, not empty, except `erasedIds`, which is `[]`
when nothing was erased yet. The `message` is also fixed wording you may match on: Omniscio adds
` (Reference: <id>)` to its end, so test the start. The ids in it are separated by `, `.

| When | Message starts |
| --- | --- |
| Any id refused | `Nothing was deleted. These chats are unknown or not this plugin's own: <refused ids>` |
| The person did not confirm | `Nothing was deleted: the person did not confirm.` |
| An erase failed part-way | `Some chats were deleted and some were not, and a delete cannot be undone. Deleted: <erased ids, or none>. Not deleted: <ids not erased>. Reason: <why the erase failed>` |

An empty or oversized list is refused by argument validation with Omniscio's own wording, which is not
fixed and carries none of the fields. An Omniscio older than this release has no `deleteVisible` at all.

> [!WARNING]
> **All-or-nothing holds up to the confirm, not through the erase.** An erase cannot be undone. If
> one chat cannot be erased part-way through (for example it cannot be stopped), the call rejects
> with a message naming the ids already erased and the ids not erased. Read it, and treat the erased
> ones as gone.

```typescript
async function closeVisibleChats() {
  try {
    await window.Omniscio.session.deleteVisible(chatIds)
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err))
  }
}
```

### `launchWithDraft(opts: { projectId: string; draftText: string }): Promise<void>`

Open a new session in Omniscio's main UI with pre-filled draft text. Frontend only.

Unlike `create()`, this one **does** take a real `projectId` — it launches into one of the user's
own projects rather than your plugin's virtual one. The draft is left in the composer for the
person to send; there is no option to send it for them. `autoSend` is accepted only as deprecated
3.5.0 compatibility data and is always ignored: the draft always waits for the person to send it.

```typescript
async function launchWithDraft() {
  await window.Omniscio.session.launchWithDraft({
    projectId: 'proj-abc-123',
    draftText: 'Refactor the auth module to use OAuth 2.0',
  })
}
```

## Per-context chats (`Omniscio.sessionsPane`)

A plugin whose Sessions pane should show one set of chats per open item (a document, a board, a
file) opts in with two manifest keys and one webview call.

```json
{
  "ui": {
    "sessions": {
      "perContext": true,
      "contextTemplate": "Work only on document {{contextKey}} ({{contextLabel}})."
    }
  }
}
```

### Chat beside your plugin (`ui.sessions.chatPlacement`)

`"chatPlacement": "beside"` keeps your page loaded and on screen while one of its chats is open: your
page keeps the left of the panel and the chat takes a strip on the right (360-560 px). The default,
`"replace"`, shows the chat over your page as before. Desktop only.

Writing `"chatPlacement": "replace"` explicitly pins the whole-panel layout: it beats any layout the
plugin saved through `sessionsPane.setChatLayout`, so `setChatLayout` has no visible effect for that
plugin while `sessionsPane.getChatLayout()` still reports the saved value or its default. Leaving
the key out keeps the saved choice working.

### A Sessions side panel (`ui.sessions.sidePanel`)

A plugin that already draws its own top tabs can show its chats in a panel on the right instead of the
column tabs. Set `"sidePanel": true` under `ui.sessions`. Your page keeps the left of the panel and
stays usable; the panel is 320 px wide and holds an "Ask about your &lt;your plugin name&gt;..." box (Enter
starts a chat with the typed text, Shift+Enter adds a line) above every chat of your plugin, newest
first. Omniscio draws the panel and the box; you draw only the button that opens it.

Open and close it with the call you already use for tabs:

```ts
async function toggleSurfaceTabs() {
  await window.Omniscio.host.setSurfaceTab({ tab: 'sessions' }) // open
  await window.Omniscio.host.setSurfaceTab({ tab: 'items' }) // close
}
```

Omniscio owns the state and pushes it back on the `surfaceTab` command as
`{ tab, sessionsCount, needsYouCount?, errorCount?, sidePanel? }`. `needsYouCount` is how many of your plugin's chats are
waiting on the person (a whole number, 0 or more; read a missing key as 0). It counts only chats that need
the person: not running chats, not errors, not ones waiting for capacity, and not interrupted ones, so
`sessionsCount` stays the larger total for your tab badge. It is 0 while Focus Mode hides session badges,
exactly like `sessionsCount`. Use it for a "needs you" dot or number. `errorCount` is how many of your
plugin's chats need a fix (a whole number, 0 or more; read a missing key as 0). It is part of
`sessionsCount` and never part of `needsYouCount`, so the running chats are
`sessionsCount - needsYouCount - errorCount`. It is 0 while Focus Mode hides session badges. Draw it as
Omniscio's own Sessions tab does: a red number first, then needs-you, then running, with the tooltip
"N need a fix". `sidePanel: true` means this Omniscio shows the panel for your
plugin right now, so read `tab: 'sessions'` as "panel open". When `sidePanel` is missing (an older
Omniscio, a phone, or the AI-native feature off) the key is ignored: hide your button or keep your own
sessions screen. Opening a chat from the panel replaces the list in the same strip, which widens to
the chat width, with a "Back to sessions" bar above it. Closing the panel closes that chat. Omniscio
remembers whether the panel was open, per plugin, across restarts; a plugin that was never opened
starts closed. The width is fixed at 320 px, with no drag edge. Desktop only. It replaces the column
tabs and the left rail for your plugin, so `ui.hideSessionsPane` is not needed alongside it.

What Omniscio does for you: the panel slides in over 180 ms (no motion when the person asked for
reduced motion), the Ask box takes the cursor when it opens, and Esc closes it. Below about 1100 px of
window width the panel floats over your page with a soft shadow instead of squeezing it.

What your plugin does, because the button lives inside your page: draw your Sessions button with
`aria-pressed` set while the echo says `tab: 'sessions'` and `sidePanel: true`, and call `focus()` on
that button when the echo flips from `'sessions'` to `'items'` (Omniscio hands the keyboard focus back
to your page first). No new call and no new field are involved.

### The session list inside your own rail (`ui.sessions.placement: "plugin-rail"`)

A plugin that draws its own `[<your plugin> | Sessions]` switch at the top of its own left rail sets
`"placement": "plugin-rail"` under `ui.sessions`. Omniscio then draws no switch strip of its own above
your plugin, no second left column, and no right-hand panel. Your switch is the only one.

Tell Omniscio where your rail is with the call you already use for the switch:

```ts
async function setSessionsRail() {
  await window.Omniscio.host.setSurfaceTab({ tab: 'sessions', rail: { width: 264, top: 52 } })
  await window.Omniscio.host.setSurfaceTab({ tab: 'items', rail: { width: 264, top: 52 } })
  await window.Omniscio.host.setSurfaceTab({ tab: 'sessions', sessionId, rail: { width: 264, top: 52 } })
}
```

- `rail.width` is your left rail's width in whole pixels (48 to 800). `rail.top` is where the session
  list should start, in whole pixels from the top of your page (0 to 400): the bottom of your own switch.
  `rail.folded` is `true` while your rail is folded to an icon strip.
- Send `rail` on every call, and again with the current tab whenever your rail resizes or folds. Until
  the first `rail` arrives Omniscio uses 280 px from the top.
- With `tab: 'sessions'` and no chat open, Omniscio draws its session list over your rail below `top`:
  the Sessions header with its New session button, your `suggestedPrompts` as chips, every chat of your
  plugin, and the empty state. Your page keeps the rest of the window.
- When a chat opens (a row, New session, a chip, or `sessionId`), it fills the window to the right of
  your rail; the list stays in your rail with a "Show &lt;your plugin name&gt;" button at its top, which
  closes the chat and sets the tab back to `'items'`.
- While `rail.folded` is `true` Omniscio draws nothing over your rail: your own folded toggle is the
  switch. An open chat still fills the window to the right of the folded rail.
- The `surfaceTab` command comes back unchanged (`{ tab, sessionsCount, needsYouCount?, errorCount? }`),
  so keep drawing the counts on your own switch. A chat opened anywhere sets the tab to `'sessions'`.
- Desktop only. A phone draws no switch and no rail list; `ui.hideSessionsPane` must stay off, and
  `sidePanel: true` wins over `placement` if both are set.
- Only the plugin on screen may close a chat with `tab: 'items'`, and only its own rail chat. A
  kept-alive plugin in the background that sends `tab: 'items'` changes its own tab and never closes
  the session the person has open.

#### A chat that wears your plugin's look (`rail.chatLook`)

By default a rail chat runs edge to edge in the app's theme. If your page has its own light and dark
look, ask for the chat to match it:

```ts
async function openChatInMyLook(sessionId: string, look: 'light' | 'dark') {
  const tokens = (await window.Omniscio.host?.getCapabilities()) ?? []
  const chatLook = tokens.includes('rail-chat-look') ? { chatLook: look } : {}
  await window.Omniscio.host.setSurfaceTab({ tab: 'sessions', sessionId, rail: { width: 264, top: 52, ...chatLook } })
}
```

- The chat becomes a rounded panel in that look, with a gap of 14 of your page's own pixels at the
  top, right and bottom. The gap is measured from your page's edges, so a menu with the same margin
  lines up with it at any text size.
- Send it on every call, like the rest of `rail`. Send it again with the current tab when your look
  changes, and the open chat follows. Leave it out and the chat looks as it always has.
- Only your chat inside your plugin wears it. The same chat in the Inbox keeps the person's theme, and
  so do menus and dialogs that open over the whole app.
- Your page shows through the gap. `surfaceTab` carries `rail.chatOpen`, which is `true` while one of
  your chats is on screen, so you can keep the page plain behind it.
- `rail.chatSessionId` is the id of that chat, or `null` when none is open. The person can open one of your
  chats from the Inbox or a notification, so use it to move your own menu to match. It never names a chat
  from another project. An older Omniscio leaves the key out.
- Omniscio opens your plugin on your own page when that is where the person left it, with no chat picked for
  them. When `rail.chatSessionId` is present, a chat that is open is one the person chose.
- An Omniscio without the `rail-chat-look` token refuses the whole call, so check for it first.
  Desktop only: a phone accepts the value and draws the chat as usual.

#### `placement` and `ownSwitch` together

The two keys are separate and never merged:

- `placement: "plugin-rail"`: your rail draws the switch and Omniscio draws the list inside it. It
  already means no Omniscio "AI sessions" bar on a phone, so a rail plugin does not need `ownSwitch`.
- `ownSwitch: true` (a strict boolean, any plugin may set it) says your page draws a Sessions switch at
  every size, the phone included, so Omniscio draws no strip on desktop and no "AI sessions" bar on a
  phone. Set it only when your own page gives the phone a way to open Sessions.
- Setting both is allowed. On desktop the rail placement wins: the list still draws inside your rail.

### Locking down pane chats (`ui.sessions.lockDown`)

Set `"lockDown": true` under `ui.sessions` to give every chat the person starts from your pane the
plugin safety floor: a room of its own, none of the person's setup, a short tool list, and a prompt
for every command and web request.

**The chat's folder is its own room**, not your plugin's installed folder:
`<user data folder>/../amc-plugin-rooms/<user data folder name>/<your id>/<chat id>/`. The chat's
file tools can read and write freely there, and reach the projects the person granted your plugin —
and nothing else. It cannot touch the app's data folder at all, so it cannot read or write your
plugin's installed files (`<user data folder>/plugins/<your id>/`), `manifest.json` included: your
manifest and code are trusted and run outside the floor, so nothing running under the floor may
rewrite them. Two things are easier than for other floored sessions: one plain `curl` to your own
actions at `http://127.0.0.1:<port>/plugins/<your id>/cli/<path>` runs without a prompt (keep it to
one command, headers, one inline JSON body with no `$` variables), and file tools reach only that
room and the projects the person granted your plugin. Actions you did not mark `safe` still ask the
person through the inbox.

### `sessionsPane.setContext(context: { key: string; label: string } | null): Promise<void>`

Tell Omniscio what is open right now. Webview only; needs no permission. Call it whenever the open
item changes, and with `null` when nothing is open.

- `key` is your stable id for the item: 1-128 characters from `A-Z a-z 0-9 . _ -`. Use an id that
  survives a restart, so the item's chats come back when it is reopened.
- `label` is what the person sees above the list ("Sessions for report.pdf"): 1-200 characters, no
  line breaks or other control characters.

With `perContext` on, the pane lists only the sessions started for the active key, and its suggested
prompts, "New session" button and header "+" start sessions for that key. With no active key the pane
lists only the sessions that belong to no item, and the Ask box, "New session" button, header "+" and
suggested prompts start sessions that belong to no item. A session filed under an item stays out of
that list until the item is opened. Newer Omniscio versions ignore `noContextText`, which stays
accepted so older plugins keep loading; older versions still show it and offer no way to start a
session while nothing is open. A launch for a key your plugin has not declared since the app started
is refused.

`{{contextKey}}` and `{{contextLabel}}` in `contextTemplate` are filled from the chat's own item;
both are empty for a chat that belongs to no item. Without `perContext` nothing changes.

```typescript
async function setSessionsPaneContext() {
  await window.Omniscio.sessionsPane.setContext({ key: doc.id, label: doc.fileName })
  await window.Omniscio.sessionsPane.setContext(null)
}
```

### `sessionsPane.openChat(options?: { quote?: string; page?: number }): Promise<void>`

Open your plugin's Chat for the open item, beside the pane. Webview only; needs no permission, but
your manifest must declare `ui.sessions`. When the Chat is already open, the quote is put into its
composer above whatever the person had typed. Nothing is sent. A plugin can only open its own Chat.

- `quote` is 1-4,000 characters. `page` is a positive whole number. Anything else is rejected.
- Unknown options are rejected.

### `sessionsPane.closeChat(): Promise<void>`

Close your plugin's Chat if it is open.

### Event `sessionsPane.chatOpenChanged`

Delivered through `events.on` with a boolean: `true` when your Chat opens, `false` when it closes.
It fires once per change, and not at all for a first report of closed.

```typescript
async function syncChatPane() {
  window.Omniscio.events.on('sessionsPane.chatOpenChanged', (open) => setChatButtonPressed(open === true))
  await window.Omniscio.sessionsPane.openChat({ quote: 'the words', page: 3 })
  await window.Omniscio.sessionsPane.closeChat()
}
```

## Notes

- Creating a session spawns a real Claude Code process. Each session consumes API credits.
- `ctx.sessions.create()` always targets your plugin's own virtual project; use
  `Omniscio.session.launchWithDraft()` when you need to launch into one of the user's projects.
- Status values are `'running'`, `'needs_you'`, `'error'`, `'stalled'`, `'starting'`, `'ready'`,
  `'terminating'`, `'ended'`, `'archived'`, `'paused'` and `'waiting'`. (`'needs_input'` appeared in
  earlier versions of this page and is not a status Omniscio reports.) The `SessionStatus` type keeps
  these as autocomplete suggestions while still accepting a status a future Omniscio release adds.
- Concurrent `Omniscio.session.create()` calls with an identical prompt are de-duplicated and resolve
  to the same `sessionId`.
