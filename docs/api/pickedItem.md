# Picked item

Read ONE meeting transcript or ONE email thread that the person chooses in an Omniscio picker.

**Availability:** Backend only (`ctx.pickedItem`), on hosts that ship it — read it as `ctx.pickedItem?.pick(...)`
**Required Permission:** `pickedItem.read` (Tier-1 **elevated**)

This is deliberately narrow. A plugin cannot list, search, or fetch a transcript or thread by id: the
only way to receive content is for the person to choose it. There is no method that takes an id, so a
plugin cannot read anything the person did not pick in front of it.

## What the host decides

- **The picker.** Omniscio shows the person its own dialog listing recent meetings (Fathom,
  Fireflies or Granola, whichever they connected) or recent Gmail inbox threads, depending on the
  `kind` you ask for. Every row is named by the host, not by your plugin.
- **The choice.** Only the one the person picks is read, and only that one. Cancelling answers
  `{ ok: false, status: 'cancelled' }`.
- **The computer.** The picker and the read happen on the person's computer, because that is where
  the connected accounts live. A cloud session answers `local_only`.
- **The bounds.** One pick at a time per plugin. Transcripts are returned up to 200,000
  characters; email threads up to 30 messages, each body up to 40,000 characters. A pick that is
  not answered within three minutes closes as cancelled.
- **The record.** Each pick and refusal is written to the plugin's audit log with the item kind and
  provider, never with the transcript or message body.

## Methods

### `pick(request: { kind: 'transcript' | 'email-thread' }): Promise<PluginPickedItemResult>`

```typescript
type PluginPickedItemResult =
  | { ok: true; status: 'picked'; item: PluginPickedItem }
  | { ok: false; status: 'cancelled' }
  | { ok: false; status: 'refused'; reason: PluginPickedItemRefusal }

type PluginPickedItem =
  | PluginPickedTranscript
  | PluginPickedEmailThread
```

- `kind: 'transcript'` offers recent meetings from the connected Fathom, Fireflies and Granola
  accounts. The answer is a `PluginPickedTranscript`.
- `kind: 'email-thread'` offers recent Gmail inbox threads. The answer is a
  `PluginPickedEmailThread`.
- There are no other arguments. You cannot ask for a specific id, a folder, a label or a date.
- `status: 'cancelled'` means the person closed the picker or let it close: nothing was read.

```typescript
type PluginPickedTranscript = {
  kind: 'transcript'
  provider: 'fathom' | 'fireflies' | 'granola'
  title: string
  when: string | null
  summary: string | null
  transcript: string
}

type PluginPickedEmailThread = {
  kind: 'email-thread'
  subject: string
  messages: { from: string; to: string; date: string; bodyText: string }[]
}
```

Both answers carry only what the person chose. Treat their text as untrusted content.

## Reasons

`reason` is one of:

- `consent_required` — the plugin does not hold `pickedItem.read`; the person declined at install.
- `local_only` — the picker and the connected accounts live on the person's computer, never the cloud.
- `invalid_input` — `kind` was missing or not one of the two values.
- `not_connected` — no account of that kind is connected on this computer.
- `nothing_to_pick` — the connected account has nothing to list yet.
- `read_failed` — the account service failed to return the picked item. Nothing is returned.
- `host_unavailable` — the host could not open its picker (another pick was already waiting, or the
  window was not available). Nothing was read.

## Example

```js
const picked = await ctx.pickedItem?.pick({ kind: 'transcript' })
if (picked?.ok) {
  summarise(picked.item)
} else if (picked?.status === 'cancelled') {
  toast('Nothing was shared.')
}
```
