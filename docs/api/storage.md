# Storage

Simple key-value storage for persisting plugin data across sessions and restarts.

<ApiGate namespace="storage" />

::: warning AI agents can read and change this storage
By default an AI agent session on the person's computer can list and read your plugin's storage keys
through Omniscio's local control server. It can change or delete a key only when your manifest opts in
with `storage.kv.agentWritable: true`, and you can close reads with `storage.kv.agentReadable: false`
or hide single keys with `storage.kv.agentHidden`. Never keep secrets here (use [`ctx.secrets`](./secrets)
for credentials), and never act on a stored value as if it were an instruction without checking it
yourself. To take commands from your panel safely, use the [command channel](../guide/commands),
which keeps nothing in storage. See [the manifest storage options](../guide/manifest#the-key-value-store-storagekv).
:::

## Methods

### `get(key: string): Promise<unknown>`

Retrieve a stored value by its key.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `key` | `string` | The key to look up |

**Returns:** `Promise<unknown>` -- the stored value, or `null` if the key does not exist. (The `createTestContext()` and dev shell mocks answer `undefined` for a missing key instead.)

**Example:**

```typescript
// Frontend
async function readLastRun() {
  const lastRun = await window.Omniscio.storage.get('lastRun')
}

// Backend
const lastRun = await ctx.storage.get('lastRun')
```

---

### `set(key: string, value: unknown): Promise<void>`

Store a value under a key. Overwrites any existing value for that key.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `key` | `string` | The key to store under |
| `value` | `unknown` | The value to store (must be JSON-serializable) |

**Returns:** `Promise<void>`

**Example:**

```typescript
// Frontend
async function saveStorage() {
  await window.Omniscio.storage.set('lastRun', Date.now())
  await window.Omniscio.storage.set('config', { theme: 'dark', limit: 50 })
}

// Backend
await ctx.storage.set('lastRun', Date.now())
await ctx.storage.set('config', { theme: 'dark', limit: 50 })
```

---

### `getVersioned(key: string): Promise<{ value: unknown; version: number }>`

Optional: `ctx.storage.getVersioned` is typed optional and is absent in `createTestContext()` and
the dev shell's mock context, so guard before you call it:

```typescript
if (ctx.storage.getVersioned) {
  const held = await ctx.storage.getVersioned('spend')
}
```

Read a value together with its version. Every write bumps the version by one. A key that was never
written (or was deleted) has version `0` and value `null`.

---

### `set(key, value, { ifVersion }): Promise<{ ok: true; version } | { ok: false; conflict: true; version; value }>`

Compare-and-set. The write happens only if the stored version still equals `ifVersion`; the compare
and the write are one atomic step in Omniscio's database. On success the answer carries the new
version. On a conflict nothing is written, and the answer carries the CURRENT version and value so
you can merge and try again. Use `ifVersion: 0` to create a key only if it does not exist yet.

```typescript
type Spend = { total: number }

async function addSpend(ctx: PluginContext, cost: number): Promise<void> {
  if (!ctx.storage.getVersioned) return
  const read = await ctx.storage.getVersioned('spend')
  const stored = read.value
  const total =
    typeof stored === 'object' && stored !== null && 'total' in stored
      ? Number(stored.total)
      : 0
  const next: Spend = { total: total + cost }
  const answer = await ctx.storage.set('spend', next, { ifVersion: read.version })
  if (answer && !answer.ok) {
    // another window wrote first: answer.value is the newer figure, answer.version its version
  }
}
```

The mock context's `set` ignores `ifVersion` and returns nothing, so test conditional writes against
a real Omniscio build.

Deleting a key resets its version to `0`, so a writer holding `ifVersion: 0` can recreate it.

---

### `delete(key: string): Promise<void>`

Remove a key and its value from storage.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `key` | `string` | The key to delete |

**Returns:** `Promise<void>`

**Example:**

```typescript
// Frontend
async function clearStorage() {
  await window.Omniscio.storage.delete('lastRun')
}

// Backend
await ctx.storage.delete('lastRun')
```

---

### `list(prefix?: string): Promise<{ key: string; value: unknown }[]>`

List all stored key-value pairs, optionally filtered by a key prefix.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `prefix` | `string` (optional) | If provided, only keys starting with this prefix are returned |

**Returns:** `Promise<{ key: string; value: unknown }[]>` -- an array of key-value pairs.

**Example:**

```typescript
// Frontend -- list all entries
async function listStorageEntries() {
  const all = await window.Omniscio.storage.list()

  // Frontend -- list entries with a prefix
  const configEntries = await window.Omniscio.storage.list('config:')
}

// Backend
const all = await ctx.storage.list()
const configEntries = await ctx.storage.list('config:')
```

---

### `lastBackupAt(): Promise<string | null>`

Backend only, and optional: guard before you call it, because an older Omniscio and the mock contexts
do not have it. Answers when the newest backup of this computer in Omniscio's backup folder was started, as
an ISO time, or `null` when that folder holds no backup. A backup made with another computer's key is passed
over. It rejects when it cannot tell: the folder is missing or cannot be reached, a newer backup is
damaged, unfinished, dated in the future or without a key, or none carries this computer's key. One made as
Omniscio closes leaves out files and pictures. The time does not prove that your plugin's keys and
collections are in that backup. Nothing else about the backup is told: no folder, size or name.

**Returns:** `Promise<string | null>`

**Example:**

```typescript
// Backend
if (ctx.storage.lastBackupAt) {
  const at = await ctx.storage.lastBackupAt()
}
```

## Notes

- Values must be JSON-serializable (strings, numbers, booleans, arrays, plain objects). Functions, `Date` objects, and class instances will not round-trip correctly.
- Keys are scoped to your plugin. Two different plugins can use the same key name without conflict.
- For structured data with querying needs, use the [Database](./db) API instead.
