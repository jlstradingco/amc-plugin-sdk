# Share

Publish an HTML page or one picture to Omniscio Shares as a public or workspace-only link, read how often a link this plugin published was opened, and take the link down again.

**Availability:** Webview only (`Omniscio.share`). There is no `ctx.share`.
**Required Permission:** `firebase` (`publishArtifact`, `revokeArtifact`, `getArtifactViews`); `share.images` (`publishImage`)

::: warning Anyone with the link can read the page by default
A link opens for anyone who has it unless you ask for workspace-only. Publish only what the user has asked you to publish, and tell them that a link was created.
:::

## Permissions

`firebase` is a standard permission. Omniscio shows it to the user as "Firebase: List your signed-in Firebase accounts and projects, and start a Firebase login". The same permission covers the [Firebase API](./firebase) and this one.

```json
{
  "permissions": ["firebase"]
}
```

`share.images` is an elevated permission, shown as "Share Pictures". It covers `publishImage` only. A plugin that also takes its pictures down with `revokeArtifact`, or reads their views with `getArtifactViews`, declares both.

## Who can open the link

`publishArtifact` and `publishImage` take an optional `viewAudience`:

- `'link'` (the default): anyone with the link can open it.
- `'workspace'`: only signed-in members of the person's workspace can open it.

Check `host.getCapabilities()` for `share-view-audience` before you pass the field. An older Omniscio ignores it on `publishArtifact` and publishes a link anyone can open, and refuses the whole call on `publishImage`. When the person is signed out or is not in a workspace, a workspace-only publish is refused with `SHARE_NO_WORKSPACE` and nothing is published. If the token is missing, do not fall back to a public link for content meant for the team.

`publishVideo` takes no audience.

You choose the audience only when you publish. You cannot change it afterwards: publishing the same page again with another audience makes a new link, so take the old one down with `revokeArtifact`. The person can still change the audience in Shares, where a workspace-only link shows a Workspace badge.

## Methods

### `publishArtifact(opts: BridgeSharePublishRequest): Promise<BridgeSharePublishResult>`

Publish a page and resolve its link.

**Returns:** `Promise<BridgeSharePublishResult>`. Keep the `token`: it is the only way to take the link down later, and the key for `getArtifactViews`.

**Rejects** when the share is refused. Branch on `err.code` rather than the message:

| `err.code` | Meaning |
|---|---|
| `SHARE_SIGN_IN_REQUIRED` | The user is not signed in, so Omniscio cannot publish |
| `SHARE_TOO_LARGE` | The page is over the size limit |
| `SHARE_NO_WORKSPACE` | You asked for a workspace-only link and the person is not in a workspace (or is signed out); nothing was published |

`err.code` is always a `BridgeHostFailureCode` (the app's error vocabulary plus `firebase-quota`), so other refusals such as `FORBIDDEN`, `NO_PERMISSION`, `DISK_FULL` or `READ_ONLY` may arrive too. Treat an unfamiliar code as a generic failure.

---

### `publishImage(opts: BridgeSharePublishImageRequest): Promise<BridgeSharePublishResult>`

Publish one PNG (up to 5,242,880 bytes) or one GIF (up to 8,388,608 bytes) as an image page and resolve its link. Requires `share.images`, which is shown to the user as "Share Pictures"; `firebase` does not grant it.

- Omniscio reads the picture type from the bytes. A GIF named `.png` is published as a GIF; anything that is not a PNG or GIF is refused.
- The link is always a page with a report link and comments off. The call has no option to turn comments on.
- Comment and application blocks in a GIF are removed (its loop count is kept), and so are a PNG's text chunks.
- `expiresInDays` is 1, 7 or 30. Omit it for 30 days.
- `viewAudience` is `'link'` (the default) or `'workspace'`; see [Who can open the link](#who-can-open-the-link).

**Rejects** with `SHARE_TOO_LARGE` for a picture over its type's limit, `SHARE_SIGN_IN_REQUIRED` when the user is not signed in, and `SHARE_NO_WORKSPACE` for a workspace-only publish with no workspace.

---

### `getArtifactViews(opts: { token: string }): Promise<BridgeShareViews | null>`

Read how often a link this plugin published was opened. Requires `firebase`; an image-only plugin must also declare `firebase` to read views. Check `host.getCapabilities()` for `share-artifact-views` first.

**Returns:** `Promise<BridgeShareViews | null>`. `null` for any token that is not one of this plugin's links, including one that was cleared some time after it was taken down.

- `viewCount` is how many times people opened the link in a browser. It counts once per network per day, so several opens from one place in a day count once. A click from a web page on another site, such as web mail, may not count; some link-preview fetches can; the person's own browser opens count. On a workspace-only link, only members who got in count.
- `lastViewedAt` is an ISO timestamp, or `null` if the link was never opened.
- `live` is `false` once the link expired or was taken down, including a take-down still being retried.
- The count reaches the app a few minutes late and only while the app runs signed in. It stops moving once the link is taken down.
- At most 120 reads a minute per plugin; past that the call rejects with `RATE_LIMITED`.

---

### `revokeArtifact(opts: { token: string }): Promise<BridgeShareRevokeResult>`

Take down a link this plugin published.

**Returns:** `Promise<BridgeShareRevokeResult>`

A plugin can only revoke links it published itself. For any other token (another plugin's, one the user made, or one that does not exist) the call resolves `{ revoked: false, deferred: false }`.

## Types

```typescript
interface BridgeSharePublishRequest {
  /** The page to publish, as one self-contained HTML document, up to 20 MB. */
  html: string
  /** Defaults to `artifact.html`. */
  fileName?: string
  /** Defaults to `Shared artifact`. */
  title?: string
  /** Show the page edge to edge. Defaults to `false`. */
  fullBleed?: boolean
  /**
   * Who may read comments: anyone who can open the page without signing in (`public`), anyone with
   * the link after signing in (the default), or workspace members only. Posting a comment always
   * needs the reader's own sign-in.
   */
  commentAudience?: 'link' | 'workspace' | 'public'
  /**
   * Who can open the link: anyone with it (the default), or only signed-in members of the person's
   * workspace. Check `host.getCapabilities()` for `share-view-audience` first: an older Omniscio
   * ignores this field here and the link opens for anyone. The person can still change it in Shares.
   */
  viewAudience?: 'link' | 'workspace'
  /**
   * A SHORTER life than the 30-day default, in whole days from 1 to 30. Omit it for 30 days.
   * A value outside that range is refused rather than clamped.
   */
  expiresInDays?: number
}

interface BridgeSharePublishImageRequest {
  /** One PNG or GIF as plain base64, no `data:` prefix. */
  base64: string
  /** Shown as the picture's name. Its extension is replaced by the real type. */
  fileName?: string
  title?: string
  /**
   * Who can open the link: anyone with it (the default), or only signed-in members of the person's
   * workspace. Check `host.getCapabilities()` for `share-view-audience` first: an older Omniscio
   * refuses the call when this field is present. The person can still change it in Shares.
   */
  viewAudience?: 'link' | 'workspace'
  /** 1, 7 or 30. Omit it for 30 days. */
  expiresInDays?: 1 | 7 | 30
}

interface BridgeSharePublishResult {
  /** Pass this to `revokeArtifact` to take the link down. */
  token: string
  /** The public link. */
  url: string
  /** When the link stops working, as an ISO timestamp. `null` for a link that never expires. */
  expiresAt: string | null
}

interface BridgeShareRevokeResult {
  /** `true` once the link no longer works. */
  revoked: boolean
  /** `true` when taking the link down could not finish yet and will be retried. */
  deferred: boolean
}

interface BridgeShareViews {
  /** How many times people opened the link. */
  viewCount: number
  /** When the link was last opened, as an ISO timestamp, or `null` if it never was. */
  lastViewedAt: string | null
  /** `false` once the link expired or was taken down. */
  live: boolean
}
```

## Example

```typescript
const omniscio = window.Omniscio ?? window.AgentMC

let lastToken: string | null = null

async function shareReport(html: string): Promise<string | null> {
  try {
    const capabilities = await omniscio.host.getCapabilities()
    const canLimitToWorkspace = capabilities.includes('share-view-audience')
    if (!canLimitToWorkspace) {
      omniscio.toast.show({
        type: 'warning',
        message: 'Update Omniscio to share this with your team only.'
      })
      return null
    }
    const { token, url } = await omniscio.share.publishArtifact({
      html,
      title: 'Weekly report',
      expiresInDays: 14,
      viewAudience: 'workspace'
    })
    lastToken = token
    return url
  } catch (err) {
    const code = (err as { code?: string }).code
    if (code === 'SHARE_SIGN_IN_REQUIRED') {
      omniscio.toast.show({ type: 'warning', message: 'Sign in to Omniscio to share.' })
    } else if (code === 'SHARE_TOO_LARGE') {
      omniscio.toast.show({ type: 'error', message: 'That page is too large to share.' })
    } else if (code === 'SHARE_NO_WORKSPACE') {
      omniscio.toast.show({ type: 'warning', message: 'Join a workspace to share this with your team only.' })
    } else {
      omniscio.toast.show({ type: 'error', message: 'Could not publish the page.' })
    }
    return null
  }
}

async function unshare() {
  if (lastToken === null) return
  const result = await omniscio.share.revokeArtifact({ token: lastToken })
  if (result.deferred) {
    omniscio.toast.show({ type: 'info', message: 'The link will be taken down shortly.' })
  }
}
```

## Notes

- Webview only.
- A link published without an expiry set lasts 30 days. Ask for a shorter one with `expiresInDays`, from 1 to 30 whole days; a value outside that range is refused. A link is never given a longer life than 30 days.
- The result reports `expiresAt`, the moment the link stops working. Read it rather than assuming it matches what you asked for: publishing a page that already has a live link can shorten that link, and the date you get back is always the real one.
- A page must be one self-contained HTML document of at most 20 MB.
- `@omniscio/plugin-sdk/browser` exports `BridgeShare`, `BridgeSharePublishRequest`, `BridgeSharePublishImageRequest`, `BridgeSharePublishResult`, `BridgeShareRevokeResult`, `BridgeShareViews` and `BridgeHostFailureCode`.
