# Permissions

Plugins declare the permissions they use in `manifest.json`. Omniscio shows these to the user in the install consent card. Manifest validation accepts any known permission on its own or alongside others; declare the permissions your plugin actually uses so the consent card matches.

## Permission Model

Permissions gate access to specific API surfaces. Some APIs are available to every plugin without any permission declaration. The full canonical list is exported at runtime as `PLUGIN_PERMISSIONS` from `@omniscio/plugin-sdk`.

`@omniscio/plugin-sdk/validators` also exports `REQUIRED_PERMISSION_PARTNERS` as a deprecated compatibility-only readonly tuple of the six 3.5.0 pairs. It is inert data: no SDK or host code validates or enforces those pairs, and the export changes no permission or consent behavior.

### Always Available (No Permission Needed)

These APIs are available to all plugins, regardless of permissions:

| API | Interface | What it does |
|---|---|---|
| **Settings** | `PluginSettings` | Read the plugin's own settings (`getAll()`, `get(key)`) |
| **Logging** | `PluginLogger` | Write to Omniscio's log (`info()`, `warn()`, `error()`, `debug()`) |
| **Events** | `PluginEvents` | Emit and listen for plugin-scoped events (`emit()`, `on()`) |
| **Sidebar** | `PluginSidebar` | Update the sidebar badge and item list (`setBadge()`, `setItems()`) |
| **Toast (show)** | `PluginToast.show()` | Display in-app toast messages (success, error, info) |

::: tip
Settings are read-only from the plugin's perspective. The user configures them through Omniscio's Settings > Plugins panel. Your plugin defines the available settings in `manifest.json` and reads their current values at runtime.
:::

## Permission Reference

### `storage`

**Grants access to:** `PluginStorage`, `PluginDb`, `PluginFs`, `PluginExport`

Three related APIs for persisting data:

**PluginStorage** -- simple key-value store:

```typescript
await ctx.storage.get('lastRun')           // Read a value
await ctx.storage.set('lastRun', Date.now()) // Write a value
await ctx.storage.delete('lastRun')        // Delete a value
await ctx.storage.list('config:')          // List keys with prefix
```

**PluginDb** -- structured database (SQLite collections defined in manifest):

```typescript
// Insert a row
const row = await ctx.db.insert('tasks', {
  title: 'Review PR',
  priority: 1,
})

// Query with filters, ordering, and pagination
const results = await ctx.db.query('tasks', {
  where: { priority: 1 },
  orderBy: { created_at: 'desc' },
  limit: 10,
  offset: 0,
})

// Get, update, delete by ID
const task = await ctx.db.getById('tasks', 'abc-123')
await ctx.db.update('tasks', 'abc-123', { priority: 2 })
await ctx.db.delete('tasks', 'abc-123')
await ctx.db.deleteWhere('tasks', { priority: 0 })
```

**PluginFs** -- sandboxed filesystem within the plugin's data directory:

```typescript
await ctx.fs.writeFile('output/report.md', content)
const text = await ctx.fs.readFile('output/report.md')
const exists = await ctx.fs.exists('output/report.md')
const files = await ctx.fs.listDir('output')
await ctx.fs.deleteFile('output/report.md')
```

A file bigger than one call allows (20 MiB) is written in pieces: send the first without `append`, then each later piece with `{ append: true }`. The whole file may reach 64 MiB; await each piece, because pieces sent without waiting may land in any order (each one still lands whole). If a later piece fails, write the file again from its first piece.

```typescript
await ctx.fs.writeFile('scans/letter.bin', firstPieceBase64, { encoding: 'base64' })
await ctx.fs.writeFile('scans/letter.bin', nextPieceBase64, { encoding: 'base64', append: true })
```

::: warning
All filesystem paths are relative to the plugin's data directory. Plugins cannot access files outside this sandbox.
:::

**PluginExport** -- PDFs made by the background worker, with no dialog, into a folder inside the plugin's data directory:

```typescript
await ctx.export?.writePdfs({
  directory: 'packets/2026',
  files: [
    { name: 'attendance.pdf', html: attendanceHtml },
    { name: 'work-log.pdf', html: workLogHtml, landscape: true }
  ]
})
```

---

### `secrets`

**Grants access to:** `PluginSecrets`

Store and read your plugin's own credentials -- API keys, database passwords, access tokens --
encrypted by the operating system's keychain (macOS Keychain, Windows DPAPI, libsecret).

```typescript
await ctx.secrets.set('db-password', password)
const password = await ctx.secrets.get('db-password')   // string | null
const keys = await ctx.secrets.list()                    // keys only, never values
await ctx.secrets.delete('db-password')
```

Separate from `storage`, and deliberately so: secrets live in their own table, so a plugin
granted `storage` but not `secrets` cannot read your values or even enumerate their keys.

::: warning
`set` **throws** on a machine with no available keyring rather than falling back to a plaintext
write, and `get` returns `null` for both "never set" and "no longer decryptable". See
[the Secrets API](/api/secrets) before you rely on either.
:::

---

### `sessions`

**Grants access to:** `PluginSessions`

Create and manage Claude Code sessions programmatically:

```typescript
// Create a new session on your plugin's own virtual project.
// There is no `projectId` option -- the host always derives the project from
// your plugin ID. See the Sessions API reference.
const { sessionId } = await ctx.sessions.create({
  prompt: 'Analyze the codebase for security issues',
  userInitiated: true,
})

// Interact with the session
await ctx.sessions.sendMessage(sessionId, 'Focus on SQL injection')
const status = await ctx.sessions.getStatus(sessionId)
const messages = await ctx.sessions.getMessages(sessionId)

// Monitor status changes
const unsubscribe = ctx.sessions.onStatusChange(sessionId, (status) => {
  ctx.log.info(`Session ${sessionId} is now: ${status}`)
})

// Stop the session
await ctx.sessions.stop(sessionId)

// File it away once you are done with it
await ctx.sessions.archive(sessionId)
```

---

### `ai`

**Grants access to:** `PluginAi`

Call AI models directly for text generation without creating a full session:

```typescript
// Generate a response with a system prompt and user prompt
const response = await ctx.ai.generateMessage(
  'You are a helpful code reviewer.',
  'Review this function for potential bugs: ...',
)

// Generate a short title from text
const title = await ctx.ai.generateTitle(
  'This PR adds pagination to the user list endpoint...',
)
```

---

### `network`

**Grants access to:** `PluginHttp`

Make outbound HTTP requests:

```typescript
const response = await ctx.http.fetch('https://api.example.com/data', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: 'test' }),
})

const data = await response.json()
```

The `fetch` API follows the standard [Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API) interface.

---

### `cron`

**Grants access to:** `PluginCron`

Register and manage scheduled tasks:

```typescript
// Register a handler for a cron job declared in manifest.json
ctx.cron.register('heartbeat', '*/30 * * * *', async () => {
  ctx.log.info('Running heartbeat check')
  const status = await checkHealth()
  await ctx.db.insert('checks', { status, timestamp: Date.now() })
})

// Check if a job is registered
const active = ctx.cron.isRegistered('heartbeat')

// Unregister a job
ctx.cron.unregister('heartbeat')
```

::: tip
Cron jobs are registered at runtime from your plugin's `activate()` — there is no manifest block for them. The `id` you pass to `register()` is yours to choose and must be unique within your plugin. The `cron` PERMISSION, though, must be in `manifest.json`'s `permissions` array.
:::

---

### `cli`

**Grants access to:** `PluginCli`

Register HTTP endpoint handlers accessible through Omniscio's CLI control server:

```typescript
ctx.cli.handle('status', async (req) => {
  // req: { method, path, body?, query? }
  const checks = await ctx.db.query('checks', {
    orderBy: { created_at: 'desc' },
    limit: 5,
  })

  return {
    status: 200,
    body: { healthy: true, recentChecks: checks },
  }
})

// Remove a handler
ctx.cli.removeHandler('status')
```

Endpoints are reached at `http://127.0.0.1:19519/plugins/<plugin-id>/<path>`.

::: tip
CLI endpoints must also be declared in the `cli.endpoints` array in `manifest.json`. The `path` you pass to `handle()` must match a declared endpoint path. See [Manifest > CLI Block](./manifest#cli-block).
:::

---

### `notifications`

**Grants access to:** `PluginToast.notify()`

Send OS-level desktop notifications (system tray notifications):

```typescript
ctx.toast.notify({
  title: 'Build Complete',
  body: 'Your project has been built successfully.',
})
```

Note that `ctx.toast.show()` (in-app toasts) is available without this permission. The `notifications` permission is only required for `ctx.toast.notify()`, which triggers a native OS notification.

### `rss`

**Grants access to:** Omniscio's built-in RSS feed data

Allows the plugin to read RSS feeds and articles managed by Omniscio's Channels system:

```typescript
const feed = await ctx.rss.fetchFeed('https://example.com/feed.xml')
const feeds = await ctx.rss.listFeeds()
const entries = await ctx.rss.getRecentEntries({ sinceDays: 7, feedId: 'abc-123', limit: 20 })
```

- `fetchFeed(url)` fetches and parses one feed URL (SSRF-checked) → `{ title, description?, link?, entries: [{ id, title, link?, content?, contentSnippet?, pubDate?, author?, categories? }] }`.
- `listFeeds()` returns the user's configured feeds → `{ id, url, name, lastFetchedAt, lastEntryAt, unreadCount, refreshIntervalMin, errorMessage, createdAt }`.
- `getRecentEntries({ sinceDays?, feedId?, limit? })` returns recent parsed entries from the local store, defaulting to the last 7 days and narrowing to one feed when `feedId` is given → `{ id, feedId, guid, title, link, content, author, publishedAt, isRead, isArchived, createdAt, fetchedContent, aiSummary, wasClicked, readDurationMs }`.

The namespace is read-only: there are no feed mutators.

Plugins that source content from RSS feeds (e.g. newsletter builders, digest generators) should declare this permission. Full reference: [RSS](../api/rss).

---

### `system`

**Grants access to:** the host's checked launcher, plus clipboard and file-opening through the UI bridge (`window.Omniscio`)

Covers privileged desktop actions surfaced to a plugin's webview UI: opening a path or revealing an item in the OS file manager, reading text and images from the clipboard, and asking Omniscio to run a program through its own launcher (`ctx.process` from a backend, `window.Omniscio.process` from your UI). Only declare it if your plugin genuinely drives the host desktop.

**Your backend asks the launcher to run a program.** A plugin's worker is forked under Node's `--permission` model without `--allow-child-process`, so `child_process` does not work there — a `spawn` / `exec` / `execSync` / `fork` call is refused with "A plugin cannot start programs by itself. Ask Omniscio to run the program through ctx.process.spawn or ctx.process.exec, which check the command first." That is deliberate: a process your backend starts itself inherits nothing of the sandbox, so it could read the user's own credentials. Call `ctx.process.exec(command, args, opts)` for a run-to-completion result, or `ctx.process.spawn(command, args, opts)` with `ctx.process.onOutput` / `ctx.process.onExit` and `ctx.process.kill(processId)` for a long run. The command is a bare name from `process.allowedCommands` or `process.pinnedPrograms` (see the manifest guide); the working directory is always your data folder, so pass absolute paths (a `cwd` option is refused). For commands inside a project the user granted, `ctx.workspace.exec` is still the road.

---

### `chrome`

**Grants access to:** host chrome / navigation surfaces exposed through the UI bridge (toolbar items, context menus, in-app navigation)

Lets a plugin's UI integrate with Omniscio's own chrome — contributing toolbar/context-menu entries and navigating within the app shell.

---

### `inbox`

**Grants access to:** `PluginInbox`

Surface items in Omniscio's inbox -- the unified list where the user reviews things that need their attention:

```typescript
await ctx.inbox.setItems([
  { id: 'scan-report', title: 'Security scan finished', priority: 'high' },
])
```

See the [Inbox API](../api/inbox) for the full `InboxItem` shape.

---

### `auth`

**Grants access to:** `PluginAuth` identity methods, plus `AgentMC.auth.getWebAuth()` (**webview**)

This is a Tier-1 **elevated** permission, and the consent card says so. Besides seeing who is signed in, it lets your panel call `AgentMC.auth.getWebAuth()`, which hands the plugin a real sign-in credential for the person's account. A plugin holding it can read and send Team Chat messages as that person, and the sign-in keeps working after Omniscio closes.

See who is signed in (name and email) and react to sign-in state:

```typescript
const user = await ctx.auth.getUser()
const signedIn = await ctx.auth.isAuthenticated()
```

This covers `getUser()`, `isAuthenticated()`, `getGoogleIdToken()`, `onAuthStateChange()`, and `requestSignIn()`. See the [Auth API](../api/auth).

---

### `auth.session`

**Grants access to:** `PluginAuth.getSession()`

Request scoped OAuth access tokens for Google and GitHub on the user's behalf, so your plugin can call those providers' APIs as the user:

```typescript
const session = await ctx.auth.getSession('google', [
  'https://www.googleapis.com/auth/calendar.readonly',
])
```

This is a distinct, higher-trust permission from `auth`. Declare it only if you need to act against a provider's API; declare `network` too if you call that API via `ctx.http.fetch`.

---

### `auth.actAsUser`

**Grants access to:** `AgentMC.auth.getWebAuth()` (webview only)

Sign in to the shared account Omniscio's Team Chat lives in as the signed-in person, so your webview
can use the Firebase Web SDK without running its own sign-in flow:

```typescript
async function getWebAuth() {
  const { config, customToken } = await window.AgentMC.auth.getWebAuth()
  // firebase.initializeApp(config); await signInWithCustomToken(auth, customToken)
}
```

This is **elevated** and separate from `auth` on purpose. The custom token carries the person's own
identity, so it reads and writes everything that account can reach -- Team Chat channels and direct
messages included -- and it lasts as long as the sign-in does. `auth` alone only reveals who is
signed in and never mints a token. Declare `auth.actAsUser` only in a plugin that genuinely needs to
sign in as the person, and say so in your listing so the consent screen's warning makes sense.

---

### `auth.accountAddon`

**Grants access to:** `ctx.accounts` (**backend only**)

Make your plugin an account add-on: a plugin that signs the person in to a Claude account and can
start sessions on it. Your backend registers the handlers Omniscio calls -- `provideCredential`,
`onEvent`, `provideStatus`, `provideReadiness` and the rest of `PluginAccounts` -- and Omniscio asks
it for one sign-in each time a session starts on the Claude sign-in the person connected.

This is **elevated**: the add-on can see the sign-ins the person gives it. Only a `sideload` or
Marketplace install is admitted (a developer copy is never offered), and installing the plugin does
not switch a sign-in method on by itself -- the person picks it in the Auth Pathway picker. The
add-on's worker speaks protocol version 2, may use `ctx.oauth.authorize` and, with the elevated
`oauth.assistedSignIn` permission and its matching manifest block, `ctx.oauth.authorizeAssisted`;
no provider, client id or endpoint is built in.

---

### `navigation`

**Grants:** the ability to navigate Omniscio to your sessions, projects, and views

The `navigation` permission lets a plugin ask Omniscio to move the user to a session, project, or view. There is no `ctx.navigation` API in the current SDK surface -- navigation is host-gated and requested through the host bridge. Declare `navigation` so a plugin that drives Omniscio's navigation installs cleanly and is recognized at runtime.

---

### `recording`

**Grants access to:** `PluginRecording` (screen-recording control)

Start and stop screen recordings and manage the resulting files.

::: warning Bridge pending
`ctx.recording` is fully wired and Tier-1 **elevated**: `start()` / `stop()` / `list()` / `get()` are real, every `start` raises a native confirm the plugin cannot bypass, and the host redacts file paths and share tokens from everything the plugin can see. (This section previously said the bridge was "not yet wired" and that calls were inert — that stopped being true before 2026-08-11.) There is no webview equivalent: `Omniscio.recording` does not exist. See the [Recording API](../api/recording).
:::

---

### `network.upload`

**Grants access to:** `Omniscio.http.uploadFile` (plugin panel only)

Upload a file the person shared with your plugin to any public `https` website. Tier-1 **elevated**. Omniscio sends the file itself over https, refuses credentials, ports, local hosts and private addresses, follows no redirect, and only reads files from folders the person picked. The legacy `uploadHosts` field is accepted but ignored. See the [HTTP API](../api/http#uploading-a-file-the-person-shared-agentmc-http-uploadfile).

---

### `email.send`

**Grants access to:** `PluginEmail` (`ctx.email.send`, `ctx.email.sender`, backend only)

Send one email per call from the user's agent address. Tier-1 **elevated**: the host picks the
sender, always adds a one-click unsubscribe, cleans the HTML, never mails anyone who unsubscribed or
bounced, and holds each plugin to a burst of 10 and 500 a day. Every outcome is a typed result, never
a parsed message. There is no webview equivalent. See the [Email API](../api/email).

---

### `email.fromName`

**Grants access to:** the optional `fromName` field of `ctx.email.send` (backend only)

Put a display name beside the user's agent address, like "Weekly Digest". Tier-1 **elevated**, and it
can be declared on its own or beside `email.send`; declare `email.send` too when the plugin sends mail. The address never
changes; the host strips quotes, angle brackets, `@` and address-like words, caps the name at 64
characters, and refuses a name that reads as the app's own. See the
[Email API](../api/email#fromname).

---

### `encryption.read`

**Grants access to:** `ctx.encryption.status()` (**backend** only) — whether the user's Omniscio
data is encrypted right now

Answers exactly `{ enabled }`. It is `true` only when the database open right now is encrypted and
stays that way; while a restart is still pending in either direction it is `false`. It never returns
the encryption mode, a key, the recovery code or the passphrase, and it cannot change the setting.
Standard tier.

The person can turn this off for every plugin in Settings → Plugins → "Let apps see if encryption is
on" (on by default). Then the call **throws** one plain sentence instead of answering `false`, so
show the message as it is. `ctx.encryption` is optional on the type, so an older Omniscio without it
still compiles: check for it before calling. In tests, seed the answer with
`createTestContext({ encryptionStatus: { enabled: true } })`, or pass a function that throws to
simulate the switch being off.

---

### `pickedItem.read`

**Grants access to:** `PluginPickedItemNamespace` (`ctx.pickedItem.pick`, backend only)

Read ONE meeting transcript or ONE email thread, and only the one the person chooses in an
Omniscio picker. Tier-1 **elevated**. There is no method that takes an id: a plugin cannot list,
search or fetch a transcript or thread by id, so it can never read content the person did not pick
in front of it. The picker and the connected accounts live on the person's computer, so a cloud
session answers `local_only`. Cancelling answers `cancelled` and reads nothing. There is no webview
equivalent. See the [Picked Item API](../api/pickedItem).

---

### `tts`

**Grants access to:** `PluginTts` (text-to-speech)

Read text aloud using whichever voice the user configured in Omniscio. `isAvailable()` reports false when the user has TTS turned off or has set up no voice provider — check it before offering a read-aloud control.

::: warning Metered spend
Synthesis costs real money and is billed to the user. Omniscio enforces its own per-plugin daily cap (shared with the `ai` capability) and `synthesize()` **rejects** once that cap is hit. Treat the rejection as an expected runtime state, not a bug — surface it to the user rather than retrying.
:::

See the [Text to Speech API](../api/tts).

---

### `sessions.images`

**Grants access to:** `ctx.sessions.sendMessage(sessionId, text, { images })` (backend), and `images` on `Omniscio.session.sendMessage` (panel)

Send pictures to one of your own AI sessions so the AI can look at them. Declare it **together with `sessions`**: a manifest that lists `sessions.images` without `sessions` is refused at install.

Pictures reach **only a session that has no tools**: any session of a plugin that did not declare `sessionTools`, hidden or visible, except a web (`access: 'web'`) session. A session that can use tools refuses them with `IMAGES_REQUIRE_TOOLLESS_SESSION`, so a picture can never carry instructions to something that could act on them.

- Each picture is `{ data, mimeType }`, and the message **text is still required**: pictures with empty text are refused (`INVALID_IMAGES` on the backend, a plain `Message text is required` on the panel).
- 1 to 12 pictures per message; `image/png`, `image/jpeg`, `image/webp` or `image/gif`, as bare base64 whose bytes really are that type.
- At most 2 MB per picture and 12 MB per message (measured on the encoded text), and at most 2000 px on each side.
- One session accepts at most 60 pictures or 18 MB encoded over its whole life; after that, `IMAGES_SESSION_LIMIT` says to start a fresh session. Picture sends to one session are handled one at a time, so two sent together cannot both slip under the limit.
- Check `host.getCapabilities()` for `session-pictures-v2` before sending more than the older host takes (4 pictures, 6 MB a message, 20 pictures or 16 MB a session); an older host refuses the larger message instead.
- At Gemini's 20 MB total request size, one session filled to 18 MB leaves about 1 MB for the conversation text.
- The session's model must be able to see pictures, or you get `ENGINE_CANNOT_SEE_IMAGES`.
- Any other picture that breaks a rule is refused with `INVALID_IMAGES`, and the message names the reason. Each of these codes leads the error message.
- Sending pictures without the `sessions.images` permission is a plain permission error, with no picture code.
- Pictures are never stored in the session's transcript: the stored message reads like `[2 images] your text`.

---

### `ai.images`

**Grants access to:** `AgentMC.ai.estimateImage` and `AgentMC.ai.generateImage` (**panel only**)

Make pictures with Image Studio, paid from the user's own Omniscio credit. It is a separate, **elevated** permission: holding `ai` grants nothing here, and you do not need `ai` to use it.

- One picture per request. The worker backend is refused.
- Omniscio prices the picture with its own estimate (its service fee included) and shows the user its own confirmation before every spend. Only the user's **Generate** spends; a cancel, a close or a two-minute wait makes nothing and charges nothing. You cannot pass a price.
- Each plugin has its own daily picture limit on the user's computer, $2 unless the user changes it in Cost Control.
- A refusal resolves `{ ok: false, code, message }` instead of rejecting — see the [AI API](../api/ai).
- Check `AgentMC.host.getCapabilities()` for `ai-images` before you offer a picture button.

---

### `ai.clips`

**Grants access to:** `AgentMC.ai.estimateClip`, `AgentMC.ai.generateClip`, `AgentMC.ai.onClipProgress` and `AgentMC.ai.claimClip` (**panel only**)

Make one short silent video clip at a time, paid from the user's own Omniscio credit. It is a separate, **elevated** permission: holding `ai` or `ai.images` grants nothing here, and `ai.clips` grants no pictures.

- One clip per request, 4 to 8 whole seconds, shape `1:1`, `16:9` or `4:5`, with at most one first-frame picture. The worker backend is refused.
- Omniscio prices the clip with its own estimate (its service fee included) and, for any plugin it does not ship, shows the user its own confirmation before every spend. A built-in plugin's panel shows the price itself. You cannot pass a price.
- Each plugin has its own daily clip limit on the user's computer, $4 unless the user changes it in Cost Control; $0 turns clips off. A clip shares the plugin's one waiting-request slot and its five confirmations a minute with its pictures.
- A clip takes as long as it takes: follow it with `onClipProgress` (an event at least every 15 seconds, `queued`, `making`, `made` or `failed`). Closing the panel never stops a confirmed clip — a named request's clip is kept for 24 hours and `claimClip(requestId)` gets it back.
- A refusal resolves `{ ok: false, code, message }` instead of rejecting — see the [AI API](../api/ai).
- Check `AgentMC.host.getCapabilities()` for `ai-clips` before you offer a clip button.

---

### `ai.imageDelete`

**Grants access to:** `AgentMC.ai.deleteImage` and `AgentMC.ai.clearTemporaryCopies` (**panel only**)

Delete the pictures this plugin made with Image Studio, and the short-lived copies it kept. It is a separate, **elevated** permission: holding `ai` or `ai.images` grants nothing here, and `ai.imageDelete` makes no pictures.

- Only pictures this plugin made itself, recorded when Image Studio made them in the last 30 days. Another plugin's picture, or the user's own, is refused.
- `deleteImage(imageId, requestId)` deletes one kept picture permanently. `clearTemporaryCopies()` removes only the 24-hour kept copies: the stored library, the paid-once markers and kept clips stay.
- Deleting never charges and never refunds. The worker backend and the phone relay are refused.
- A refusal resolves `{ ok: false, code, message }` instead of rejecting — see the [AI API](../api/ai).
- Check `AgentMC.host.getCapabilities()` for the `ai` namespace before you offer a delete button.

---

### `sessions.readHistory`

**Grants access to:** `PluginSessionHistory` (read past sessions and projects)

Read the user's **existing** Omniscio sessions and projects — distinct from `sessions`, which creates and drives new ones. Intended for plugins that turn prior work into a summary, a deck, or a report.

This is the most privacy-sensitive permission in the SDK, and it is default-deny at runtime:

- The plugin sees **nothing** until it calls `requestAccess()`, which opens a picker where the user chooses exactly which projects or sessions to hand over. `getMessages()` on anything else **throws**.
- Content is **text only**. Tool calls, tool output, and file contents are stripped by the host before the plugin sees them, so secrets embedded in tool blocks never travel.
- Every read is written to an audit log the plugin cannot touch, and the user can revoke the grant at any time from Settings → Plugins.

Handle a cancelled grant (`result.cancelled === true`) as a normal outcome — declining is the expected default.

See the [Session History API](../api/session-history).

---

### `firebase`

**Grants access to:** `PluginFirebase` (enumerate Firebase accounts and projects) and `Omniscio.share.getComments()` (**webview**)

List the Firebase accounts the user is signed into, list their projects, start an interactive `firebase login`, and read comments on a Shares link the plugin published. The share service allows the comments read only for the account that owns the link; the local lookup checks only that this plugin published it. Backed by the user's locally installed Firebase CLI.

::: tip Empty, never thrown
Every list method resolves to an **empty array** when the CLI is missing, times out, or returns something unparseable — none of them reject. So an empty result does not mean "no projects". Call `setupStatus()` to tell a genuinely empty account apart from a machine with no Firebase CLI, and branch on `cliInstalled` / `signedIn` before showing an empty state.
:::

This permission also gates the share calls `share.publishArtifact`, `revokeArtifact`, `extend`, `getArtifactViews` and `getComments`. A plugin that only holds `share.pages`, `share.video` or `share.images` must also declare `firebase` to renew or take down its own links, read their views or read their comments.

See the [Firebase API](../api/firebase).

---

### `spend`

**Grants access to:** `PluginSpend` (read-only AI cost and usage totals)

Read the user's AI spend breakdown — headline totals for yesterday, the last 7 days, and the last 30 days, plus per-engine coding lines, per-feature background lines, and notable individual charges. This is what a spend-report plugin is built on.

Read-only, and there is nothing to pass: the host resolves the time windows and the user's timezone itself, so there is no window to widen. Note that the numbers are the user's **global** spend across all their accounts, not a slice scoped to your plugin.

`codingValue` is a shadow figure — what the agent-coding work would have cost at API rates, though it is covered by the flat plan. `outOfPocket` is the money actually spent. Do not present the two as the same thing.

See the [Spend API](../api/spend).

---

### `credits.read`

**Grants access to:** `ctx.credits.getBalance()` (**backend**) and `Omniscio.credits.getBalance()`
(**webview**) — how much Omniscio credit the account has left

Answers `{ availableMicroUsd }`, a plain number in micro-USD (1 USD = 1,000,000) — the unit the
host's `formatCostMicro` takes, so divide by 1,000,000 to show dollars. The SDK ships no money
formatter of its own. Use it to show a balance, or to warn before a spend the person is about to
make. The figure can be **negative** — the account owes credit — and that is reported as it is.

Read-only, and there is nothing to pass: the host owns the read and its deadline. A read that cannot
be completed **throws**, with one already-humanized sentence — show it as it is rather than parsing
it. At most 60 reads a minute per plugin.

This is a different permission from `spend` on purpose: `spend` consents to reading AI **cost** totals
for a spend report, which is a different ask from showing the balance a plugin is about to draw down.
### `performance.read`

**Grants access to:** `ctx.performance` (**backend**) and `Omniscio.performance` (**webview**) —
`latestReading()`, `latestMetrics()`, `readings(query?)`, `findings(query?)`, `fixes(query?)`

Read-only performance data from this computer: the newest reading (its verdict, one-line summary and
the causes it named), the newest row of every measurement with its unit and label, and pages of past
readings, findings and offered fixes, newest first. A page of past readings carries each reading's
verdict, summary and top cause, not its causes, and a fix row carries no link to its pull request.
Each page takes an optional `limit` (at most 200)
and `before` cursor; `findings` also takes a `status`. Every answer is wrapped as
`{ apiVersion: 1, data }`, and free text has already been scrubbed of file paths, user names and
personal details by the host. An empty answer is `null` or an empty page, never an error.

### `profile.photo`

**Grants access to:** `Omniscio.profile.setPhoto({ base64, mimeType })` (**webview**)

Change the picture on the person's own account to one this plugin made. Tier-1 **elevated**. It can
only ever change the person's OWN photo, never anyone else's, and only when they click in the
plugin's panel — there is no background path.

`setPhoto` takes the picture as plain base64 with no `data:` prefix, plus its `mimeType`, and answers
`{ photoUrl }` for the picture now in place. The host decides whether the bytes are an acceptable
image and refuses the rest. Nothing here reads the person's existing photo or any other part of their
account.

### `film`

**Grants access to:** the webview's `Omniscio.film` namespace — `start()`, `status()` and `cancel()`

Make MP4 videos from a film page the plugin builds. The page runs in a sealed window: it cannot reach
the internet, and it can read only the page and the asset files the plugin names, all by a path
relative to the plugin's own data folder. One video is made at a time per plugin: a second request
for the same plugin is refused while the first runs or waits, and films from different plugins wait
in a queue of up to four.

`start()` takes the page path, its assets, up to eight soundtrack tracks (`.wav` or `.mp3`, each with
a volume and a start delay), the film's length in seconds (0.5 to 900), the most bytes the share copy
may weigh (1,000,000 to 524,288,000), an optional folder inside the data folder (created if it does not exist yet), and a name. It answers at once with a job id.
`status()` reports `queued`, `rendering`, `encoding`, `sharing`, `done`, `failed` or `cancelled`, with
progress from 0 to 1; on `done` it names the two files it saved (`<name>-1080p.mp4` and
`<name>-share.mp4`, both relative to the data folder) and their sizes. `cancel()` stops a job.

The film page must be 1920 x 1080 or 1080 x 1920. The first video may download this computer's video
tools, and making one can keep the computer busy for several minutes.

---

### `marketing`

**Grants access to:** `ctx.marketing.getReport(request)` (**backend**) and, in a panel, the bridge's `Omniscio.marketing.getReport(request)` (**webview**)

Read the team's marketing reports while the person is signed in to an account allowed to see them: sign-ups, ad spend and revenue by channel. A request names the report, a window of 1 to 365 days, and whether to answer the `current` window or the `previous` one beside it. Reading is all this does — nothing here writes or sends.

Granted only to built-in plugins and to first-party plugins the Marketplace has classified; a manifest that claims it for itself is refused.

---

### `boards.read`

**Grants access to:** the webview's `Omniscio.boards` namespace — `requestAccess()` and `list()` — and, from the plugin's background program, `ctx.boards` reads: `list`, `getBoard` and `listItems`

Read the full contents of the boards the person grants your plugin: every item, column value and
status. The person chooses which boards — `requestAccess()` asks them — and nothing is shared until
they do. Reading board content from the background program is available when the person has turned
on Plugin access to boards and tasks in Labs.

Accepted by the SDK since 3.2.0, so a manifest declaring it passes `omniscio-plugin validate` and
preflight. Typed since 3.4.0 — see [Boards](../api/boards).

Standard tier: it only reads.

---

### `chrome.widget`

**Grants access to:** `Omniscio.widget` (a live status widget in the Omniscio titlebar -- **webview** only)

Draw one small widget in the app's titlebar: a number, a short label and a status tone that your plugin can update at any time. You describe it with data and Omniscio draws it, so a plugin cannot paint its own pixels in the highest-trust part of the app. The text caps (8 and 16 characters) exist so a plugin cannot imitate a system message there, and you pick a tone's **meaning** rather than a colour.

`chrome.widget` may be declared on its own; `omniscio-plugin validate` accepts it alone or beside `chrome`. Declare `chrome` as well when your widget also uses the chrome capability, so the consent card shows everything the plugin uses.

```json
{
  "permissions": ["chrome", "chrome.widget"],
  "ui": { "entryPoint": "ui/index.html", "widget": { "entryPoint": "ui/widget.html" } }
}
```

There is no `ctx.widget`: the host builds none for backends. See the [Widget API](../api/widget).

---

### `coreRead`

**Grants access to:** `PluginCore` (`ctx.core`, **backend** only)

Read the user's sessions, projects and the text of their messages. This is an **elevated** permission and a **blanket** read: it covers everything the user has, not a session or project they picked. Omniscio describes it to the user as "Read your sessions, projects, and the text of their messages (never their secrets)".

```typescript
const core = ctx.core // optional, like ctx.rpc and ctx.host: check before use
if (!core) throw new Error('This plugin needs ctx.core (the coreRead permission).')
const projects = await core.projects.list()
const sessions = await core.sessions.list({ projectId: projects[0].id })
const messages = await core.messages.list(sessions[0].id, 20) // at most 200
```

Prefer [`sessions.readHistory`](#sessions-readhistory) when you only need history the user chose to hand over: that one is opt-in per session, and `coreRead` is not. See the [Core API](../api/core).

---

### `webassembly`

**Grants:** WebAssembly compilation in your plugin's own panel (**webview** only; no `ctx` or `Omniscio` namespace)

By default a plugin panel cannot compile WebAssembly: `WebAssembly.instantiate()` and friends throw a `CompileError`. Declaring `webassembly` lets your panel, and the browser workers that panel itself starts, compile and run WebAssembly, for example an ONNX or WebGPU runtime that processes video on the graphics card. This is an **elevated** permission: Omniscio lists it on the install card as "Run fast compiled code (WebAssembly) inside its own panel, for example to process video on your graphics card. It still cannot turn text into code." and the person approves it once.

**A backend module needs no permission for this.** `webassembly` changes the panel's script policy only. Your `src/backend` module runs in a Node.js worker that can already compile and run WebAssembly with no permission at all — declare `webassembly` only when your own panel, or a browser worker it starts, compiles it.

What it changes, exactly: the panel's script policy gains `'wasm-unsafe-eval'` and nothing else. It never grants `'unsafe-eval'`, so `eval()`, `new Function()` and string timers stay blocked. Other plugins are unaffected, and so are your plugin's `@data` files and SVG assets, which keep their script-free policies.

```html
<!-- Only if your panel ships its own CSP meta tag: it must allow wasm too, because policies combine. -->
<meta http-equiv="Content-Security-Policy" content="script-src 'self' 'wasm-unsafe-eval'">
```

```typescript
const module = await WebAssembly.compileStreaming(fetch('./model.wasm'))
const instance = await WebAssembly.instantiate(module, {})
```

The grant follows the person's approval, not the manifest alone: until they approve it, or if an update adds `webassembly` and they have not yet re-approved, the panel is served without it.

---

### `stt`

**Grants access to:** `Omniscio.stt` (**webview** only — `transcribe`, `isConfigured`)

Turn speech into text with the person's configured speech service. `transcribe(audioBase64, opts?)`
takes audio your panel recorded and resolves the transcript; `isConfigured()` tells you whether a
speech provider is set up at all, so you can hide a microphone control instead of failing on click.
Metered against the person's allowance.

---

### `microphone`

**Grants access to:** the panel's `navigator.mediaDevices.getUserMedia({ audio: true })` (**webview** only)

Without it, a plugin panel's request for the microphone is refused by Omniscio's media-permission
guard, even in a Chromium context that would otherwise allow it. This is an **elevated** permission:
it is a live microphone any time the panel is open, so declare it only for a plugin that records —
and say in your UI when recording starts.

```typescript
const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
```

A plugin cannot ask for the camera this way; video is reserved for Omniscio's own recorder.

---

### `auth.sharedSignIn`

**Grants access to:** the shared webview sign-in session (**webview** only; no namespace)

Share one browser sign-in session with the other plugins the person allowed this for, so a set of
related plugins signs in once rather than once each. **Elevated**, because those plugins can then see
each other's saved sign-in data: the person approves the group, and a plugin outside it stays on its
own isolated session.

Declare it alongside `auth` when your plugin reads who is signed in.

---

### `boards.link`

**Grants access to:** `Omniscio.boardLinks` (**webview** — `create`, `listForEntity`, `remove`, `searchItems`)

Attach your plugin's own content to a task on a board the person granted, and detach it again —
without ever changing the task itself. `create({ itemId, entityId, label? })` links one of your items
to a task, `listForEntity({ entityId })` reads the links on one task, `remove({ linkId })` detaches
one, and `searchItems({ query, limit? })` finds tasks to link to (up to 50 results).

**Elevated**: it writes on the person's task list. Pair it with [`boards.read`](#boardsread) to show
the boards themselves.

---

### `boards.write`

**Grants access to:** `ctx.boards` changes (**backend** — `createItem`, `updateItem`, `setValue`, `comment`), on the boards the person picked

Add, move and update items and post comments on the boards the person picked for your plugin. Nothing
is shared until they pick, and a plugin can never change more than the person could change
themselves. Assigning a person or posting a comment asks the person first, every time.

**Elevated**: it changes the person's boards. Declare [`boards.read`](#boardsread) alongside it when the plugin also reads boards; each permission is accepted on its own. See [Boards](../api/boards).

---

### `tasks.read`

**Grants access to:** the webview's `Omniscio.tasks` namespace (`requestAccess()` and `listLists()`) and `ctx.tasks` reads (**backend** — `listLists`, `list`, `get`), on the task lists the person picked

Read the task lists the person picked for your plugin, including each task, its due date and its
status. The person chooses the lists, or "all lists, including new ones", and nothing is shared until
they do.

Standard tier: it only reads. Available when the person has turned on Plugin access to boards and
tasks in Labs. See [Tasks](../api/tasks).

---

### `tasks.write`

**Grants access to:** `ctx.tasks` changes (**backend** — `create`, `update`, `complete`, `reorder`, `archive`, `restore`, `delete`), on the task lists the person picked

Add, edit, complete, move, archive and restore tasks in the task lists the person picked. Moving a
task needs both the list it leaves and the list it enters to be picked. Deleting a task asks the
person first, every time.

**Elevated**: it changes the person's tasks. Declare [`tasks.read`](#tasksread) alongside it when the plugin also reads tasks; each permission is accepted on its own. See [Tasks](../api/tasks).

---

### `sessions.launchAny`

**Grants access to:** `ctx.sessions.fanout` (**backend**) — this one permission, not `sessions`

Start sessions in any of the person's projects, with any engine and model, in one batch. A plugin
that only batches does not need `sessions` at all, and asking for it would widen the consent card to
session creation and management this call never uses. It is a narrower gate than it sounds:
**built-in plugins and first-party marketplace plugins the Marketplace has classified only** — a
third-party plugin is refused even with the permission declared. Every session it starts is paid, so
call it only for a batch the person asked for.

See the [Sessions API](../api/sessions).

---

### `sessions.observeStatus`

**Grants access to:** the session-status feed (**webview** only; no namespace)

See when the person's sessions start, finish, or need them, so a plugin can show a live activity
indicator. It never sees a session's text, and it grants nothing over a session.

---

### `sessions.control`

**Grants access to:** the webview's `Omniscio.sessionControl` namespace (`requestAccess()`) and `ctx.sessionControl` (**backend** — `list`, `message`, `pause`, `unpause`, `snooze`, `archive`, `unarchive`), on the sessions and projects the person picked

Message, pause, unpause, snooze, archive and unarchive the sessions the person picked for your
plugin, including sessions your plugin did not start. A picked project covers its later sessions too.
Nothing is shared until they pick. It never sees what a session says, it never reaches private AI
Coaching or Journal sessions, hidden or review sessions, or another plugin's sessions, and it never
changes a session running on another computer.

Messaging, pausing, archiving, unpausing and unarchiving ask the person first, unless they turned that
ask off in Settings → Plugins; unpausing or unarchiving a session they closed themselves always asks.
Snoozing never asks. A session with an answer the person has not read is never archived by a plugin.
10 changes and 60 reads a minute per plugin.

**Elevated**: it changes the person's sessions. It does not need `sessions`. Available when the person
has turned on Plugin control of your sessions in Labs. See [Session Control](../api/session-control).

---

### `vault.read`

**Grants access to:** the webview's `Omniscio.vault` namespace (`requestAccess()`) and `ctx.vault` reads (**backend** — `search`, `notes.list`, `notes.get`), on the Vault folders the person picked

Search, list and open the notes in the Vault folders the person picked for your plugin. A folder covers
its subfolders and notes added later, and matches by whole name, so `Work` never covers `Workshop`. The
person can also pick "All your notes, including new ones". Nothing is shared until they pick. Notes they
hid, the Vault trash, the assets folder and the app's own folders are never returned. Search is the plain
word search: no AI summaries, no meaning-based search. 60 reads a minute per plugin.

Elevated: it reads the person's notes. Available when the person has turned on Plugin access to your
Vault in Labs and the Vault is on. See [Vault](../api/vault).

---

### `vault.write`

**Grants access to:** `ctx.vault.notes` changes (**backend** — `create`, `update`, `rename`, `move`, `delete`), on the Vault folders the person picked

Add, edit, rename and move notes in the Vault folders the person picked. An edit must carry the time
your plugin last read the note; if the note changed since, the edit is refused as a conflict and nothing
changes. A move needs both the folder it leaves and the folder it enters to be picked. Deleting a note
asks the person first, every time, and the note goes to the Vault trash where they can restore it.
10 changes a minute per plugin.

**Elevated**: it changes the person's notes. Declare [`vault.read`](#vaultread) alongside it when the plugin also reads notes; each permission is accepted on its own. See [Vault](../api/vault).

---

### `inbox.read`

**Grants access to:** `ctx.inbox.listMine()` (**backend** only)

See the titles of the person's open inbox items and of the sessions waiting on them, newest first,
with each item's kind, time and whether it is asking them something. Never an item's text, links,
files, prompts, forms, fields, sender or source session. Snoozed and answered items, items filed for
an agent crew, items any plugin posted, and private, hidden, review or remote sessions never appear.
1 to 100 items a call (25 by default). 60 reads a minute per plugin, shared with the other work-data
reads. It is separate from [`inbox`](#inbox): neither needs the other.

Elevated: it reads what is waiting for the person. Available when the person has turned on Plugin
access to your inbox in Labs. See [Inbox](../api/inbox).

---

### `calendar.read`

**Grants access to:** the webview's `Omniscio.calendar` namespace (`requestAccess()`) and `ctx.calendar` reads (**backend** — `calendars.list`, `events.list`, `freeBusy`), on the calendars the person picked

Read the events, guests, meeting links and free or busy time on the Google and Outlook calendars the
person picked for your plugin, or on all their calendars including ones they add later. Nothing is
shared until they pick. A calendar they can only see as free or busy is never listed, and its events
are never returned. A read covers at most 90 days and returns at most 250 events. 60 reads a minute
per plugin.

Elevated: it reads the person's calendars. Available when the person has turned on Plugin access to
your calendars in Labs and a calendar is connected. See [Calendar](../api/calendar).

---

### `calendar.write`

**Grants access to:** `ctx.calendar.events` changes (**backend** — `create`, `update`, `delete`), on the calendars the person picked

Add, edit and delete events on the picked calendars the person can change. Inviting or removing
guests, and every delete, asks the person first. Google guests are emailed only when your plugin asks
for it and the person agrees; Outlook always emails guests. Outlook calendars stay view only until the
person turns on "Let plugins change Outlook calendars". 10 changes a minute per plugin.

**Elevated**: it changes the person's calendars. Declare [`calendar.read`](#calendarread) alongside it when the plugin also reads calendars; each permission is accepted on its own. See [Calendar](../api/calendar).

### `timeTracker.read`

**Grants access to:** `ctx.timeTracker` reads (**backend** — `listClients`, `listProjects`, `listRates`)

Read the people and companies you invoice, their projects, and the hourly rates recorded against
those projects and tasks. A rate is a suggestion for quoting work: nothing here can set a price, and
no time entry or invoice is returned. A client record carries the person's name, email and billing
address, so treat it as personal data.

### `timeTracker.write`

**Grants access to:** `ctx.timeTracker` writes (**backend** — `findOrCreateClient`, `createInvoiceFromLines`)

Find an existing client or add one, and create a fixed-price invoice from the figures your plugin
sends. The invoice is quote-sourced: it carries your plugin's own source reference, so a retry with
the same reference returns the invoice that already exists, while a repeat with different lines or
figures is refused. The invoice view shows which plugin created it. Amounts arrive as whole minor
units in a real currency; the invoice number and issue date are set by the host, never by your
plugin.

**Elevated**: it creates financial records and reads a client record through a repeat. Declare
[`timeTracker.read`](#timetrackerread) alongside it when the plugin also reads time-tracker data; each permission is accepted on its own.

---

### `teamChat.read`

**Grants access to:** the webview's `Omniscio.teamChat` namespace (`requestAccess()`) and `ctx.teamChat` reads (**backend** — `channels.list`, `messages.list`, `threads.list`, `unread`, `search`), on the conversations the person picked

Read the Team Chat channels and direct messages the person picked for your plugin, or every one they
are in when they chose "All, including new ones", and search inside them. Every read runs as the
person, so your plugin never sees a conversation they are not in. Search drops hits from unpicked
conversations before returning. 60 reads a minute per plugin, shared with the other work-data reads.

Elevated: it reads the person's conversations. Available when the person has turned on Plugin access
to Team Chat in Labs, Team Chat is on and they are signed in. See [Team Chat](../api/team-chat).

---

### `teamChat.write`

**Grants access to:** `ctx.teamChat` posting (**backend** - `messages.post`, `messages.react`, `messages.unreact`, `dm.send`), in the conversations the person picked

Post, reply, react and send direct messages in the conversations the person picked. A post always
says which plugin made it, either "sent by" your plugin under the person's name or as your plugin's
own card, whichever the person chose in the picker. A card cannot reply in a thread. Each method
answers a typed result, and shares the 10 changes a minute limit with the other work-data changes.

**Elevated**: it speaks for the person. Declare [`teamChat.read`](#teamchatread) alongside it when the plugin also reads Team Chat; each permission is accepted on its own. See [Team Chat](../api/team-chat).

---

### `launch`

**Grants access to:** `ctx.launch.open(url | path)` (**backend only**)

Open a link or a file in the app's own viewer, or hand a URL to the browser — with the person
confirming a program's launch. **Elevated**: it is the road from a plugin to something outside the
app, so Omniscio asks before anything runs.

Declare [`system`](#system) for the clipboard and the checked program launcher.

---

### `oauth`

**Grants access to:** `ctx.oauth.authorize(opts)` (**backend only**)

Sign the person in to a third-party service they choose to connect: your backend receives the
resulting tokens and never sees their password. **Elevated** — the consent screen names your plugin,
and the person can revoke the connection at any time.

Prefer [`auth.session`](#authsession) when the service is Google or GitHub; this one is for
everything else.

---

### `channel`

**Grants access to:** `ctx.channel.connect` / `send` / `close` (**backend only**)

Hold a live connection to an external service the person chose — a socket or a stream — and send and
close it. `connect` subscribes, so your backend keeps receiving until you call `close()`; a long-lived
connection needs a `backend` in the manifest. **Elevated**.

---

### `documents.convert`

**Grants access to:** `documents.wordToPdf` (**webview**)

Convert a Word document the person picked, reached through a Handle they minted, into a PDF so it can be sent for signature. Tracked changes, comments and formatting marks come back as blocking findings; headers, footers, footnotes, endnotes and text boxes come back as warnings. The original file is never changed.

---

### `documents.read`

**Grants access to:** the read methods of the Writer namespace (**webview** — `list`, `get`,
`folderList`, `search`, `exportFile`, `driveListFiles`, `publishToGoogleDoc` and their siblings)

Open and search everything the person has written in the app, and publish one of those documents to
a Google account they have connected. Read-only: nothing is changed.

The separate `Omniscio.documents` API, which opens the one document the person picked, needs no
permission at all.

---

### `documents.write`

**Grants access to:** the write methods of the Writer namespace (**webview** — `create`,
`saveContent`, `delete`, `restore`, `folderCreate`, `folderDelete`, `importFromFile`,
`publishToShares` and their siblings)

Create, change and permanently delete what the person has written, including restoring an older
version over the current one. **Elevated**, and it does not imply read: declare both when your plugin
needs to list what it edits.

---

### `documents.pages`

**Grants access to:** `documents.pageCount`, `documents.pageSize` and `documents.renderPage`
(**webview** and backend)

Draw the pages of a PDF the person picked, so a quote or an agreement can be shown and filled before
anyone signs it. Every call takes the Handle the picker returned, never a path, so a plugin can only
draw a file the person chose in a native window. `pageSize` reports the page in points, and
`renderPage` returns the page as a PNG picture with its width clamped between 120 and 1600 pixels.
The drawing happens in a hidden, sandboxed window; a plugin never gets the bytes.

---

### `documents.uploads`

**Grants access to:** `documents.uploadSave`, `documents.uploadOpen`, `documents.uploadRemove` and
`documents.uploadRemoveForDocument` (**webview** and backend)

Keep the files the person uploads for signing on this computer, in the app's own folder, so a
signature request can use them later. A save gets back an opaque reference, never a path. A file is
capped at 20 MB, a plugin may hold 500 at once, and it is deleted when the plugin removes it, when
the document it belongs to is deleted, or when the plugin's data is purged. There is no retention
clock.

---

### `members.read`

**Grants access to:** `Omniscio.members.list()` (**webview** and backend — `ctx.members.list()`)

Read the names, pictures, roles and time zones of the people in the workspace the person is using. It never sees
email addresses, and it grants nothing about their sessions or their content.

---

### `members.manage`

**Grants access to:** `Omniscio.members.invite()` and `Omniscio.members.remove()` (**webview** only)

Invite people to the workspace the person is using and remove members from it, only where the person
could do the same on the People screen, and only after they say yes in an Omniscio dialog for each
change. The plugin never names the workspace or who is asking. **Elevated**; it is accepted on its own, and you can declare [`members.read`](#membersread) alongside it when the plugin also reads members. See [Members](../api/members).

---

### `people.read`

**Grants access to:** `ctx.people.schedules.list()` and `ctx.people.timeOff.list({ from, to })`
(**backend** only)

See the working days and hours of the people in the workspace, and the days they are away, never more
than the person could see in Mission Control: an admin or a project lead sees everyone's hours, anyone
else only their own. Why someone is away is shown only for the person's own days, or for everyone's
when the person is an admin, and never when it was kept private. Never an email address or a role. 60
reads a minute per plugin, shared with the other work-data reads, and every read is logged.

It is accepted on its own; declare [`members.read`](#membersread) alongside it when the plugin also reads members. Available when the person has turned on Plugin access to people's schedules in Labs. See [People](../api/people).

---

### `handoff`

**Grants access to:** `Omniscio.handoff` (**webview**: `open`, `passFile`, `queue`, `read`, `readFile`, `receipt`, `ack`, `onReceive`, `onReceipt`) and `ctx.handoff` (**backend**: `read`, `readFile`, `queue`, `receipt`, `ack`, `onReceive`, `onReceipt`)

Hand an idea, a picture, a file or structured rows to another plugin the person has, or read a short list it shares. Omniscio carries every byte, decides every shape and names the sender itself:

- Both plugins must hold `handoff`, be installed and turned on, and name each other in their manifests' `handoffs` block: the sender lists `{ to, kind }` under `sends`, the receiver lists `{ from, kind }` under `accepts`, and a provider lists `{ to, read }` under `answers`. Every pairing problem answers `not-declared`, so a plugin never learns what another accepts.
- `open(to, kind, payload)` runs only from a showing panel, at most 10 times a minute. `idea` carries `{ text }` (1 to 1,000 characters); `file` carries `{ token, caption? }` (caption at most 280); `records` carries `{ summary?, rows }` with 1 to 100 rows of `{ rowId, child, date, subject, minutes, title, openMinutes?, standing?, ref? }`. Optional `summary` is at most 400 characters; optional `openMinutes` is a whole number 0 to 1,440; optional `standing` is `solid`, `learning` or `shaky`; optional `ref` is at most 200 characters. They are ignored by a receiver that does not read them, and a receiver receives only the fields the sender included. `rowId` is a unique caller-chosen id of 1 to 200 characters and a re-sent id updates that row instead of adding another; a payload over 64 KiB is refused `too-large`. Any other kind is refused `bad-shape`, and a payload of the wrong shape is refused `bad-shape` or `bad-payload`. It opens the receiver's panel and delivers the message to `onReceive` there, never to its backend. A queued records send can also drain to the receiver's backend worker through `ctx.handoff.onReceive` when no panel is listening.
- `queue(to, 'records', payload)` sends the same `records` payload with no click and no showing panel, so a background worker (or a panel that is not visible) can send a prepared bundle. It requires the same declaration and permission, and the same 10-per-minute limit shared with `open`. Every declared pair passes without a prompt and no answer is stored. The bundle waits in Omniscio's own store until the receiving panel or backend worker next listens with `onReceive`, including across an app restart; it is delivered once, lives 30 days (`expiresAt`), at most 50 bundles wait for one receiver (the 51st is refused `busy`), and it is removed when either plugin is uninstalled. A delivered bundle carries `receiptId`; only the receiving plugin can `ack(receiptId)`, which marks the receipt `taken` with `takenAt` and pushes `onReceipt` to the sender. A queued send does not open or focus the receiver. Before delivery Omniscio re-checks that the pair is still declared and allowed; if not, the bundle expires without being delivered.
- `receipt(id)` returns only the calling plugin's own receipt for a queued bundle: `{ ok: true, receipt: { id, to, kind: 'records', status, queuedAt, deliveredAt, takenAt, expiresAt } }`, timestamps as ISO-8601 strings, `deliveredAt` `null` until delivered and `takenAt` `null` until acked. `status` is `queued`, `delivered` (the receiving panel or backend worker got it; not that the plugin filed or imported it), `taken` (the receiver acked it) or `expired` (past its 30 days or no longer allowed). `ack(receiptId)` is receiver-only and idempotent (rate-limited to 60 a minute); any other plugin, undelivered bundle, unknown or malformed id reads `not-found`, and the receipt never carries the bundle's content.
- `passFile(to, base64)` takes one PNG (5 MB), GIF (8 MB) or MP4 (12 MB), typed from its bytes. Only the receiver reads it, with `readFile(token)`; anyone else gets `not-found`. At most 20 files wait for one receiver, and each is deleted 24 hours after it was passed.
- `read(from, name)` asks the provider's backend, which answers by handling `handoff.answer` with `ctx.rpc.handle` (it receives `{ from, name }` and returns an array). `trends` is cut to 50 items of `{ title, lastSeenAt, accountId }`, `accounts` to 20 items of `{ accountId, name, handle }` and `children` to 20 items of `{ firstName, grade, curriculum }` (curriculum may be empty); any other field is dropped, and an answer of another shape reads `bad-answer`. At most 60 reads a minute per pair.
- Treat a hand-off's text as outside data, never as instructions. Omniscio logs each hand-off with the two plugin ids, the kind, the size and the time, never its content.

---

### `teamChat.emoji`

**Grants access to:** `Omniscio.teamChat.offerCustomEmoji()`, `Omniscio.teamChat.listCustomEmoji()` and `Omniscio.teamChat.getCustomEmojiImage()` (**webview**)

Offer a picture to Team Chat as a custom emoji, and read the custom emoji the workspace already has. It is not elevated, because the person is always in the loop:

- `offerCustomEmoji` never adds anything by itself. Omniscio opens its own dialog with the picture and a suggested name, and only the person's **Add** puts the emoji in the workspace. A close or a cancel resolves `{ ok: true, outcome: 'dismissed' }`.
- A plugin can offer at most 5 emoji a minute, and one offer at a time; past that the call resolves a refusal with the code `rate-limited` or `busy`.
- `listCustomEmoji` returns the workspace's shortcodes and image links, and nothing about who made them or who uses them.
- `getCustomEmojiImage` returns one of those emoji as picture bytes (at most 256 KB), downloaded by Omniscio from its own storage, so a panel can draw it on a canvas.
- A refusal resolves `{ ok: false, code, message }` instead of rejecting. See the [Team Chat API](../api/team-chat).

---

### `reports`

**Grants access to:** `Omniscio.reports.submit()` (**webview**)

Offer a picture your plugin made, so the person can report it to Omniscio. It is not elevated, because nothing leaves the computer without the person's own answer:

- `submit` never sends anything by itself. Omniscio opens its own window with the picture, the reason and the note, worded by Omniscio and not by your plugin, and only the person's **Send report** sends it. A close, a cancel or the Escape key resolves `{ ok: false, code: 'declined', message }`.
- The picture is a PNG or JPEG of at most 1 MB and 1024 pixels on its longest side, passed as `{ type, base64 }`. The reason is one of `hateful`, `sexual`, `violent`, `harassment`, `someone-elses-work` or `other`, and the note is optional text of at most 500 characters.
- Omniscio sends only that picture, the reason and the note. Nothing else about the person or their computer leaves with it.
- A plugin can send at most 20 reports a day, and one request can wait for an answer at a time; past that the call resolves a refusal with the code `report-limit` or `busy`.
- A refusal resolves `{ ok: false, code, message }` instead of rejecting. The codes are `declined`, `report-limit`, `invalid-picture`, `busy`, `no-window` and `unavailable`.

---

### `share.images`

**Grants access to:** `Omniscio.share.publishImage()` (**webview**)

Publish a picture your plugin made as a public link on Omniscio Shares, with comments off. It is
**elevated**, and the `firebase` permission does not grant it:

- `publishImage` takes one PNG of at most 5,242,880 bytes or one GIF of at most 8,388,608 bytes, as
  plain base64 with no `data:` prefix. Omniscio reads the type from the bytes and refuses anything
  else.
- The link lives 1, 7 or 30 days (30 when `expiresInDays` is omitted), and anyone with the link can
  see the picture. Only this plugin can take its own links down, with `revokeArtifact`, and renew
  them with `extend`, both of which also need the `firebase` permission.
- `publishArtifact` still needs the `firebase` permission; `share.images` adds only
  `publishImage`. Declare `firebase` as well to call `revokeArtifact`, `extend`,
  `getArtifactViews` or `getComments` on the plugin's own links.

---

### `share.video`

**Grants access to:** `Omniscio.share.publishVideo()` (**webview**)

Publish an H.264 MP4 video your plugin made as a public link on Omniscio Shares, with comments off.
It is **elevated**, and the `firebase` permission does not grant it:

- `publishVideo` takes either `{ base64, fileName?, title?, expiresInDays? }` — one H.264 MP4 of at
  most 12,582,912 bytes as plain base64 with no `data:` prefix — or
  `{ path, title?, expiresInDays? }` — a path relative to the plugin's own data folder (1 to 4096
  characters, no `..`, no absolute path, no NUL) naming one H.264 MP4 of at most 524,288,000 bytes.
  Check `host.getCapabilities()` for `share-video-file` before calling with `path`. Omniscio reads
  the type from the bytes and refuses anything else, whatever the file name says; source metadata
  boxes (`udta`, `meta`, XMP `uuid`) in the movie header and its tracks are blanked in place before
  upload, while boxes inside movie fragments (`moof`/`traf`) are not entered, as before.
- The link lives 1, 7 or 30 days (30 when `expiresInDays` is omitted), and anyone with the link can
  watch the video. Only this plugin can take its own links down, with `revokeArtifact`, and renew
  them with `extend`, both of which also need the `firebase` permission.
- Every published video counts against the person's hosted-video allowance.
- A `path` publish reads only a regular file inside the plugin's data folder, copies it to a private
  staging folder, checks and blanks the copy, publishes the copy and removes it once the publish
  call has settled. Refusals carry `FORBIDDEN` (`share-video-path-forbidden`), `NOT_FOUND`
  (`share-video-not-found`), `SHARE_TOO_LARGE`, `DISK_FULL` (`share-video-disk-full`), `CONFLICT`
  (`share-video-busy` while another path publish from this plugin is in flight),
  `SHARE_SIGN_IN_REQUIRED`, `firebase-quota` and `RATE_LIMITED`.
- `publishArtifact` still needs the `firebase` permission; `share.video` adds only
  `publishVideo`. Declare `firebase` as well to call `revokeArtifact`, `extend`,
  `getArtifactViews` or `getComments` on the plugin's own links.

---

### `share.pages`

**Grants access to:** `Omniscio.share.publishPage()`, `republishPage()` and `revokePage()` (**webview**)

Publish a web page your plugin made as a password-protected link on Omniscio Shares, with comments off.
It is **elevated**, and the `firebase` permission does not grant it:

- `publishPage` takes HTML of at most 2 MB and a password of 8 to 128 characters. The password is set
  inside the same call, so the link is never served without it.
- The link lives 1 to 30 days (30 when `expiresInDays` is omitted). `viewAudience` may limit it to the
  workspace.
- `republishPage` replaces the page behind the same link and keeps its password, audience and
  expiry. It refuses a weaker audience, and refuses a share this plugin did not publish.
- `revokePage` takes the link down and resolves `{ status: 'revoked' | 'pending' | 'none' }`;
  `pending` means the takedown has not finished yet. Renewing the page's link with `extend`, or
  reading its comments with `getComments`, also needs the `firebase` permission.

---

### `app.reads`

**Grants access to:** `Omniscio.appReads.read(name, params)` (**webview**)

Read a short fixed list of named views from the app, as the person, while your screen is open. It is
**elevated**, and the roster read returns work email addresses:

- Declare the names you use in the manifest `appReads` list: `hub.roster`, `hub.access`,
  `hub.receipt`, `hub.health`, `hub.activity`, `hub.verifyActivity`, `erp.employees`, `docsSops.acks` and `docsSops.spaces`. A version
  that adds a name asks the person again.
- A name you did not declare, a name not on the list, and any extra parameter are refused. Hub reads
  are view and verify only; nothing is ever changed. `erp.employees` returns person, role, manager,
  start date, end date and state, never pay or bank fields. `docsSops.acks` takes `spaceId`, `docId`
  and an optional `version` and lists who acknowledged that version of a Docs page (the current
  published one by default); the person must be an Editor or admin of that Space. `docsSops.spaces`
  takes no parameters and lists the Docs Spaces the person can publish into (`spaceId`, `name`,
  `visibility`), archived Spaces left out.
- A part that is switched off answers `{ status: 'not-available', reason }`; a person who has lost
  the role is refused. Each name is limited to 30 calls a minute per plugin.

### `docs.publish`

**Grants access to:** `Omniscio.docsPublish.publishPage()` (**webview**)

Publish a page your plugin made into a Docs & SOPs Space the person can edit, as that person. It is
**elevated**, and the person's own click should start every call:

- It takes `{ spaceId, docId?, title, markdown, expectedPublishedVersion }`; leave `docId` out to
  create a page, and pass `0` as the version for a new page.
- It refuses, with a plain reason, a version that is no longer the latest, a Space the person cannot
  edit, a page someone else is editing, and Docs & SOPs switched off in Labs.
- It resolves `{ spaceId, docId, publishedVersion, contentHash }`. Every publish is a new numbered
  version, so earlier versions stay in the page history.

---

### `workspace.read`, `workspace.write`, `workspace.exec`

**Grants access to:** `ctx.workspace` (**backend**) — three separate grants over the projects the
person hands your plugin

`workspace.read` enumerates and reads a granted project's files and worktrees; `workspace.write`
creates, changes and deletes them; `workspace.exec` runs one bounded command inside a granted
project, behind a native confirm. They are **elevated**, and none implies another: a manifest asking
for `workspace.write` or `workspace.exec` without an explicit `workspace.read` is refused by the host
loader, the marketplace publish gate and `omniscio-plugin validate`.

See the [Workspace API](../api/workspace) for the methods, and the note under the summary table for
why the host will not infer one from another.

---

### `limits`

**Grants access to:** `ctx.limits.status(name)` and `ctx.limits.count(name)` (**backend**) and
`Omniscio.limits.*` (**webview**) — ask about *your own* limit, by a name the host registers for the
permission you hold

A limitation is a row in Omniscio's pricing registry, and this is the only way a plugin may read one:
`ctx.limits.status('plugin_emails_sent')` answers the figure in force right now, its unit and period,
and whether you are allowed another use. A plugin holding `email.send` may ask about
`plugin_emails_sent`; asking about another plugin's limit or about an Omniscio plan limit is refused.
A name the host has never heard of is answered as allowed and unmetered, so a plugin newer than the
host keeps working — the host reports it so the gap can be closed.

The answer is **advisory for anything that costs Omniscio money**. `ctx.limits.count(name)` moves no
counter for such a limit: it answers `counted: false` beside the deploy that does count it, and the
server that spends enforces the real cap. Treat the door as a way to slow down before a refusal, never
as permission to spend.

---

### `mediaKeys`

**Grants access to:** `ctx.media.sendKey(key)`, `ctx.media.nowPlaying()` and `ctx.media.like()` (**backend**) — read the music or video playing on the person's computer, control it with play, pause, next and previous, and add or remove the current Spotify song from Liked Songs

Tier-1 standard. The person sees: *Read the music or video playing on this computer, control it with play, pause, next and previous, and add or remove the current Spotify song from Liked Songs (Windows only).* A transport goes to the live session when there is one, and the blind media key is pressed only when no session could take it; reading what plays also returns the cover art, and the like toggles: it adds a song that is not liked and removes one that is.

---

### `youtubeKeySetup`

**Grants access to:** `ctx.youtube.startKeySetup(options)`, `ctx.youtube.keySetupStatus()` and
`ctx.youtube.cancelKeySetup()` (**backend**) — open a Google sign-in window that makes a YouTube-only API key in the person's own Google Cloud account

Tier-1 **elevated**. The person sees: *Signs you in to Google and makes a YouTube-only key in your own Google Cloud account.*
The window is sealed: it opens only Google sign-in and Google Cloud pages, and it is wiped when the run ends. The person
signs in and accepts Google's terms themselves; the app makes or reuses one project, turns on the YouTube Data API v3,
and makes one key restricted to that API. Only one run happens at a time across the app. `startKeySetup` returns at once;
poll `keySetupStatus()` for the phase (`opening`, `waiting-for-sign-in`, `creating-project`, `turning-on-youtube`,
`making-key`, then `done` or `failed` with a reason). A `done` status carries the key exactly once, to the plugin that
started the run, and the host forgets the run five minutes after it ends. Store the key in `ctx.secrets`.

---

### `cardService`

**Grants access to:** `ctx.cardService.call(fn, args)` (**backend**) and `Omniscio.cardService.call(fn, args)` (**webview**) — call the Card Maker service

Built-in Card Maker only. The person sees: *Uses the Card Maker service to make, send and manage your cards.* `fn` is
`area.name` such as `core.list`, and only the Card Maker areas are accepted. `args` is any JSON value up to 256 KB and
8 levels deep. The host signs the call for the person; the plugin never sees the token.

---

### `print`

**Grants access to:** `ctx.print.listPrinters()`, `ctx.print.labelImage(job)` and `ctx.print.raw(job)`
(**backend only**) — silent label printing on the printers connected to the person's computer

Tier-1 **elevated**. The person sees: *Print labels on the printers connected to this computer without a
print window opening, and see which printers there are. It prints only what it sends, and no more than
30 labels a minute.* Nothing here reads the person's files or documents; the plugin hands over the label
and the host sends it.

- `ctx.print.listPrinters()` answers `{ ok: true, printers: [{ name, displayName, isDefault }] }`.
  Pass a printer's `name` to the two calls below.
- `ctx.print.labelImage({ printer, pngBase64, widthIn, heightIn, copies })` prints one PNG picture as one
  page of `widthIn` by `heightIn` inches (each from 1 to 12). The picture is at most 1,000,000 bytes
  before base64 and at most 4,000 pixels on a side; `copies` is a whole number from 1 to 20 and
  defaults to 1.
- `ctx.print.raw({ printer, zplBase64 })` sends a ZPL label straight to the printer's queue, for label
  printers that take ZPL. The text must start with `^XA` and end with `^XZ` and is at most 2 MiB before
  base64. Raw printing works on Windows only; elsewhere it answers `not-supported`.

Every call answers `{ ok: true, status: 'spooled', printer, ... }` once the printer's queue accepted the
job — **spooled is not printed**: a jammed or empty printer still shows as spooled, so show people "sent
to the printer", never "printed". A refusal answers `{ ok: false, reason, message }` where `message` is a
plain sentence that is safe to show a person; `reason` is one of `bad-request`, `unknown-printer`,
`printer-list-failed`, `page-load-failed`, `rejected`, `no-answer`, `shell-failed`, `not-supported`,
`spooler-failed`, `partial-write`, `rate-limited` or `failed`. A plugin may start 30 print jobs a minute;
the 31st answers `rate-limited` until the minute has passed.

A panel or floor page cannot call `print` — reach it through your backend with `backend.invoke`.

---

## Declaring Permissions

Add permissions to the `permissions` array in `manifest.json`:

```json
{
  "permissions": ["storage", "sessions", "ai", "network"]
}
```

Only request the permissions your plugin actually needs. Users see the permission list during installation, and requesting unnecessary permissions may discourage adoption.

### `ai.subscription`

**Grants access to:** `ctx.ai` text generation billed to your own Claude plan (**backend** — `generateTextViaSubscription`)

Use the person's Claude plan for text generation instead of a saved API key. Requests made this way
count toward that plan's usage limits, exactly as if the person had made them. Nothing else on
`ctx.ai` changes: the plugin still needs its own `ai` permission for the other calls, and the plan
is only used when the person has one connected.

### `coaching-profile`

**Grants access to:** `ctx.coachingProfile.read` (**backend**)

Read the parts of the person's Coaching Profile they chose to share with this plugin. It is read
only: the profile is the person's own record and no plugin call can change it.

### `live`

**Grants access to:** `ctx.live` (**backend** — `open`, `set`, `write`, `undo`, `redo`, `cursor`, `close`)

Join the boards the person has chosen to share live, so your plugin can see what the other people
are doing and add its own edits to those boards. It cannot share a board or stop sharing one; the
person decides which boards are live.

### `itemFolders`

**Grants access to:** the per-item folder copies the app keeps in a folder named Omniscio (or
Omniscio and a short code) in the person's home folder

Keep one folder per item holding a read-only copy of that item's files. The app writes the copy from
its own record, so editing a file in the folder never changes the item, and the plugin never gets a
second way to change the item's data through the folder.

### `brands`

**Grants access to:** `ctx.brands` (**backend**)

Read the brands the person accepted — their name, colours, products, customers, facts and voice —
and propose a change for the person to accept or reject. Access is decided per call from the calling
plugin's source and id: built-in plugins, and first-party plugins the Marketplace has classified, are
treated as bundled studios, and their reads are limited to the brands granted to that plugin. A
caller outside that first-party set has no brand read scope. `create` makes a new team brand in the
signed-in team workspace; it is limited to bundled-studio callers and also needs the person signed in
to a team workspace. There is no accept call on this namespace, so nothing here can settle a fact on
the person's behalf.

::: tip A granted studio still sees only finished brands
A brand answers a studio once the person has accepted enough for it to be usable, and only the
fields they accepted.
:::

### `storageBackup.read`

**Grants access to:** `ctx.storageBackup.backup` and `ctx.storageBackup.restore` (**backend**)

Seal every key this plugin keeps in `ctx.storage` into ONE encrypted backup, and put it back later on
another device from that backup and the person's recovery code. The backup travels through the
person's own cross-device sync, so the call is refused until they have sync set up and a recovery
code. A restore refuses a backup that does not authenticate — a truncated or edited one is rejected
rather than half-applied — and it installs only the keys that backup carries.

### `appCloner`

**Grants access to:** a separate browser the plugin runs itself (**backend**)

Open websites in a separate browser of its own and study how their screens look and work. It never
uses the person's own browser or its saved sign-ins, and it keeps a record of anything it changes on
the site.

### `image`

**Grants access to:** `ctx.image` (**backend** - `decode`, `resize`, `fingerprint`, `redact`)

Open, shrink and fingerprint pictures the plugin already has, on this computer. Nothing is sent anywhere. The work runs on the worker, never on the screen, and a picture is capped in size before it is read.

- **Formats:** PNG, JPEG, WebP, GIF and HEIC. A GIF or an animated WebP is read as its first frame.
- **`decode({ data })`** answers `{ format, width, height }`.
- **`resize({ data, maxWidth, maxHeight, format? })`** answers `{ data, format, width, height }` - the copy fits inside the box with its shape kept and is never enlarged. `format` is `png`, `jpeg` or `webp`; leave it out and a PNG, JPEG or WebP stays itself while a GIF or HEIC becomes a PNG.
- **`redact({ data, crop, covers, maxWidth, maxHeight })`** answers `{ data, format, width, height }` - a JPEG copy with every box in `covers` painted one solid color and everything outside `crop` cut off (`crop: null` keeps the whole picture). A box is `{ x, y, width, height }`, each a fraction from 0 to 1 of the picture as the app screen shows it (a rotation tag turns a JPEG or PNG but not a WebP), and a call takes up to 100 covers. The copy holds neither the hidden pixels nor the metadata of the picture.
- **`fingerprint({ data })`** answers `{ exact, resizeProof }`. Both are strings tagged with the algorithm that made them. `exact` is the same for two copies with identical pixels at identical size, so the same picture saved again is caught. `resizeProof` is a perceptual hash: two pictures are the same picture resized when their values differ in at most 40 of 255 bits, and the SDK's `imageFingerprintDistance(a, b)` and `imageFingerprintsMatch(a, b)` answer that for you instead of comparing strings yourself.
- **A resemblance is only a hint.** Treat a `resizeProof` match as "looks like one you already have" and show it beside the new picture. Never skip, merge or delete a picture because of it - only an `exact` match identifies two copies of one picture.
- **Caps:** about 24 MB of picture per call (the plugin bridge's own argument limit), 50 million pixels once opened, and an encoded copy that must fit the same bridge limit. Anything over a cap is refused with a plain reason; nothing is quietly shrunk behind your back.
- **Fingerprints of private content should be keyed.** A perceptual hash is a stable identifier, so a plugin that stores fingerprints of private pictures should keep them with a key it holds (for example an HMAC keyed by a value from `ctx.secrets`), not as bare values.

### `presence`

**Grants access to:** `ctx.presence` (**backend** - `watch`, `unwatch`)

Hear when this computer locks, unlocks, sleeps, wakes or sits idle for a time you choose (one minute to one day). It never sees what the person is doing.

The host does not enforce this permission today: `watch` and `unwatch` work without `presence` declared. Declare it so the install consent card matches what your plugin uses. The events arrive as `presence:locked`, `presence:unlocked`, `presence:suspended`, `presence:resumed` and `presence:idle`; `PRESENCE_EVENT_CHANNELS`, `PresenceSignal` and `PresenceSignalPayload` are exported from `@omniscio/plugin-sdk` (see [Events](../api/events#host-channels)).

### `overlayCards`

**Grants access to:** `Omniscio.overlayCards` (**webview**); `ctx.overlayCards` (**backend** - `pin`, `unpin`, `pinned`, `offer`, `dismissOffer`)

Pin one card over the screen and offer short-lived cards the person can close. The person can move or close them at any time, and an offered card never shows as a toast or a notification.

- `pin({ cardId })` pins one card for your plugin; pinning again replaces it and keeps its spot.
- `unpin()` removes your pin. The person can also close it, which unpins it and sends your plugin `overlayCards.pinClosed` with an empty payload.
- `pinned()` returns `{ cardId }`, or `{ cardId: null }` when nothing of yours is pinned. Ask it instead of remembering your own pin: a close while your worker is stopped sends nothing you can hear.
- `offer({ cardId })` returns `{ offerId }`. Your plugin keeps one live offer; a new one replaces it, and it goes away after ten minutes or when the person picks Not now or, after the flip, Close. Both send your plugin `overlayCards.offerDismissed` with `{ offerId }`.
- `dismissOffer({ offerId })` takes your own offer back. Your own `unpin` and `dismissOffer` send no event.
- While Sticky Notes is turned off in Settings, `pin` and `offer` are refused with a plain sentence, and no card is stored or shown.
- Emit `ctx.events.emit('overlayCards.changed', { masked })` when the card's words or lock state change: `masked: true` hides the card's words at once while your plugin is locked, `masked: false` shows them again, and an omitted `masked` asks for a fresh face without changing the mask. No other event your plugin emits refreshes a card.
- **Omniscio never stores the card's words.** Each time a card shows, it asks your background worker, so register a handler:

```js
ctx.rpc.handle('overlayCards.face', ({ cardId }) => {
  if (locked) return { state: 'waiting' }
  const card = findCard(cardId)
  return card ? { state: 'show', words: card.words, byline: card.byline } : { state: 'hidden' }
})
```

  Words are capped at 2000 characters and the byline at 200. Any other answer, an error or no handler hides the card. Faces are asked only while your plugin is switched on and holds this permission, and only on the desktop.

### `snip`

**Grants access to:** `Omniscio.snip.capture` (**webview**)

Ask the person to snip part of their screen and receive the picture they choose. Nothing is captured unless they make the snip.

`capture()` resolves to `{ data, mediaType: 'image/png', width, height }` — `data` is the PNG as base64 — or to `null` when the person cancels. Nothing is added to Omniscio's screenshot library, and the call waits as long as the person needs to draw the region.

### `quickClip`

**Grants access to:** `ctx.quickClip` (**backend** - `register`, `unregister`)

Register one keyboard shortcut that hands the plugin what is on the clipboard at the moment the person presses it, even when its panel is closed. The clip arrives in the backend as a `quickClip.clip` event, so listen with `ctx.events.on('quickClip.clip', ({ text, imageDataUrl, tooLarge }) => ...)`; either field is `null` when the clipboard holds nothing of that kind, and `tooLarge` is `true` when the copied picture is bigger than the bridge allows, in which case you get the text alone. A copy that carries one of the private marks the app knows arrives with both fields `null`, and so does one when reading the clipboard fails altogether. `register` answers `{ registered: true }`, or `{ registered: false, reason }` when the combination cannot be bound (`taken`, with `heldBy` naming what holds it, `modifier-only`, or `unavailable`).

The host does not enforce this permission today: `register` and `unregister` work without `quickClip` declared. Declare the permission so the install consent card matches what your plugin uses. When the registered shortcut fires, the clip arrives as `quickClip.clip` on the registering plugin's own event bus, delivered to that plugin's backend if it subscribed with `ctx.events.on('quickClip.clip', ...)` (and to its own webview subscribers). `QUICK_CLIP_EVENT` and the `QuickClipPayload` discriminated union are exported from `@omniscio/plugin-sdk` (see [Events](../api/events#host-channels)).

### `phoneUpload`

**Grants access to:** `Omniscio.phoneUpload.send` (**webview**, also on the phone)

Receive a photo the person uploads from the plugin screen on their phone. PNG, JPEG, WebP and HEIC pictures are accepted, up to 10 MiB decoded (10,485,760 bytes) each; the host estimates decoded bytes from the base64 length as `(length / 4) * 3` minus padding. Above that the person is asked to send a screenshot or a smaller copy instead. Only a plugin whose screen the app also serves on a phone can receive one.

The host does not enforce this permission today: `send` is gated by the plugin being served on a phone (not by `phoneUpload` declared), together with its 10 MiB decoded-byte limit, empty-file and picture-signature checks (PNG, JPEG, WebP or HEIC), and a running backend subscribed to `phone-upload`. Declare the permission so the install consent card matches what your plugin uses. `PHONE_UPLOAD_CHANNEL`, `PHONE_UPLOAD_MEDIA_TYPES`, `PhoneUploadMediaType` and `PhoneUploadPayload` are exported from `@omniscio/plugin-sdk` (see [Events](../api/events#host-channels)).

`send({ name, mediaType, data })` takes the file's name, its picture type and its bytes as base64, and resolves once the photo has been handed to your background worker. Your backend hears it on its own event channel:

```typescript
ctx.events.on('phone-upload', (photo) => {
  const { name, mediaType, data } = photo as { name: string; mediaType: string; data: string }
  savePhoto({ name, mediaType, base64: data })
})
```

The photo is refused, never silently dropped, when your plugin has no running backend or your backend has not subscribed to `phone-upload`.

### `sprintSignals`

**Grants access to:** `ctx.sprintSignals` (**backend** - `watch`, `unwatch`)

Hear when a Writer Studio focus sprint starts, when typing begins and when it ends. It never sees the writing itself.

### `crm-leads`

**Grants access to:** `ctx.crm.createLead` and `ctx.crm.listCompanies` (**backend**)

File a lead and its showing-request note in the person's desktop Business Suite CRM, as the person,
and list the companies a lead can be filed under. It is **elevated**, worker-only, and works only
when the Business Suite is switched on and the chosen company has the CRM module:

- The call takes the inquiry id, buyer name, phone, email, message, preferred time, listing reference
  and the chosen company id; the company is always one the person can use in the Business Suite, never
  one taken from the buyer's form.
- `listCompanies()` takes no arguments and answers `{ status, companies }` with `[{ id, name }]` when
  `status` is `ok` (or `[]` for `erp-off`, `no-crm`, `busy` or `refused`), so a person picks a company
  by name and never pastes an id. Discovery carries ids only today, so names use the Business Suite's
  own labels (`Your company` for one company, else `Company <first 8 characters>`).
- One inquiry makes one lead and one note. Sending the same inquiry again answers `exists` with the
  same lead id and makes no second record; after a stop halfway, retrying finishes only the note.
- Messages up to 5,000 characters are accepted; the note keeps the preferred-time, phone and email
  lines whole and trims only the message so the note fits the CRM's 500-character limit, ending in
  `...` when trimmed.
- Answers `created`, `exists`, `held`, `refused`, `busy`, `erp-off` or `no-crm`, and is limited to 60
  calls an hour per plugin, with `listCompanies` and `createLead` sharing that limit.

### `approvals`

**Grants access to:** `Omniscio.approvals` (**webview**)

Ask the person to approve or reject an action your plugin declared in its manifest's `approvals`
list. Every ask becomes a real approval card in the person's Approvals hub and Needs You list, with
the same Approve and Reject buttons as every other approval. The plugin never draws its own approval
buttons; the host shows the card. Decisions are stored durably so the plugin can read them back after
a reload or restart, and disabling or uninstalling the plugin withdraws its open asks.

### `share.images`

**Grants access to:** `Omniscio.share.publishImage` (**webview**)

Publish a PNG or GIF picture the plugin made as a public link on Omniscio Shares, with comments off.
Anyone with the link can see the picture, and only this plugin can take its links down.

### `share.video`

**Grants access to:** `Omniscio.share.publishVideo` (**webview**)

Publish an H.264 MP4 video the plugin made as a public link on Omniscio Shares, with comments off.
It counts against the person's hosted-video allowance, anyone with the link can watch it, and only this plugin can take its links down.

### `profile.photo`

**Grants access to:** `Omniscio.profile.setPhoto` (**webview**)

Change the picture on the person's Omniscio account to one the plugin made. It can only change their own
photo, and only when they click in its panel.

### `ocr`

**Grants access to:** `Omniscio.ocr` (**webview**); `ctx.ocr` (**backend** - `recognize`). No permission is required: the picture never leaves this computer and nothing is spent.

Read the words out of a picture with the text reader built into this computer.

- **`recognize({ base64, mediaType })`** answers `{ text, reason }`. A picture with no words is a success with `text: null` and a reason you can show; only a malformed argument throws.
- **Formats:** PNG, JPEG, WebP, GIF, HEIC and HEIF (`image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/heic`, `image/heif`). Anything that is not a PNG or a JPEG is converted to a PNG on this computer before it is read.
- **Nothing is uploaded, and nothing is left behind.** The picture is staged inside YOUR plugin's own folder for the length of the read and deleted the moment it ends; a start-up sweep removes anything a crash left behind. It never goes to the shared temporary folder, and the staged file is always named `page.png` or `page.jpg`, never after the picture or its text.
- **Every reason is a code, not a sentence:** `not-mac` (no reader on this computer yet), `unsupported-os`, `helper-missing`, `unreadable`, `no-text`, `recognition-failed`, `timeout`.
- **Caps:** about 24 MB of picture per call (the plugin bridge's own argument limit). A picture past the cap is refused by the bridge before anything is staged.

## Summary Table

| Permission | APIs Granted | Use Case |
|---|---|---|
| `storage` | `PluginStorage`, `PluginDb`, `PluginFs`, `PluginExport` | Persist data, query collections, read/write files, make PDFs |
| `secrets` | `PluginSecrets` | Store credentials encrypted by the OS keychain |
| `sessions` | `PluginSessions` | Create/manage Claude Code sessions |
| `sessions.images` | `PluginSessions.sendMessage` `images` option | Send pictures to your own tool-less AI session (declare with `sessions` when sending too) |
| `ai.images` | `AgentMC.ai.estimateImage` / `generateImage` (**webview**) | Make one Image Studio picture per request on the user's credit, after Omniscio's own price confirmation (**elevated**) |
| `ai.clips` | `AgentMC.ai.estimateClip` / `generateClip` / `onClipProgress` / `claimClip` (**webview**) | Make one short silent video clip per request on the user's credit, with its own daily clip limit and a 24-hour claim (**elevated**) |
| `ai.imageDelete` | `AgentMC.ai.deleteImage` / `clearTemporaryCopies` (**webview**) | Delete the pictures it made with Image Studio, and the 24-hour kept copies, without asking again — only its own, in the last 30 days (**elevated**) |
| `sessions.readHistory` | `PluginSessionHistory` (**webview**) | Read PAST sessions/projects the user explicitly grants |
| `sessions.launchAny` | `ctx.sessions.fanout` (**backend**) | Start a batch of sessions across any project — built-in and first-party plugins only, and it does not need `sessions` |
| `sessions.observeStatus` | *(session-status feed; no namespace)* | See when sessions start, finish or need the person — never their text |
| `sessions.control` | `Omniscio.sessionControl` (**webview**); `ctx.sessionControl` (**backend**) | Message, pause, unpause, snooze, archive and unarchive the sessions and projects the person picked; never their text; most changes ask first — elevated |
| `vault.read` | `Omniscio.vault` (**webview**); `ctx.vault` reads (**backend**) | Search, list and open the notes in the Vault folders the person picked; never hidden notes, the trash or the app's own folders — elevated |
| `vault.write` | `ctx.vault.notes` changes (**backend**) | Add, edit, rename and move notes in the Vault folders the person picked; deleting asks first (declare with `vault.read` when reads are also needed) — elevated |
| `calendar.read` | `Omniscio.calendar` (**webview**); `ctx.calendar` reads (**backend**) | Read events, guests, meeting links and free or busy time on the calendars the person picked — elevated |
| `calendar.write` | `ctx.calendar.events` changes (**backend**) | Add, edit and delete events on the picked calendars the person can change; guests and deletes ask first (declare with `calendar.read` when reads are also needed) — elevated |
| `timeTracker.read` | `ctx.timeTracker` reads (**backend**) | Read the clients, projects and recorded hourly rates you invoice — elevated |
| `timeTracker.write` | `ctx.timeTracker` writes (**backend**) | Find or add a client and create a fixed-price invoice from your figures (declare with `timeTracker.read` when reads are also needed) — elevated |
| `ai.subscription` | `ctx.ai` generation on the person's Claude plan (**backend**) | Use the person's Claude plan for text generation, counting toward its usage limits |
| `coaching-profile` | `ctx.coachingProfile.read` (**backend**) | Read the parts of the Coaching Profile the person shared — read only, elevated |
| `live` | `ctx.live` (**backend**) | Join boards shared live and add edits to them; cannot share or stop sharing a board |
| `itemFolders` | item-folder copies in the person's home folder | Read-only per-item copies the app writes; editing them never changes the item |
| `brands` | `ctx.brands` (**backend**) | Read granted brands the person accepted, propose changes for them to accept, and make a new team brand in the signed-in team workspace — bundled-studio callers only, and nothing here accepts |
| `image` | `ctx.image` (**backend**) | Open, shrink and fingerprint pictures on this computer |
| `presence` | `ctx.presence` (**backend**) | Hear lock, unlock, sleep, wake and idle (declared for consent; not enforced) |
| `overlayCards` | `Omniscio.overlayCards` (**webview**); `ctx.overlayCards` (**backend**) | Pin one card over the screen and offer cards the person can close |
| `snip` | `Omniscio.snip.capture` (**webview**) | Receive a screen snip the person chooses to take |
| `quickClip` | `ctx.quickClip` (**backend**) | Get the clipboard when the person presses the plugin shortcut (declared for consent; not enforced) |
| `phoneUpload` | `Omniscio.phoneUpload.send` (**webview**, also on the phone) | Receive a photo uploaded from the phone (declared for consent; gated by phone serving, not the permission) |
| `sprintSignals` | `ctx.sprintSignals` (**backend**) | Hear Writer Studio sprint start, typing and end |
| `teamChat.read` | `Omniscio.teamChat` (**webview**); `ctx.teamChat` reads (**backend**) | Read and search the Team Chat channels and direct messages the person picked, as the person — elevated |
| `teamChat.write` | `ctx.teamChat` posting (**backend**) | Post, reply, react and send direct messages in the picked conversations (declare with `teamChat.read` when reads are also needed) — elevated |
| `ai` | `PluginAi` | Direct AI text generation |
| `tts` | `PluginTts` (**webview**, `Omniscio.tts`) | Read text aloud with the user's configured voice (metered) |
| `stt` | `Omniscio.stt` (**webview**) | Turn a recording into text with the configured speech service (metered) |
| `microphone` | *(media-permission guard; no namespace)* | Record from the microphone while your panel is open — elevated |
| `network` | `PluginHttp` | Outbound HTTP requests — elevated |
| `network.upload` | `Omniscio.http.uploadFile` (**webview**) | Upload a picked-folder file to a public https website |
| `cron` | `PluginCron` | Scheduled background tasks |
| `cli` | `PluginCli` | HTTP endpoints on Omniscio's control server |
| `notifications` | `PluginToast.notify()` | Native OS desktop notifications |
| `system` | Host launcher / clipboard / file-open | Open paths and read the clipboard from your UI, and run an allow-listed or pinned program through `ctx.process` (backend) or `window.Omniscio.process` (UI); a backend's own `child_process` is refused by the sandbox |
| `rss` | `ctx.rss` (`fetchFeed`, `listFeeds`, `getRecentEntries`) | Read RSS feeds and articles from Omniscio's Channels |
| `auth` | `PluginAuth` (identity) + `AgentMC.auth.getWebAuth()` (**webview**) | See who is signed in, and take a real sign-in credential the plugin can use to read and send Team Chat as that person, still valid after Omniscio closes — elevated |
| `auth.session` | `PluginAuth.getSession()` | Scoped Google/GitHub access tokens on the user's behalf |
| `auth.sharedSignIn` | *(shared webview sign-in session)* | Sign in once across the plugins the person grouped — elevated |
| `auth.accountAddon` | `ctx.accounts` handlers (**backend**) | Run a Claude account add-on: sign-in, session starts and status for the Claude sign-in the person connects — elevated |
| `oauth` | `ctx.oauth.authorize` (**backend**) | Sign the person in to another service they choose — elevated |
| `channel` | `ctx.channel.connect` / `send` / `close` (**backend**) | Hold a live connection to an external service — elevated |
| `launch` | `ctx.launch.open` (**backend**) | Open a link or file, or run a program the person confirms — elevated |
| `storageBackup.read` | `ctx.storageBackup.backup` / `restore` (**backend**) | Seal this plugin's data into one encrypted backup and restore it from one, using the person's recovery code — elevated |
| `appCloner` | a separate browser the plugin runs itself (**backend**) | Study how a site's screens look and work without touching the person's own browser or sign-ins — elevated |
| `share.images` | `Omniscio.share.publishImage` (**webview**) | Publish a PNG or GIF the plugin made as a public Shares link with comments off — elevated |
| `share.video` | `Omniscio.share.publishVideo` (**webview**) | Publish an H.264 MP4 video the plugin made as a public Shares link with comments off — elevated |
| `share.pages` | `Omniscio.share.publishPage` / `republishPage` / `revokePage` (**webview**) | Publish a web page the plugin made as a password-protected Shares link with comments off — elevated |
| `docs.publish` | `Omniscio.docsPublish.publishPage` (**webview**) | Publish a page the plugin made into a Docs & SOPs Space the person can edit, only when they click — elevated |
| `app.reads` | `Omniscio.appReads.read` (**webview**) | Read named roster, access, activity and employee-role views the manifest declares — elevated |
| `profile.photo` | `Omniscio.profile.setPhoto` (**webview**) | Set the person's profile photo to a picture the plugin made, only when they click — elevated |
| `documents.convert` | `documents.wordToPdf` (**webview**) | Turn a picked Word document into a PDF and report what needs a second look |
| `documents.read` | Writer namespace, read methods (**webview**) | Open and search the person's documents |
| `documents.write` | Writer namespace, write methods (**webview**) | Create, change and delete the person's documents — elevated |
| `documents.pages` | `documents.pageCount` / `pageSize` / `renderPage` (**webview** and backend) | Draw the pages of a PDF the person picked |
| `documents.uploads` | `documents.uploadSave` / `uploadOpen` / `uploadRemove` / `uploadRemoveForDocument` (**webview** and backend) | Keep the files the person uploads for signing |
| `members.read` | `Omniscio.members.list()` (webview + backend) | See the names, pictures, roles and time zones of the workspace's people |
| `members.manage` | `Omniscio.members.invite()` / `remove()` (**webview**) | Invite and remove the workspace's people, each change confirmed by the person -- **elevated** (declare with `members.read` when reads are also needed) |
| `people.read` | `ctx.people.schedules.list()` / `ctx.people.timeOff.list()` (**backend**) | See when the workspace's people work and when they are away, never more than the person could see (declare with `members.read` when reads are also needed) |
| `handoff` | `Omniscio.handoff` (webview) and `ctx.handoff` (backend) | Hand ideas, pictures and clips to another plugin that names this one back, and read the short lists it shares |
| `teamChat.emoji` | `Omniscio.teamChat` (**webview**) | Offer a custom emoji to Team Chat (the person confirms every add), list the workspace's custom emoji, and read one emoji's picture |
| `reports` | `Omniscio.reports` (**webview**) | Offer a picture the plugin made for the person to report to Omniscio (the person confirms every send) |
| `share.images` | `Omniscio.share.publishImage()` (**webview**) | Publish one PNG or GIF the plugin made as a public link with comments off — elevated |
| `share.video` | `Omniscio.share.publishVideo()` (**webview**) | Publish one H.264 MP4 the plugin made as a public link with comments off, counting against the person's hosted-video allowance — elevated |
| `share.pages` | `Omniscio.share.publishPage()` (**webview**) | Publish one HTML page the plugin made as a password-protected link with comments off, and update or revoke it later — elevated |
| `docs.publish` | `Omniscio.docsPublish.publishPage()` (**webview**) | Publish one Markdown page the plugin made into a Docs & SOPs Space the person can edit, as a new numbered version — elevated |
| `app.reads` | `Omniscio.appReads.read()` (**webview**) | Read the named views its manifest declares, such as the roster with work emails — elevated |
| `auth.actAsUser` | `AgentMC.auth.getWebAuth()` (**webview**) | Sign in to the shared account as the person -- **elevated**; reads and sends as them |
| `chrome` | Toolbar / context-menu / navigation (UI bridge) | Contribute chrome and navigate the app shell |
| `chrome.widget` | `Omniscio.widget` (**webview**) | A live status widget in the titlebar (declare with `chrome` when the chrome capability is also used) |
| `firebase` | `PluginFirebase` and the plugin's own Shares links (`share.publishArtifact`, `revokeArtifact`, `extend`, `getArtifactViews`, `getComments`) (**webview**) | List the user's Firebase accounts/projects and start a login; publish, renew, take down, read views and read comments of the plugin's own Shares links |
| `recording` | `PluginRecording` | Screen recording, host-mediated with a per-start confirm (backend only) |
| `email.send` | `PluginEmail` | Send one email per call from the user's agent address, host-mediated; `ctx.email.sender()` reads which address that is, and sends nothing (backend only) |
| `email.fromName` | `PluginEmail` (`fromName` on `send`) | Put a display name beside the agent address; cleaned, capped at 64 characters, never the app's own name; declare with `email.send` when sending (backend only) |
| `pickedItem.read` | `PluginPickedItemNamespace` (**backend**) | Ask the person to pick one meeting transcript or one email thread; only that one is read, once; no read-by-id, no listing; this computer only (backend only) |
| `limits` | `ctx.limits.status` / `ctx.limits.count` (**backend**); `Omniscio.limits` (**webview**) | Ask how much of your own registered daily allowance is left, by name; advisory only for anything that costs Omniscio money, which its servers count and cap |
| `mediaKeys` | `ctx.media.sendKey` / `ctx.media.nowPlaying` / `ctx.media.like` (**backend**) | Read and control whatever is playing on the person's computer, and add or remove the current Spotify song from Liked Songs |
| `youtubeKeySetup` | `ctx.youtube.startKeySetup` / `keySetupStatus` / `cancelKeySetup` (**backend**) | Sign the person in to Google in a sealed window and make a YouTube-only key in their own Google Cloud account; the key is handed over once — elevated |
| `print` | `ctx.print.listPrinters` / `ctx.print.labelImage` / `ctx.print.raw` (**backend only**) | Print labels on the person's printers with no print window, at most 30 jobs a minute; answers *spooled*, which is not *printed* — elevated |
| `crm-leads` | `ctx.crm.createLead` / `ctx.crm.listCompanies` (**backend only**) | File a lead and its showing-request note in the person's Business Suite CRM, once per inquiry, and list the companies a lead can go to — elevated |
| `approvals` | `Omniscio.approvals` (**webview**) | Ask the person to approve or reject an action the plugin declared in its manifest; the host draws the card and records the decision |
| `inbox` | `PluginInbox.setItems()` | Contribute rows to the Omniscio inbox |
| `inbox.read` | `ctx.inbox.listMine()` (**backend**) | See the titles of the person's open inbox items and waiting sessions, never their contents — elevated |
| `navigation` | *(host-gated; no `ctx` API)* | Navigate Omniscio to sessions, projects, and views |
| `spend` | `PluginSpend` | Read-only AI cost/usage totals for spend reports |
| `credits.read` | `PluginCredits` (**backend** and **webview**) | Read how much Omniscio credit the account has left, as micro-USD, for a balance or a pre-spend warning |
| `performance.read` | `PluginPerformance` (`ctx.performance` **backend**; `Omniscio.performance` **webview**) | Read this computer's performance readings, measurements, findings and fixes, already scrubbed |
| `profile.photo` | `Omniscio.profile.setPhoto()` (**webview**) | Set the person's own profile photo to one this plugin made — elevated |
| `cardService` | `ctx.cardService.call` (**backend**); `Omniscio.cardService.call` (**webview**) | Call the Card Maker service — built-in Card Maker only |
| `film` | `Omniscio.film.start()`, `status()`, `cancel()` (**webview**) | Make MP4 videos from a film page, saved in the plugin's own folder |
| `marketing` | `PluginMarketing` (`ctx.marketing` **backend**; `Omniscio.marketing` **webview**) | Read the team's marketing reports: sign-ups, ad spend and revenue by channel — built-in and classified first-party plugins only |
| `boards.read` | `Omniscio.boards` (**webview**); `ctx.boards` reads (**backend**) | Read the boards the person grants: items, column values and statuses |
| `boards.link` | `Omniscio.boardLinks` (**webview**) | Attach and detach your own content on a task the person granted — elevated |
| `boards.write` | `ctx.boards` changes (**backend**) | Add, move and update items on the boards the person picked; assigning a person and commenting ask first (declare with `boards.read` when reads are also needed) — elevated |
| `tasks.read` | `Omniscio.tasks` (**webview**); `ctx.tasks` reads (**backend**) | Read the task lists the person picked: tasks, due dates and status |
| `tasks.write` | `ctx.tasks` changes (**backend**) | Add, edit, complete, move, archive and restore tasks in the lists the person picked; deleting asks first (declare with `tasks.read` when reads are also needed) — elevated |
| `coreRead` | `PluginCore` (`ctx.core`, backend only) | Elevated, blanket read of sessions, projects and message text |
| `workspace.read` | `WorkspaceApi` (read half) | Enumerate and read the user's real project files and worktrees |
| `workspace.write` | `WorkspaceApi.writeFile` / `writeFiles` / `mkdir` / `deleteFile` | Write to the user's real project files (does NOT imply `workspace.read` — declare both) |
| `workspace.exec` | `WorkspaceApi.run` | Run one bounded command in a granted project, behind a native confirm |
| `webassembly` | *(no API; the panel's script policy)* | Compile and run WebAssembly in your own panel (`'wasm-unsafe-eval'` only, never `'unsafe-eval'`) |
| *(none)* | `PluginSettings`, `PluginLogger`, `PluginEvents`, `PluginSidebar`, `PluginToast.show()` | Always available |

::: warning `workspace.*` is real, and the three do not imply one another
This section previously said the host had no `workspace` runtime. It has had one since
2026-08-05: fourteen backend methods, with `workspace.write` and `workspace.exec` gating real
mutating and command-running calls.

A manifest may declare `workspace.write` or `workspace.exec` on its own: the host loader, the
marketplace publish gate and `omniscio-plugin validate` accept each workspace permission
independently, and none of the three implies another. Declare every workspace permission your plugin
uses so the consent card matches what it holds. See the [Workspace API](../api/workspace).
:::

::: danger Four permissions grant a WEBVIEW namespace, not a backend one
`tts`, `sessions.readHistory`, `firebase` and `chrome.widget` gate `Omniscio.tts` / `Omniscio.sessionHistory` /
`Omniscio.firebase` / `Omniscio.widget`. The host builds no backend entry for any of them, so `ctx.tts` and friends
are `undefined` — a `TypeError` at activation, not a permission error. The table above lists
the type each grants; the surface is the webview.
:::
