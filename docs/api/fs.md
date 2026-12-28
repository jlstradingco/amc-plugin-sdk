# Filesystem

Read and write files within the plugin's sandboxed data directory. All paths are relative to this directory -- plugins cannot access files outside their sandbox. Text is UTF-8 by default; pass `{ encoding: 'base64' }` to read or write raw bytes, so binary files (images, PDFs, zips) survive intact.

<ApiGate namespace="fs" />

## Methods

### `readFile(relativePath, opts?): Promise<string>`

Read a file. Text by default; `{ encoding: 'base64' }` gives the raw bytes as base64.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `relativePath` | `string` | Path relative to the plugin's data directory |
| `opts.encoding` | `'utf8' \| 'base64'` (optional) | `'utf8'` (the default) returns text; `'base64'` returns the raw bytes as base64 (no text extraction), so binary files survive intact. |

**Returns:** `Promise<string>` -- the file contents.

**Size limit:** a file over 64 MiB is refused before anything is read. There is no partial read, so a file that can grow past 64 MiB cannot be read whole.

**Example:**

```typescript
const config = await ctx.fs.readFile('config.json')
const parsed = JSON.parse(config)

// Raw bytes: read a picture as base64
const imageBase64 = await ctx.fs.readFile('photos/scan.jpg', { encoding: 'base64' })
```

---

### `writeFile(relativePath, content, opts?): Promise<void>`

Write a file. Creates it if it does not exist, overwrites it if it does. Parent directories are created automatically.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `relativePath` | `string` | Path relative to the plugin's data directory |
| `content` | `string` | What to write: UTF-8 text by default, or base64 when `opts.encoding` is `'base64'` |
| `opts.encoding` | `'utf8' \| 'base64'` (optional) | `'utf8'` (the default) writes text; `'base64'` decodes the string and writes the raw bytes, so binary files (images, PDFs, zips) survive intact. |
| `opts.append` | `boolean` (optional) | Adds this piece to the end of the file instead of replacing it. Default `false`. |
| `opts.durable` | `boolean` (optional) | Flushes a whole-file write to disk before it replaces the target (temporary file, flush, rename, flush folder). Default `false`; cannot be combined with `append`. |

**Returns:** `Promise<void>`

**Binary and large files:** a single base64 write may decode to at most 20 MiB; a malformed base64
string, or one that decodes past that, is refused and nothing is written. A bigger file is written in
pieces: send the first piece without `append`, then each later piece with `{ append: true }`. Each
piece is at most 20 MiB and the whole file at most 64 MiB; a piece that would take the file past
64 MiB is refused and none of it is written. Await each piece before sending the next, and split text
on whole characters.

**Example:**

```typescript
const report = generateReport(data)
await ctx.fs.writeFile('output/report.md', report)

// Nested directories are created automatically
await ctx.fs.writeFile('exports/2026/05/data.csv', csvContent)

// Raw bytes: write a picture you downloaded, in pieces when it is large
await ctx.fs.writeFile('photos/scan.jpg', firstChunkBase64, { encoding: 'base64' })
await ctx.fs.writeFile('photos/scan.jpg', secondChunkBase64, { encoding: 'base64', append: true })
```

---

### `exists(relativePath: string): Promise<boolean>`

Check whether a file exists.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `relativePath` | `string` | Path relative to the plugin's data directory |

**Returns:** `Promise<boolean>` -- `true` if the file exists, `false` otherwise.

**Example:**

```typescript
const hasConfig = await ctx.fs.exists('config.json')
if (!hasConfig) {
  await ctx.fs.writeFile('config.json', JSON.stringify(defaults))
}
```

---

### `listDir(relativePath?: string): Promise<string[]>`

List files in a directory. If no path is provided, lists the root of the plugin's data directory.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `relativePath` | `string` (optional) | Directory path relative to the plugin's data directory |

**Returns:** `Promise<string[]>` -- an array of filenames in the directory.

**Example:**

```typescript
// List root directory
const rootFiles = await ctx.fs.listDir()

// List a subdirectory
const reports = await ctx.fs.listDir('output')
for (const file of reports) {
  ctx.log.info(`Found report: ${file}`)
}
```

---

### `deleteFile(relativePath: string): Promise<void>`

Delete a file.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `relativePath` | `string` | Path relative to the plugin's data directory |

**Returns:** `Promise<void>`

**Example:**

```typescript
await ctx.fs.deleteFile('output/old-report.md')
```

---

### `zipCreate(destination, sources): Promise<{ entries, inputBytes, zipBytes }>`

Build a zip file from files in your data folder. Optional: check that `ctx.fs.zipCreate` exists before calling it. Zips are built one at a time across the whole app (a build holds about three times the size of its files in memory), so a call may wait for the one before it.

| Name | Type | Description |
|---|---|---|
| `destination` | `string` | Where the zip is written, relative to the data directory. An existing file is replaced by a whole zip. |
| `sources` | `{ path: string, name?: string }[]` | The files to put in, and the name each gets inside the zip (default: the file's own name; `folder/file.pdf` makes a folder). |

**Limits:** at most 5,000 files and 256 MiB of files together in one call. Past either, the call is refused before anything is read, with error `reason` `zip-too-many-files` or `zip-too-large`. A name that is empty, absolute, has a `..` part or a backslash is refused (`zip-bad-name`), as is a duplicate (`zip-duplicate-name`) or a source that is not a file (`zip-not-a-file`).

```typescript
await ctx.fs.zipCreate?.('packets/ava-2026.zip', [
  { path: 'scans/page-1.jpg', name: 'evidence/page-1.jpg' },
  { path: 'scans/report.pdf' }
])
```

---

### `zipList(relativePath): Promise<{ name, size, compressedSize, modified, isDirectory }[]>`

List what is inside a zip in your data folder. The zip can be any size: it is read from the disk one entry at a time, never loaded whole. More than 50,000 entries is refused (`zip-too-many-entries`). Entry names are labels from the zip, so never join one to a path; a zip with an entry named like a path out of its folder (`../x`, a full path) stops the read at that entry (`zip-unsafe-name`), and nothing is ever written to disk. A file that is not a zip, or is damaged, is `zip-unreadable`. Optional.

---

### `zipReadEntry(relativePath, name, opts?): Promise<string>`

Read one entry of a zip by its exact name: text by default, `{ encoding: 'base64' }` for raw bytes. The entry may be up to 64 MiB uncompressed (`zip-entry-too-large` past that, judged by what really comes out of the zip, not only the size it claims); a name not in the zip is `zip-no-such-entry`; a password-protected entry is `zip-encrypted`. Nothing is written to disk. Optional.

---

### `zipReadEntries(relativePath, names, opts?): Promise<{ name, content }[]>`

Read several entries of a zip in ONE walk of its directory, in the order you name them. Reading entries one call at a time walks the whole directory on every call, so a zip of thousands of files is unpacked a batch at a time: up to 5,000 names per call, and at most 64 MiB of entries together (`zip-entry-too-large` past that: ask for fewer at a time). A name not in the zip is `zip-no-such-entry`; a name given twice is `zip-duplicate-name`. Optional.

## Notes

- All paths are relative to the plugin's data directory. Attempting to use absolute paths or `..` to escape the sandbox will be rejected.
- Files are read and written as UTF-8 strings by default; pass `{ encoding: 'base64' }` for raw bytes.
- The `storage` permission covers the Filesystem API, [Storage](./storage), and [Database](./db) APIs together. Declaring `storage` once in your manifest grants access to all three.
- For bundled read-only assets (templates, default configs), use the frontend [Assets](./index#assets) bridge API instead.

### `Omniscio.fs.thumbnail(path, opts?)` (your screen only)

A small preview picture of a picture file in your files area, for a gallery or a file list.

| Name | Type | Description |
|---|---|---|
| `path` | `string` | The picture, inside your files area |
| `opts.size` | `160 \| 320 \| 480 \| 640` (optional) | The longest side in pixels; 160 when left out |

Resolves `{ contentType, base64, width, height }`: always a JPEG, with see-through areas laid on
white (a picture that is entirely see-through comes out white). A small picture may come back larger
than it is: on some computers the preview is scaled up to `size`, so a 100 x 100 picture can come
back 160 x 160. Only
png, jpg, jpeg and webp files are previewed; a picture over 64 MB is refused, and an empty file, a
file that is not really a picture and a file that cannot be read are each refused with one plain
sentence. The background program's `ctx.fs` has no `thumbnail`.
