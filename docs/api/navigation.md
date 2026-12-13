# Navigation

Move the user to another part of Omniscio: one of their sessions, a conversation with a teammate, a built-in guided tour, a setting, or another plugin's panel.

**Availability:** Webview only (`Omniscio.navigation`). There is no `ctx.navigation`.
**Required Permission:** `navigation`

## Permissions

`navigation` is a standard permission. Omniscio shows it to the user as "Navigation: Navigate Omniscio to your sessions, projects, and views".

```json
{
  "permissions": ["navigation"]
}
```

::: warning Rate limited
Calls are limited per plugin to 10 in 5 seconds, so a runaway loop cannot keep taking the user's focus. Call these methods in response to something the user did, such as a click.
:::

## Methods

### `goToSession(sessionId: string): Promise<void>`

Show one of Omniscio's own sessions.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `sessionId` | `string` | The id of the session to show |

**Returns:** `Promise<void>`

---

### `openTeamChat(uid: string): Promise<void>`

Open the direct-message conversation with a teammate. This only opens the conversation. It sends nothing.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `uid` | `string` | The teammate's user id |

**Returns:** `Promise<void>`

---

### `showInApp(place: BridgeAppPlace): Promise<void>`

Show the user a place in Omniscio itself. Use it to let a lesson, a help page or an onboarding step say "show me where this is".

- `{ kind: 'tour', id }` starts one of Omniscio's built-in guided tours, such as `core-workflow` or `settings-tour`. A tour id this version of Omniscio does not have starts nothing.
- `{ kind: 'setting', query }` opens Settings and highlights the setting with that on-screen name, such as `Plain Speak`.
- `{ kind: 'plugin', pluginId, path? }` opens another plugin's panel. Pass its `pluginId` (the folder name it ships under, such as `omniscio-social`), and `path` to land on one of that plugin's declared deep-link paths. The plugin needs the same `navigation` permission, and the panel opens only if that plugin is installed and enabled.

This only moves the user. It never starts a session, changes a setting or sends anything.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `place` | `BridgeAppPlace` | `{ kind: 'tour', id: string }` (lowercase letters, digits and hyphens, up to 64), `{ kind: 'setting', query: string }` (1 to 200 characters), or `{ kind: 'plugin', pluginId: string, path?: string }` (`pluginId` of an installed plugin, `path` 1 to 2000 characters) |

**Returns:** `Promise<void>`

## Example

```typescript
const omniscio = window.Omniscio ?? window.AgentMC

openButton.addEventListener('click', async () => {
  try {
    await omniscio.navigation.goToSession(row.sessionId)
  } catch {
    omniscio.toast.show({ type: 'error', message: 'Could not open that session.' })
  }
})

messageButton.addEventListener('click', () => omniscio.navigation.openTeamChat(teammateUid))

tourButton.addEventListener('click', () => omniscio.navigation.showInApp({ kind: 'tour', id: 'core-workflow' }))

socialButton.addEventListener('click', () =>
  omniscio.navigation.showInApp({ kind: 'plugin', pluginId: 'omniscio-social' })
)
```

## Notes

- Webview only.
- To get a session id to navigate to, create one with [Sessions](./sessions) or read a granted one with [Session History](./session-history).
- `@omniscio/plugin-sdk/browser` exports `BridgeNavigation` and `BridgeAppPlace`.
