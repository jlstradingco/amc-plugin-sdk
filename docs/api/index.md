# API Reference

The Omniscio Plugin SDK exposes APIs to plugins. Each one is available on the frontend (via the `Omniscio` bridge), on the backend (via the `PluginContext`), or on both.

## API Summary

<ApiSummary />

## Access Patterns

**Backend** -- the `PluginContext` object is passed to your plugin's `activate()` function:

```typescript
// src/backend/index.ts
import type { PluginContext } from '@omniscio/plugin-sdk'

export function activate(ctx: PluginContext) {
  ctx.storage.set('initialized', true)
  ctx.log.info('Plugin activated')
}
```

**Frontend** -- the global `Omniscio` bridge is available in your UI code:

```typescript
// src/ui/plugin.ts
async function initUi() {
  const value = await window.Omniscio.storage.get('initialized')
  window.Omniscio.toast.show({ type: 'info', message: 'Hello from the UI' })
}
```

::: tip One bridge, two names
The bridge is `window.Omniscio`. The same object is also installed as `window.AgentMC`, its name before SDK 3.4.0, so plugins written against the old name keep working. An Omniscio released before 3.4.0 only installs `window.AgentMC`; if your plugin should run there too, read the bridge as `const omniscio = window.Omniscio ?? window.AgentMC`.
:::

## Backend Calls

Your backend registers a handler with `ctx.rpc`, and your panel calls it with `Omniscio.backend.invoke`. The call resolves to whatever the handler returns.

```typescript
// backend
ctx.rpc?.handle('notes:count', async () => (await ctx.db.query('notes')).length)

// panel
async function showNoteCount() {
  const count = await window.Omniscio.backend?.invoke('notes:count')
}
```

| Member | Description |
|---|---|
| `ctx.rpc.handle(method, handler)` | Register (or replace) the handler for `method` |
| `ctx.rpc.removeHandler(method)` | Remove it |
| `ctx.rpc.callOrigin()` | Where the current handler call came from: `{ where: 'desktop' }`, `{ where: 'phone', device }`, or `null` |
| `Omniscio.backend.invoke(method, ...args)` | Call it from your panel |

- Needs Omniscio v0.1.92. Both members are `undefined` on older hosts, so check before you call.
- Read `ctx.rpc.callOrigin()` at the top of the handler and pass it down: it is reset on every call, and a timer or interval started inside a phone call keeps the phone origin when it fires. Call it as `ctx.rpc.callOrigin?.()`; it is `undefined` on older hosts.
- Arguments and the result travel as JSON. A handler's thrown error reaches the panel as an `Error` whose message is your handler's own message, or one of the host's when the call never arrived. When the host has a request id it appends ` (Reference: <requestId>)` to the message: keep that suffix when you log or show the message, because it is how support traces the call. The error also carries `code` (the host's classified failure code), `reason` (a finer refusal label when the call never reached a handler), and `requestId` (when the host has one).
- The host gives up on a call after 240 seconds, and refuses more than 100 calls in flight per plugin.
- For anything that changes data, use the [command channel](../guide/commands) instead: it checks input, runs changes one at a time and reports honest outcomes on top of these calls.

These five errors mean the call never reached your worker:

| Message | Meaning | Next step |
|---|---|---|
| `Plugin backend is not running` | The plugin's background worker is not running (stopped, crashed, or not started). | Check the plugin has a backend and is enabled, then try again after it restarts. |
| `plugin runtime is not ready` | Omniscio's plugin runtime has not finished starting. | Wait for startup to finish and retry. |
| `plugin "<id>" has no running backend to invoke` | The plugin has no active background worker to take the call. | Confirm the manifest's `backend` entry exists and the plugin is enabled, then reload the plugin. |
| `No backend handler registered for '<method>'` | The worker is running but has no handler for that method name. | Check the method name and register the handler with `ctx.rpc.handle` inside your backend before calling it. |
| `Too many in-flight backend calls (max N)` | The plugin already has the maximum number of calls waiting on its worker. | Await or limit outstanding calls, then retry. |

## Host Capabilities

`Omniscio.host.getCapabilities()` resolves to the capability tokens this Omniscio supports, such as `'ai-engine-choice'`. A missing token means no. It needs no permission and exists from Omniscio v0.1.89.

```typescript
async function checkEngineChoice() {
  const tokens = (await window.Omniscio.host?.getCapabilities()) ?? []
  const canPickEngine = tokens.includes('ai-engine-choice')
}
```

The backend twin, `ctx.host.getCapabilities()`, is typed ahead of the Omniscio release that adds it, and is `undefined` until then.

## Model Picker

`Omniscio.modelPicker.open(request)` opens Omniscio's own model picker over your button and resolves to the row picked (`''` = the default row) or `null` when dismissed. Never draw your own engine or model picker. It needs no permission: check for the `'model-picker'` token first, and show a plain select on an older host or when the call rejects.

```typescript
async function pickModel() {
  const picked = await window.Omniscio.modelPicker.open({
    value: stored,
    defaultLabel: 'Claude, Sonnet',
    options: [{ value: 'deepseek:v4', label: 'V4', group: 'DeepSeek' }],
    anchor: button.getBoundingClientRect().toJSON()
  })
}
```

Every row needs a `group` (its heading); `disabled` + `reason` shows a row that cannot be picked yet. Only `''`, `null` or one of your enabled values ever comes back.

## Frontend APIs

The following APIs are available on the frontend through the `Omniscio` bridge. Unless a method says otherwise they need no permission. Export also has a backend method (`ctx.export.writePdfs`, needs `storage`) and one method that needs `workspace.read`, noted in its section.

### Theme

Read Omniscio's current theme. For live colors and surfaces, use the CSS custom properties Omniscio
sets on your page's `:root` — see [Theming](../guide/theming).

```typescript
// Get the current theme — this is a PROMISE
async function readTheme() {
  const theme = await window.Omniscio.theme.get()
  // theme: { mode: string; accent: string; surfaces: Record<string, unknown> }
  // NOTE: static placeholder host-side — mode is always 'dark' today.

  // The whole active theme, both modes, every custom-theme key (null until the app reports it)
  const full = await window.Omniscio.theme.getFull()
  // full: { id: string; mode: 'dark' | 'light'; dark: Record<string, string>; light: Record<string, string> } | null
}
```

| Method | Returns | Description |
|---|---|---|
| `get()` | `Promise<{ mode: string; accent: string; surfaces: Record<string, unknown> }>` | Current theme. `visualTheme` never existed; `get()` is async |
| `getFull()` | `Promise<{ id: string; mode: 'dark' \| 'light'; dark: Record<string, string>; light: Record<string, string> } \| null>` | The whole active theme, both modes. `null` until the app has reported its theme once since it started |
| `onChange(callback)` | `() => void` | Subscribes to a channel the host never emits, so the callback never fires. Use the CSS tokens from [Theming](../guide/theming) for live values |

::: warning `theme.onChange` never fires
The preload subscribes to `plugin:theme-change`, but no host code sends on that channel. The call is
harmless and returns an unsubscribe; do not wait on it for a theme change. Read the live CSS custom
properties on `:root` instead.
:::

### Locale

Show your text in the language the user picked for Omniscio, and switch when they change it.

```typescript
// At load: the language Omniscio was in when your panel opened
const loc = window.__AMC_LOCALE__
// loc: { uiLanguage: 'zh-TW', formattingLocale: 'zh-TW', numberRegion: 'TW', dir: 'ltr', timeZone: 'Asia/Taipei' }

// Later changes, without a reload
const unsubscribe = window.Omniscio.locale.onChange((loc) => {
  loadCatalog(loc.uiLanguage)
  document.documentElement.dir = loc.dir
})
```

| Field | Meaning |
|---|---|
| `uiLanguage` | The app language code exactly as the user chose it (`zh-TW`, `zh-CN`, `pt-BR`, `tl`, `es`). Pick your catalog with this |
| `formattingLocale` | The locale for dates, numbers and money (`tl` formats as `fil-PH`). Format with this, never with `uiLanguage` |
| `numberRegion` | The two-letter region numbers are read and written in, the same region Quick Convert uses (`US`, `DE`, and so on), always present |
| `dir` | `rtl` for Arabic, Hebrew, Persian, Urdu and the other right-to-left scripts, else `ltr` |
| `timeZone` | The computer's IANA time zone, when known |

| Method | Returns | Description |
|---|---|---|
| `onChange(callback)` | `() => void` | Fires once each time the app language changes, with the object above. Works the same in a panel, an overlay window and on a paired phone. Returns an unsubscribe function |

`window.__AMC_LOCALE__` is fixed at load; `onChange` is the only live source. No permission is needed.

### Export

Save files, generate PDFs, and interact with the user's filesystem through system dialogs.

```typescript
async function exportFiles() {
  // Save a text file (shows Save As dialog)
  await window.Omniscio.export.saveFile({
    filename: 'report.md',
    content: markdownContent,
    type: 'text/markdown',
  })

  // Generate and save a PDF — note the casing, and it takes HTML
  const saved = await window.Omniscio.export.savePdf({
    filename: 'report.pdf',
    html: renderedHtml,
  })
  if (!saved.saved) console.log('user cancelled')

  // Let the user pick a folder. The answer is an object, not a path string.
  const picked = await window.Omniscio.export.pickFolder({
    title: 'Choose output directory',
  })
  if (!picked.selected) return
  const folder = picked.path

  // Write multiple files to a directory
  await window.Omniscio.export.writeFiles({
    directory: folder,
    files: [
      { name: 'index.ts', content: tsCode },
      { name: 'styles.css', content: cssCode },
    ],
  })

  // Verify files exist
  await window.Omniscio.export.verifyFiles({
    directory: folder,
    files: ['index.ts', 'styles.css'],
  })

  // Open a folder in the system file manager
  await window.Omniscio.export.openFolder({ path: folder })

  // Stream a file out of your plugin's data folder to where the user chooses
  await window.Omniscio.export.saveDataFile({ name: 'backups/latest.zip' })

  // Bring a file the user picks into your plugin's data folder
  await window.Omniscio.export.openDataFile({ name: 'upload.csv' })

  // Render HTML files to PDFs in a folder you picked (no dialog)
  await window.Omniscio.export.writePdfs({
    directory: folder,
    files: [{ name: 'report.pdf', html: reportHtml }],
  })

  // The host's default export folder
  const { path: defaultFolder } = await window.Omniscio.export.getDefaultFolder()
}
```

| Method | Description |
|---|---|
| `saveFile(opts)` | Show a Save As dialog and write a file. Resolves `{ saved }` — never the file's path |
| `savePdf(opts)` | Render **HTML** to PDF and save. Resolves `{ saved }` — never the file's path. (`savePDF` with that casing does not exist) Pass `pdfDate` (an ISO date-time such as `2026-12-01T15:30:00Z`) to set the PDF's created and modified dates, so the same page printed twice is the same file. |
| `saveDataFile(opts)` | Show a Save window and stream one file out of your plugin's data folder to the place the person chose. Resolves `{ saved }` — never the destination path; large files have no size cap |
| `saveCopy(opts)` | The same for a file in a granted project folder. Needs `workspace.read` and a `workspace.requestAccess` grant. Resolves `{ saved }` |
| `openDataFile(opts?)` | Show an Open window and stream the chosen file into your plugin's data folder. Resolves `{ opened: true, name }` (name relative to the data folder) or `{ opened: false }` |
| `pickFolder(opts?)` | Show a folder picker dialog. Resolves `{ selected: true, path }` or `{ selected: false }` |
| `getDefaultFolder()` | Resolves `{ path }`, the host's default export folder |
| `writeFiles(opts)` | Write multiple files to a directory; each file is text (`'utf8'`, the default) or raw bytes (`'base64'`) |
| `writePdfs(opts)` | Render each file's `html` to a PDF and write it into a folder you picked, with no dialog (1 to 32 files). On the backend `ctx.export.writePdfs` does the same into the plugin's own data folder and needs the `storage` permission |
| `verifyFiles(opts)` | Check that files exist in a directory |
| `openFolder(opts)` | Open a folder in the OS file manager |

### Print

`Omniscio.print.page({ html, landscape? })` shows a page of your own HTML in the computer's print dialog. **No permission is needed**: the person chooses the printer and presses Print.

```typescript
async function printPage() {
  const result = await window.Omniscio.print.page({ html: renderedHtml })
  if (!result.printed) console.log('the person closed the dialog')
}
```

It resolves `{ printed: true }` when the person sent the page to a printer, `{ printed: false }` when they closed the dialog, and rejects when the printer refused the job, nobody answered within 5 minutes, or no Omniscio window is showing. A plugin has one page waiting at a time and may start one every 3 seconds. The page is drawn in a hidden window that cannot reach your plugin, so keep styles and images inside the html. Printing without a dialog (labels) stays on the backend's `ctx.print` and needs the `print` permission.

### Project

Query and create Omniscio projects.

```typescript
// List all projects
async function manageProjects() {
  const projects = await window.Omniscio.project.listAll()

  // Find a project by folder path
  const project = await window.Omniscio.project.findByFolder('/path/to/repo')

  // Create a new project
  const newProject = await window.Omniscio.project.create({
    name: 'My App',
    folderPath: '/path/to/my-app',
  })

  // Open Omniscio's Add Project dialog with a folder pre-selected
  await window.Omniscio.project.openAddDialog({
    preselectedFolder: '/path/to/repo',
  })
}
```

| Method | Description |
|---|---|
| `listAll()` | List all projects in Omniscio |
| `findByFolder(folderPath)` | Find a project by its folder path |
| `create(opts)` | Create a new project |
| `openAddDialog(opts)` | Open the native Add Project dialog |

### Assets

Read files bundled with your plugin (from the `assets/` directory in your plugin package).

```typescript
// Read a bundled file
async function readBundledAssets() {
  const template = await window.Omniscio.assets.readFile('templates/default.md')

  // List files in a directory
  const files = await window.Omniscio.assets.listFiles('templates')
}
```

| Method | Returns | Description |
|---|---|---|
| `readFile(path)` | `Promise<string>` | Read a bundled asset file as text |
| `listFiles(path)` | `Promise<string[]>` | List files in a bundled asset directory |

### Documents

Read and append to files the user picked from the OS file picker, and hand the user **new** files they choose a place for. Webview-only — there is no `ctx.documents` — and it needs **no permission**, because the native window itself is the consent.

```typescript
// Ask for a file. Resolves [] if the user cancels.
async function editDocument() {
  const [doc] = await window.Omniscio.documents.open({
    mode: 'readwrite',
    title: 'Choose a PDF',
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  })
  if (!doc) return

  // Read the bytes via fetch. `url` is opaque — never parse it.
  const bytes = await (await fetch(doc.url)).arrayBuffer()

  // Append. Always stat() first — expectedLength is only loosely checked.
  // btoa() accepts Latin-1 only, so encode text as UTF-8 bytes first for accents and emoji.
  const textBytes = new TextEncoder().encode('appended text')
  const base64Delta = btoa(Array.from(textBytes, (byte) => String.fromCharCode(byte)).join(''))
  const { length } = await window.Omniscio.documents.stat(doc.id)
  await window.Omniscio.documents.append(doc.id, base64Delta, { expectedLength: length })

  // Recover Handles after a webview reload, and release when done.
  console.log(`${(await window.Omniscio.documents.list()).length} still open`)
  await window.Omniscio.documents.close(doc.id)

  // Hand the user a NEW file. The Save window is the consent; nothing else is created.
  const one = await window.Omniscio.documents.saveCopy({ name: 'summary.pdf', base64 })
  if (one.saved) console.log(one.names) // ['summary.pdf'] — a bare name, never a path

  // Several at once, into a folder they pick. Never replaces an existing file.
  const many = await window.Omniscio.documents.saveCopies({
    title: 'Where should the parts go?',
    files: [{ name: 'part 1.pdf', base64 }, { name: 'part 2.pdf', base64 }]
  })
}
```

| Method | Returns | Description |
|---|---|---|
| `open(options)` | `Promise<DocumentHandle[]>` | Show the file picker and mint a Handle per chosen file; `[]` if cancelled |
| `list()` | `Promise<DocumentHandle[]>` | The Handles this plugin still holds, with freshly re-stat'd sizes |
| `stat(handleId)` | `Promise<{ length: number }>` | The Document's current length — the value to pass as `expectedLength` |
| `append(handleId, base64, options)` | `Promise<{ length: number }>` | The only write to a picked file; resolves the new length |
| `close(handleId)` | `Promise<void>` | Drop the Handle; the file itself is untouched |
| `saveCopy(options)` | `Promise<{ saved: false } \| { saved: true, names: string[] }>` | Save one NEW file where the user chooses; may replace, atomically |
| `saveCopies(options)` | `Promise<{ saved: false } \| { saved: true, names: string[] }>` | Save several NEW files into a folder the user chooses; never replaces |

`btoa()` accepts only Latin-1 characters, so text with accents or emoji must be encoded to UTF-8 bytes first (`new TextEncoder().encode(text)`), then base64-encoded, as in the append example.

`saveCopy` and `saveCopies` are the copy half of the namespace. Neither takes a path or a folder, neither leaves a folder grant or a Handle behind, and neither touches the document you opened — so a helper that saves three files asks the user three times, and should be designed to do so. `saveCopy` may replace a file the user picked in the Save window, but only once the whole new copy is ready, so an interrupted save leaves the old file intact. `saveCopies` reserves every name exclusively and adds a number on a clash (`report (2).pdf`); the `names` in the reply are what was actually written. A call that fails part-way removes the copies it had already written. Names must be bare file names, and one call carries about 24 MiB of decoded bytes.

A `DocumentHandle` is `{ id, name, size, mode, url }` and carries no path. Two of those fields mislead if you skim them:

- **`size` is live when the Handle is serialized, not when the file was picked** — but it freezes the moment the call resolves. Never pass a `size` you are holding as `expectedLength`; call `stat()` each time. A stale length is not reliably an error: the host refuses only when the region you would discard is *larger* than the payload you write, so a slightly stale one silently overwrites your own recent bytes.
- **`url` is opaque, and only works through `fetch`.** Never parse, log, or persist it. Documents are served as `application/octet-stream` with `nosniff` and `Content-Disposition: attachment`, so it is not usable as an `<img src>` or `<iframe src>`. Its path shape is not a contract, and it is on its way to carrying a capability token that grants read access to the file.

`append` takes its arguments as `(handleId, base64, options)`. Both leading arguments are strings, so transposing them still typechecks — the host rejects the id at runtime instead.

A `read` Handle refuses `append`; the mode is fixed when the Handle is minted. And if the file is replaced on disk — which an ordinary Save in Preview or Word does — `append` refuses `not-the-picked-document` and that Handle is finished: call `open()` again for a fresh gesture.

::: warning No offline mock yet
The SDK ships no mock for `documents`. Both its mocks — `createTestContext()` and the dev shell's context — implement `PluginContext`, the **backend** type, and `documents` is deliberately absent from it, so neither can host this namespace without typing a capability a plugin backend cannot call. Faking it would repeat the `ctx.events` failure, where an in-memory fake kept plugin tests green for months while the production path was dead in both directions. Stub it yourself until a webview mock surface exists.
:::

::: warning Gating is in flux
`documents` is live and ungated on Omniscio `master`, but an in-flight host change puts it behind an in-development `plugin-documents-io` flag that defaults **off**. On a build with that flag, every call rejects with `This capability is not available.` — a passing typecheck here is not evidence the host will answer.
:::
