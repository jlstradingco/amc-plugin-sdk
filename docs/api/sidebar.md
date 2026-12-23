# Sidebar

Control your plugin's sidebar appearance -- update the badge count and manage the list of items shown beneath your plugin in Omniscio's sidebar.

<ApiGate namespace="sidebar" />

::: danger `status` is REQUIRED, and a row without it never appears
The host checks every row you send. A row that fails a check is **dropped**, and the rows around it are kept. A row without `status` fails, so `setItems()` resolves successfully and *that row* does not appear. The host writes **one warning to its log per call** naming the first dropped row.

If **every** row fails, you have sent an empty list, so your list empties. At most **200 items** per call; a longer array is rejected outright.

The type has required `status` since 2026-08-11, so the compiler catches this. To see which rows Omniscio would drop and why, use [`validateSidebarItems`](#checking-rows-before-you-send-them).
:::

## SidebarItem

The `setItems()` method accepts an array of `SidebarItem` objects:

```typescript
interface SidebarItem {
  id: string               // Unique identifier for the item
  title: string            // Display text
  status: string           // REQUIRED status label (shown as a chip)
  subtitle?: string        // A second, smaller line under the title
  needsYou?: boolean       // If true, item shows an attention indicator
  progress?: number        // Progress percentage (0-100)
  currentStep?: number     // Current step in a multi-step process
  totalSteps?: number      // Total steps in a multi-step process
  grade?: string           // Up to 5 chars, e.g. 'A+' — a badge beside the title
  score?: number           // 0-100, shown beside the grade
  selected?: boolean       // This is the item the person has open
  canDelete?: boolean      // Offer a Delete action on the row's menu
  pinned?: boolean         // Keep this row at the top, marked with your own icon
  views?: string[]         // View ids (from ui.sidebar.views) this row belongs to; at most 8
  tag?: string             // Up to 40 chars — a short chip shown beside the subtitle
  tagColor?: 'neutral' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'teal' | 'orange' | 'pink'
}
```

## Methods

### `setBadge(count: number): void`

Set the numeric badge shown on your plugin's sidebar icon. Pass `0` to clear the badge.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `count` | `number` | Badge count to display. `0` hides the badge |

**Returns:** `void`

**Example:**

```typescript
// Frontend
window.Omniscio.sidebar.setBadge(3)   // Show "3" badge
window.Omniscio.sidebar.setBadge(0)   // Clear badge

// Backend
ctx.sidebar.setBadge(5)
```

---

### `setItems(items: SidebarItem[]): void`

Replace the list of items shown under your plugin in the sidebar. Each item can display a title, status, progress, and attention indicator.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `items` | `SidebarItem[]` | Array of sidebar items to display |

**Returns:** `void`

**Example:**

```typescript
// Frontend
window.Omniscio.sidebar.setItems([
  { id: 'task-1', title: 'Security Audit', status: 'running', progress: 45 },
  { id: 'task-2', title: 'Code Review', status: 'waiting', needsYou: true },
  { id: 'task-3', title: 'Deploy', status: 'building', currentStep: 2, totalSteps: 5 },
])

// Backend
ctx.sidebar.setItems([
  { id: 'scan-1', title: 'Dependency Scan', status: 'complete' },
  { id: 'scan-2', title: 'License Check', status: 'running', progress: 80 },
])

// Clear all items
window.Omniscio.sidebar.setItems([])
```

## Notes

- Rows are checked one by one. Good rows show, bad rows are dropped, and a batch where every row is bad empties your list. The page and your backend go through the same check.
- The badge count and item list are independent. Setting items does not affect the badge count, and vice versa.
- Calling `setItems()` replaces the entire list. To update a single item, re-send the full array with the updated item included.
- The `needsYou` flag shows an attention indicator (amber dot) on the item, consistent with Omniscio's "Needs You" pattern for sessions.
- The `progress` field renders a progress bar when provided (0--100 range).
- `currentStep` and `totalSteps` display as "Step 2/5" text when both are provided.
- `subtitle` renders a second, smaller line under the title.
- `grade` and `score` render a letter badge and a number beside the title. When both are given, the status chip is not shown for that row.
- `selected` marks the item the person currently has open, so the row reads as the active one.
- `canDelete` offers a Delete action on the row's right-click menu (Shift+F10 from the keyboard). Delete sends your panel the `deleteItem` command with `{ itemId }`, so handle that command before setting the flag.
- `pinned` keeps that row at the top of the list and shows **your plugin's own icon** in place of the row's status dot — the mark used at the top of the column. Omniscio does not reorder your rows, so send a pinned row first to keep it there; a [reorderable list](#reordering-the-list) draws pinned rows above every other row anyway and never lets one be moved. A pinned row's accessible name reads `<title>, pinned`.
- `views` lists the view ids (from `ui.sidebar.views`) this row belongs to. An id no declared view matches is ignored, and a row in no view shows only under **All**.
- `tag` draws a short chip beside the row's subtitle, and `tagColor` picks its colour from the fixed token palette: `neutral` (the default when absent or unknown), `sky`, `emerald`, `amber`, `rose`, `violet`, `teal`, `orange` or `pink`. An off-palette token (including a raw colour or class string) fails the row check, so the host drops that row with the usual one-warning-per-call. The tag also joins the row's accessible name.
- `setItems` needs no permission; `setBadge` needs the `notifications` permission. Every plugin can update its sidebar appearance once it holds the permission its call needs.

## Views, tags, filtering and sorting

Three additive manifest options shape the column without changing what a plugin that declares none
sees:

```json
{
  "ui": {
    "sidebar": {
      "title": "Fieldnotes",
      "icon": "notebook-pen",
      "views": [
        { "id": "open", "label": "Open" },
        { "id": "done", "label": "Done" }
      ],
      "filterable": true,
      "sortable": true
    }
  }
}
```

- **Views** — up to 8 `{ id, label }` pairs (1–40 characters each). The column draws a tab strip
  under the header starting with **All**, then your declared views in order. Pick a view and the
  list keeps only rows whose `views` include that id. Ids no view declares never become tabs; if
  the active view is no longer declared the column falls back to **All**.
- **Filter** — `filterable: true` adds a Filter menu offering **All tags** plus each distinct tag
  the rows carry, and picking one keeps the matching rows.
- **Sort** — `sortable: true` adds a Sort menu with **Default order**, **Title A–Z** and
  **Title Z–A**. Titles compare folded for search (case and accents ignored) and ties keep their
  existing order.
- **Combined** — search, view, tag filter and sort all apply together; sort runs last. The
  no-matches **Clear search** / **Clear filters** button resets the search, view and tag narrowing.
  While any of them (including sort) narrows the list, a reorderable list hides its drag grips.

## Searching the list

Set `ui.sidebar.search` to `true` in your manifest to put a search field under the column's header. It
filters your rows by `title`, ignoring case and accents, and Escape clears it. When nothing matches,
the column shows "No matches" with a **Clear search** button, and — if you also set
`ui.sidebar.newItem` — a **Search for "..."** button that sends your panel the `createNew` command
with the typed text in its payload:

```typescript
window.Omniscio.commands.onCommand((command, payload) => {
  if (command === 'createNew') {
    openNewItemEditor(payload?.query as string | undefined)
  }
})
```

## Reordering the list

Set `ui.sidebar.reorderable` to `true` in your manifest to let the person put your rows in their
own order. Every row that is **not** pinned gets a grip on its left; dragging the grip moves the row,
and <kbd>Alt</kbd>+<kbd>ArrowUp</kbd> / <kbd>Alt</kbd>+<kbd>ArrowDown</kbd> do the same while the
row has focus. Rows marked `pinned` always stay at the top and never move, so nothing can be dropped
above them. While a search field, view tab, tag filter or title sort is active the grips are hidden,
because a narrowed or re-sorted list is not the whole order.

On every drop or key move, Omniscio shows the new order straight away and sends your panel one
command:

```typescript
window.Omniscio.commands.onCommand(async (command, payload) => {
  if (command !== 'reorderItems') return
  const nextOrder = Array.isArray(payload?.itemIds) ? payload.itemIds : []
  try {
    await saveOrder(nextOrder)
    window.Omniscio.sidebar.setItems(orderedBy(nextOrder, items))
    return { ok: true }
  } catch {
    return { ok: false }
  }
})
```

- `itemIds` is the **full** new order of the rows that are not pinned — not just the row that moved.
  Pinned rows are left out, since they never move.
- **Answer the reorder.** Return (or resolve) `{ ok: true }` once your save succeeds, and
  `{ ok: false }` — or throw — when it fails. Omniscio keeps the new order only on `{ ok: true }`; on
  `{ ok: false }`, a thrown error, or no answer within 5 seconds it puts the saved order back. A
  handler that returns nothing (`undefined`) keeps the older behavior, where the order stays once
  your panel has picked the command up. An older Omniscio ignores the answer, so returning it is
  harmless there.
- Your next [`setItems()`](#setitemsitems-sidebaritem-void) is the truth. Omniscio keeps showing
  the order the person just made until you push again, and the moment your next push arrives that
  push wins — so if the two differ, send rows in the order you actually stored.
- A list you make reorderable is drawn in exactly the order you send, pinned rows first. The "Needs
  You" section is not split out of a reorderable list, because the order would then belong to
  something other than the person; a row that needs attention still shows its attention mark.

## Checking rows before you send them

`validateSidebarItems(items)` from `@omniscio/plugin-sdk` runs the same row checks as Omniscio, with limits generated from the app. It returns the rows Omniscio would keep, the rows it would drop, and a refusal when the whole batch is turned away (more than 200 rows, or not a list).

```typescript
import { validateSidebarItems } from '@omniscio/plugin-sdk'

const check = validateSidebarItems([
  { id: 'a', title: 'Scan', status: 'running' },
  { id: 'b', title: 'Deploy' },
])
// check.kept    -> [{ id: 'a', ... }]
// check.dropped -> [{ index: 1, id: 'b', reason: '...' }]
// check.refused -> undefined
```

Each dropped entry has the row's `index`, its `id` when it has one, and the first `reason` the row failed. The [dev shell](../guide/dev-shell) shows your rows and the dropped ones with their reasons.

## Which sidebar feature should I use?

Omniscio has two sidebar surfaces, and a plugin can use either or both.

| | Widget tiles | Sidebar rows |
|---|---|---|
| What it is | A tile you declare in `ui.widgets` and fill with `widget.set` | A list of rows from `sidebar.setItems`, plus a badge from `setBadge` |
| Where it shows | In the person's Widget Sidebar, where they add it from the **Add** picker | Under your plugin in Omniscio's sidebar |
| What you send | A [widget spec](./widget): a number, a list, a chart, a note, or progress, with optional buttons | Rows with a title, a required `status`, and optional progress, steps or an attention flag |
| Permission | `chrome` and `chrome.widget` | None for `setItems`; `notifications` for `setBadge` |

Use a **widget tile** for a glanceable reading the person chooses to keep in view. Use **sidebar rows** for the plugin's own list of things, such as scans or tasks, with the badge beside it. See [Widget](./widget).
