# Music Folders

Read the music files in the computer's Music folder and other folders the person chooses, scan them in pages, watch for changes, and get playback URLs.

<ApiGate namespace="musicFolder" />

`ctx.musicFolder` is available in the background worker only. The namespace is reserved to the
bundled Media plugin (`ownerPlugin: 'media'`): the host checks the calling plugin's identity and
first-party source, and refuses every other plugin before any method runs. The `musicFolders`
permission is declared by the Media plugin so the install consent card shows what it covers; the
gate ignores granted permissions and enforces the owner reservation instead, so declaring
`musicFolders` does not let a third-party plugin call this namespace.

The namespace is optional on the type (`PluginContext.musicFolder?: PluginMusicFolder`); check it
before calling.

## Types

```typescript
interface PluginMusicFolderSummary {
  id: string
  label: string
  kind: 'standard' | 'picked'
  path: string
  addedAt: number
}

interface PluginMusicFileRow {
  fileId: string
  folderId: string
  relativePath: string
  name: string
  ext: string
  sizeBytes: number
  modifiedAt: number
  title: string
  artist: string
  album: string | null
  albumArtist: string | null
  track: number | null
  disc: number | null
  year: number | null
  genre: string | null
  isrc: string | null
  explicit: boolean | null
  durationMs: number | null
  bitrate: number | null
  sampleRate: number | null
  placeholder: boolean
  tagsRead: boolean
}

interface PluginMusicScanSkipped {
  placeholders: number
  symlinks: number
  unreadable: number
}

interface PluginMusicFolderError {
  ok: false
  error: 'not-found' | 'folder-missing' | 'busy' | 'stale-cursor' | 'unavailable' | 'not-a-folder'
}

type PluginMusicFolderEnrollState = 'enrolled' | 'hidden' | 'not-found' | 'empty'
```

## Methods

### `enrollStandard(): Promise<...>`

Enrolls the computer's standard Music folder with `kind: 'standard'`. Returns:

- `{ ok: true, state: 'enrolled', folder, created }` - already enrolled (`created: false`) or newly added (`created: true`) when it contains at least one supported audio file.
- `{ ok: true, state: 'hidden', folder: null, created: false }` - the folder was removed before and stays hidden until it is picked again.
- `{ ok: true, state: 'not-found', folder: null, created: false }` - the computer has no standard Music folder.
- `{ ok: true, state: 'empty', folder: null, created: false }` - no supported audio file was found in the quick check.
- `{ ok: false, error }` - one of the `PluginMusicFolderError` values.

### `pick(): Promise<...>`

Opens the host's native folder picker.

- Picked: `{ ok: true, state: 'picked', folder }`. Picking a previously removed folder clears its hidden state.
- Cancelled: `{ ok: true, state: 'cancelled' }`.
- The picker could not open: `{ ok: false, error: 'unavailable' }`. A path that is not a directory: `{ ok: false, error: 'not-a-folder' }`.

### `list(): Promise<...>`

Returns `{ ok: true, folders: PluginMusicFolderSummary[] }` for every enrolled folder.

### `remove(id: string): Promise<...>`

Removes the enrollment and stops its watcher. Returns `{ ok: true, removed: false }` when no folder
has that id, otherwise `{ ok: true, removed: true }`. The folder is put on a hidden list so
`enrollStandard()` will not add it again; `pick()` adds it back. Files on disk are never changed or
deleted.

### `scan(id: string, cursor?: string | null): Promise<...>`

Scans an enrolled folder in pages. Omit `cursor` or pass `null` to start a new scan; an empty
string fails argument validation. Pass the returned `cursor` on each later call until `done: true`.
A page returns up to 100 rows or 800 ms of work. The answer is `{ ok: true, rows, cursor, done,
skipped }`:

- `rows` are `PluginMusicFileRow[]`; `fileId` is a 64-character hex id, the only id `mediaUrl` accepts.
- `cursor` is `null` when `done` is `true`.
- `skipped` counts `placeholders`, `symlinks` and `unreadable` entries. A Windows cloud placeholder file also appears as a row with `placeholder: true` and `tagsRead: false`.
- Only these audio extensions are returned: `mp3`, `m4a`, `m4b`, `m4p`, `aac`, `flac`, `ogg`, `oga`, `opus`, `wav`, `wave`, `wma`, `aiff`, `aif`, `aifc`, `caf`, `alac`, `mka`, `ape`, `wv`, `amr`, `dsf`, `dff`. Hidden directories (starting with `.`) and symlinks are skipped. Tags are read with `music-metadata` when available; a file whose tags cannot be read has `tagsRead: false` (and counts in `unreadable`), and `title` falls back to the file name with `artist` empty when no tags were read.

Errors: `'not-found'` for an unknown folder id; `'folder-missing'` when the folder path no longer
exists or is not a directory; `'stale-cursor'` for an invalid cursor, a cursor from another folder,
or one superseded by a newer scan; `'busy'` when the scan worker is busy; `'unavailable'` for any
other scan failure.

### `watch(id: string): Promise<...>`

Starts watching the folder and the subdirectories seen so far, returning `{ ok: true, watching: true }`
(or `'not-found'` for an unknown folder, `'unavailable'` if the root folder cannot be watched).
While watched, changes are emitted on your plugin's event bus on the channel `musicFolder.changed`
with `{ folderId, event: 'rename' | 'change' | 'gone', relativePath: string | null }`, debounced by
250 ms. Watchers are stopped when the plugin's worker stops.

### `unwatch(id: string): Promise<...>`

Stops the watcher and returns `{ ok: true, watching: false }`.

### `mediaUrl(fileId: string): Promise<...>`

Returns `{ ok: true, url, mime }` for a file row returned by `scan` in an enrolled folder. The URL is
served by Omniscio's media server for the Media plugin and is checked again on each request: the
file must still exist as a regular file inside the enrolled folder, and its real path must stay
under the folder path. The URL expires after 5 minutes without a request and at most 12 hours after
it was minted. `mime` is derived from the file extension. Errors: `'not-found'` for an unknown
`fileId` or a removed folder; `'unavailable'` when the host media server is not running.

## Test harness

`createTestContext()` has no `musicFolder` option and its context has no `musicFolder` key, so
`ctx.musicFolder` is `undefined` in tests. Guard calls with `ctx.musicFolder?.` or attach your own
`PluginMusicFolder` double to the test context.

## Example

```typescript
import type { PluginContext } from '@omniscio/plugin-sdk'

async function indexMusic(ctx: PluginContext) {
  const musicFolder = ctx.musicFolder
  if (!musicFolder) return
  const enrolled = await musicFolder.enrollStandard()
  if (!enrolled.ok || enrolled.state !== 'enrolled' || !enrolled.folder) return

  const folderId = enrolled.folder.id
  let cursor: string | null = null
  let done = false
  while (!done) {
    const page = await musicFolder.scan(folderId, cursor)
    if (!page.ok) return
    for (const row of page.rows) ctx.log.info(`${row.title} - ${row.artist}`)
    cursor = page.cursor
    done = page.done
  }
  await musicFolder.watch(folderId)
}
```
