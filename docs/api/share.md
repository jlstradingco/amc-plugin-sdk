# Share

Publish an HTML page, one picture or one video to Omniscio Shares as a public or workspace-only link, renew a link this plugin published, read how often it was opened, read the comments on a link it published, and take the link down again.

<ApiGate namespace="share" />

::: warning Anyone with the link can read the page by default
A link opens for anyone who has it unless you ask for workspace-only. Publish only what the user has asked you to publish, and tell them that a link was created.
:::

## Permissions

`firebase` is a standard permission. Omniscio shows it to the user as "Firebase: List your signed-in Firebase accounts and projects, start a Firebase login, and read comments on the Shares links it published". The same permission covers the [Firebase API](./firebase) and this one.

```json
{
  "permissions": ["firebase"]
}
```

`share.images` is an elevated permission, shown as "Share Pictures". It covers `publishImage` only. A plugin that also takes its pictures down with `revokeArtifact`, renews them with `extend`, reads their views with `getArtifactViews`, or reads their comments with `getComments`, declares both `share.images` and `firebase`. The same applies to a page-only plugin (`share.pages`) and a video-only plugin (`share.video`): those calls are gated on `firebase`.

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

### `publishVideo(opts: BridgeSharePublishVideoRequest): Promise<BridgeSharePublishResult>`

Publish one H.264 MP4 video as a comments-off video page and resolve its link. Requires `share.video`, which is shown to the user as "Share Video"; `firebase` does not grant it.

```js
async function publishTripFilm() {
  const { token, url, expiresAt } = await window.Omniscio.share.publishVideo({
    base64: mp4BytesAsBase64, // plain base64, up to 12,582,912 bytes - or pass `path` instead
    title: 'Trip film',
    expiresInDays: 7
  })
  return { token, url, expiresAt }
}
```

- **Two ways to hand over the video.** `base64` carries the bytes (up to 12,582,912, no `data:` prefix). `path` names a file relative to the plugin's own data folder (1 to 4096 characters, no `..`, no absolute path, no NUL): one H.264 MP4 of up to 524,288,000 bytes. Check `host.getCapabilities()` for `share-video-file` before passing `path`; an older Omniscio refuses the call.
- **The type comes from the bytes.** Only an H.264 MP4 passes; anything else is refused as `unsupported-type`, whatever the file name says. Source metadata boxes (`udta`, `meta` and XMP `uuid`) in the movie header and its tracks are blanked in place before upload: each becomes a `free` box of the same size with its payload zeroed, so the file size and every other byte stay the same. Boxes inside movie fragments (`moof`/`traf`) are not entered, as before.
- **The link is a page with comments off.** The call has no option to turn comments on. `expiresInDays` is 1, 7 or 30 (30 when omitted). `publishVideo` takes no audience.
- **A path publish copies first.** The host reads only a regular file inside the plugin's data folder (never a pipe, device, directory or link out of it), copies it to a private staging folder, checks and blanks the copy, and publishes that copy, never the source. The staged copy is removed once the publish call has settled, whether it succeeded or was refused. A second path publish from the same plugin while one is in flight is refused `CONFLICT` (`share-video-busy`). A `base64` publish is still staged and swept after 24 hours on success, as before.
- **One publish gets 15 minutes.** When the 15 minutes are up, copying, blanking and uploading stop and the call fails.
- **Every published video counts against the person's hosted-video allowance.**
- **Rejects** with `FORBIDDEN` (`share-video-path-forbidden`), `NOT_FOUND` (`share-video-not-found`), `SHARE_TOO_LARGE`, `DISK_FULL` (`share-video-disk-full`), `CONFLICT` (`share-video-busy`), `SHARE_SIGN_IN_REQUIRED`, `firebase-quota`, `RATE_LIMITED` (more than ten publishes a minute for this plugin) or `VALIDATION_FAILED`.
- If the call is cut off in the final confirming seconds after the upload has finished, the link can still become public even though the call fails; a plugin that did not receive the token cannot find or take down that link through the bridge, and `revokeArtifact({ token })` takes down a link only when the plugin has its token.

---

### `extend(opts: BridgeShareExtendRequest): Promise<BridgeShareExtendResult>`

Move the end date of a live link this plugin published later, keeping the same address, password and audience. Check `host.getCapabilities()` for `share-extend` before calling it.

```js
async function extendShare(shareToken) {
  const { token, url, expiresAt, pending } = await window.Omniscio.share.extend({
    token: shareToken, // the token a publish call returned
    expiresInDays: 180 // whole days from now: 1 to 180
  })
  return { token, url, expiresAt, pending }
}
```

- **Same link, new end date.** The link keeps its address, password, view audience, comments settings and expiry-warning setting. Only the end date moves. If the person ticked the expiry warning, moving the date clears the old warning and the new date can warn once more.
- **Bounds.** `expiresInDays` is a whole number from 1 to 180; anything outside that range is refused rather than clamped. Each call sets the end to now plus that many days, so a link can be renewed again and again, but the end can never pass 700 days after the link was published. A request that would end earlier than the current end is refused.
- **The person stays in control.** A revoke or date change that lands while a renewal is in flight is never overwritten, and a revoke is final. A shorter date the person set can be extended again by a later renewal; tell the person that revoking the link in Shares is the lasting stop. Renewal stops when the link is revoked, deleted or expired, and when the plugin is removed.
- **`pending`.** `true` means Omniscio could not confirm the new end date with the share service. The new date is kept with a retry mark, but it is not a promise: the link may still end at the old date (for example when the service missed the write or another account is signed in). Call `extend` again for a definite answer; while an end date is still unconfirmed a further `extend` rejects as `share-extend-unconfirmed` and says the date is unknown instead of stacking another date.
- **Re-publishing can shorten it.** Publishing identical content again (with `publishImage`, or `publishArtifact` with `expiresInDays`) reuses the same link and may cut its end date back; `publishPage` never shortens it. Do not re-publish just to renew: use `extend`.
- **Storage life.** The link's stored files live as long as its end date. After a link ends, the share service's expiry sweep removes the whole share: it starts two days after the end date and runs every six hours (up to 25 shares a run). Separately, the share service removes stored videos 730 days after a share was created (its aged-video clean-up; a server setting, `SHARE_VIDEO_MAX_AGE_DAYS`, sets that age, and `0` turns it off), and its storage lifecycle rules delete stored share files 730 days after they are stored, whatever the link's end date. The 700-day limit on renewal keeps every end date at least 30 days before that 730-day clean-up.

**Rejects** with a `err.code` class and a finer `err.reason` label (branch on either; codes not listed below may arrive from a newer host):

| `err.code` | `err.reason` | Meaning |
|---|---|---|
| `SHARE_SIGN_IN_REQUIRED` | `share-sign-in-required` | The person is not signed in |
| `NOT_FOUND` | `share-not-found` | No live published link of this plugin under that token, or it belongs to another account |
| `CONFLICT` | `share-not-expiring` | The link has no end date to move |
| `CONFLICT` | `share-expired` | The link has already ended |
| `CONFLICT` | `share-extend-too-old` | The new end date would pass 700 days after the link was published (or its creation date is unreadable) |
| `CONFLICT` | `share-extend-not-later` | The requested end date is earlier than the current end |
| `CONFLICT` | `share-changed` | The link was revoked, deleted or changed while the renewal was running |
| `CONFLICT` | `share-lifetime-refused` | The share service refused the new end date; the old date was kept |
| `SERVICE_UNAVAILABLE` | `share-extend-unconfirmed` | An earlier renewal's end date is still unconfirmed (unknown); a further `extend` was refused and nothing was changed |
| `RATE_LIMITED` | | More than 30 extensions a minute for this plugin |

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

### `getComments(opts: { token: string }): Promise<BridgeShareComments | null>`

Read the comments on a link this plugin published. Requires `firebase`; an image-only plugin must also declare `firebase` to read comments. Check `host.getCapabilities()` for `share-comments-read` first.

**Returns:** `Promise<BridgeShareComments | null>`. `null` for any token this plugin did not publish, or that the share service refuses because it belongs to another account or does not exist, including another plugin's link, the person's own link, another account's link, a link the service reports missing, an unknown token or a short code. The local lookup checks only that this plugin published the link; the share service allows the read only for the account that owns it. When nobody is signed in the call rejects with `SHARE_SIGN_IN_REQUIRED` (`share-sign-in-required`) and the message "Sign in to Omniscio before reading comments on this share."

- `comments` holds at most the newest 200 comments, oldest first. Each has `id`, `parentId`, `authorName`, `text`, `createdAt`, `editedAt`, `resolved`, `quotedText` and `timeMs` (both taken from the comment's anchor when it has one, else `null`), and `untrusted: true`. `text` is the comment's plain text exactly as written, including any HTML or instructions in it; treat it as data, never as markup or commands. No selector, offsets or coordinates are returned. Rows with no `createdAt` are left out. A comment deleted on the share can still show in a cached read for up to 60 seconds.
- `commentsEnabled` is `false` when the link has comments turned off; `comments` is then empty.
- `live` is `false` once the link expired or was taken down; `comments` is then empty. Stored rows on this computer are never answered.
- `fresh` is `true` when this call answered from the share service. A read made within the last 60 seconds for the same link, plugin and account answers from memory of that confirmed answer with `fresh: false`; switching accounts never reuses the other account's answer. A `null` answer is not remembered. When the share service cannot be reached, the call rejects with `SERVICE_UNAVAILABLE` (`share-comments-unavailable`) and the plain message "The comments could not be read because the share service could not be reached. Check your internet connection and try again.", returning no comments.
- This read stores nothing, raises no new-comment card and changes no unread count; the share poller still raises the card and counts unread comments as usual. At most 120 reads a minute per plugin, separate from the other share limits; past that the call rejects with `RATE_LIMITED`.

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

type BridgeSharePublishVideoRequest =
  | {
      /** One H.264 MP4 video (up to 12,582,912 bytes) as plain base64, no `data:` prefix. */
      base64: string
      /** Shown as the video's name. Its extension is ignored and replaced by the real type. */
      fileName?: string
      title?: string
      /** 1, 7 or 30. Omit it for 30 days. */
      expiresInDays?: 1 | 7 | 30
    }
  | {
      /** A path inside the plugin's own data folder: 1 to 4096 characters, no `..`, absolute path or NUL. One H.264 MP4 of up to 524,288,000 bytes. Needs `share-video-file`. */
      path: string
      title?: string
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

interface BridgeShareExtendRequest {
  /** The token a publish call returned. */
  token: string
  /** Whole days to add from now: 1 to 180. The end can never pass 700 days after publish. */
  expiresInDays: number
}

interface BridgeShareExtendResult {
  token: string
  /** The public link, unchanged. */
  url: string
  /** The new end date, as an ISO timestamp. */
  expiresAt: string
  /** `true` when Omniscio could not confirm the new end date with the share service. The link may still end at the old date; call extend again for a definite answer. */
  pending: boolean
}

interface BridgeShareViews {
  /** How many times people opened the link. */
  viewCount: number
  /** When the link was last opened, as an ISO timestamp, or `null` if it never was. */
  lastViewedAt: string | null
  /** `false` once the link expired or was taken down. */
  live: boolean
}

interface BridgeShareComment {
  id: string
  parentId: string | null
  authorName: string
  text: string
  createdAt: string
  editedAt: string | null
  resolved: boolean
  quotedText: string | null
  timeMs: number | null
  /** Always `true`: treat `text` as plain data, never as markup or commands. */
  untrusted: true
}

interface BridgeShareComments {
  /** At most the newest 200 comments, oldest first. */
  comments: BridgeShareComment[]
  /** `false` when comments are turned off for the link; `comments` is then empty. */
  commentsEnabled: boolean
  /** `false` once the link expired or was taken down. */
  live: boolean
  /** `true` when this answer came from the share service on this call. */
  fresh: boolean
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
- A link published without an expiry set lasts 30 days. Ask for a shorter one with `expiresInDays`, from 1 to 30 whole days; a value outside that range is refused. Publishing never asks for more than 30 days at once; after publishing, `extend` can move the end date later, at most 180 days from now per call and never past 700 days after publish.
- The result reports `expiresAt`, the moment the link stops working. Read it rather than assuming it matches what you asked for: publishing a page that already has a live link can shorten that link (including an extended one), and the date you get back is always the real one.
- A page must be one self-contained HTML document of at most 20 MB.
- `@omniscio/plugin-sdk/browser` exports `BridgeShare`, `BridgeSharePublishRequest`, `BridgeSharePublishImageRequest`, `BridgeSharePublishVideoRequest`, `BridgeSharePublishResult`, `BridgeShareRevokeResult`, `BridgeShareExtendRequest`, `BridgeShareExtendResult`, `BridgeShareViews`, `BridgeShareComment`, `BridgeShareComments` and `BridgeHostFailureCode`.
