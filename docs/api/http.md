# HTTP

Make outbound HTTP requests from your plugin's backend. Follows the standard [Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API) interface.

**Availability:** Backend only (`ctx.http`)
**Required Permission:** `network`

## Methods

### `fetch(url: string, options?: RequestInit): Promise<Response>`

Send an HTTP request and receive a response.

**Parameters:**

| Name | Type | Description |
|---|---|---|
| `url` | `string` | The URL to fetch |
| `options` | `RequestInit` (optional) | Standard Fetch API options (method, headers, body, etc.) |

**Returns:** `Promise<Response>` -- a standard [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response) object.

**Example:**

```typescript
// Simple GET request
const response = await ctx.http.fetch('https://api.example.com/health')
const data = await response.json()
ctx.log.info(`API status: ${data.status}`)

// POST with JSON body
const response = await ctx.http.fetch('https://api.example.com/webhooks', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiToken}`,
  },
  body: JSON.stringify({
    event: 'build.complete',
    project: 'my-app',
  }),
})

if (!response.ok) {
  ctx.log.error(`Webhook failed: ${response.status} ${response.statusText}`)
}

// Download text content
const response = await ctx.http.fetch('https://example.com/data.csv')
const csv = await response.text()
await ctx.fs.writeFile('imports/data.csv', csv)
```

## Notes

- The `options` parameter accepts all standard Fetch API options: `method`, `headers`, `body`, `signal`, etc.
- Responses follow the standard [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response) interface with `.json()`, `.text()`, `.blob()`, `.ok`, `.status`, and other standard properties.
- API keys and secrets should be stored in plugin settings (configured by the user in Omniscio's Settings > Plugins panel) and read via the [Settings](./settings) API. Never hardcode credentials.
- There are no restrictions on which URLs you can fetch, but users see that your plugin has the `network` permission during installation.
- Redirects are followed for you, up to 8. A redirect to a different website (another scheme, host or port) carries only `Accept`, `Accept-Language`, `User-Agent` and `Range`; every other header is dropped, including `Authorization`, `Cookie` and your own secret headers, so never put a secret in `User-Agent`. A `303` on any method except `GET` and `HEAD`, and a `301` or `302` on a `POST`, is followed as a `GET` with no body, whether or not you sent one. Any other redirect that would resend a body there (a `307` or `308`, or a `301` or `302` on a `PUT`, `PATCH` or `DELETE`) fails with an error naming that website; without a body it is followed with the same method. A URL that carries a username or password, as the first URL or as a redirect target, is refused. A redirect within the same website keeps everything.
- HTTPS **page reads** (GET and HEAD requests that send only ordinary page headers (`Accept`, `Accept-Language`, `User-Agent`, `Range`, `If-None-Match`, `If-Modified-Since`, `Cache-Control`), have no user name or password in the web address, and no query name that is a key, token, secret, password, login, user name, code, ticket, one-time code or session id; a name that only contains such a word, like `keyword` or `author`, or `?session=fall`, is fine) are checked against the built-in list of certificate authorities **and** the certificate store of the computer Omniscio runs on, so a page the person's browser opens (a school site whose server leaves out its intermediate certificate, or one behind a certificate the person or their organisation installed) can be read. Any other request, a POST or one that carries a login or key, is checked against the built-in list only. The store is read once, at the first page read: a certificate installed later is trusted from the next start of Omniscio. A site whose certificate neither list trusts still fails.

## Uploading a file the person shared — `Omniscio.http.uploadFile`

**Availability:** Plugin panel only (`window.Omniscio.http.uploadFile`)
**Required Permission:** `network.upload`, plus an `uploadHosts` list in your manifest

Send one file from a folder the person picked for your plugin (with `Omniscio.export.pickFolder`) to a website your manifest lists. Omniscio reads the file and streams it to the site itself, so the bytes never pass through your plugin's code.

```json
{
  "permissions": ["network.upload"],
  "uploadHosts": ["rupload.facebook.com"]
}
```

```typescript
const picked = await window.Omniscio.export.pickFolder({ title: 'Choose your reels folder' })
if (picked.selected) {
  const answer = await window.Omniscio.http.uploadFile({
    url: `https://rupload.facebook.com/video-upload/v21.0/${videoId}`,
    filePath: `${picked.path}/reel.mp4`,
    headers: { Authorization: `OAuth ${pageToken}`, offset: '0' },
    sizeHeader: 'file_size',
  })
  if (!answer.ok) console.warn(`Upload refused by the site: ${answer.status} ${answer.bodyText}`)
}
```

**Request fields:**

| Name | Type | Description |
|---|---|---|
| `url` | `string` | An `https://` address whose site is exactly one of your `uploadHosts`. No port, no username or password. |
| `filePath` | `string` | An absolute path to a regular file inside a folder the person picked for your plugin. |
| `method` | `'POST' \| 'PUT'` (optional) | Defaults to `POST`. |
| `headers` | `Record<string, string>` (optional) | Your own headers. `Host`, `Content-Length`, `Transfer-Encoding` and other connection headers are dropped; Omniscio sets the length. |
| `sizeHeader` | `string` (optional) | A header name Omniscio fills with the file's size in bytes, for sites that need it (`file_size` for Facebook). |

**Returns:** `{ ok, status, statusText, headers, bodyText }` — the site's answer as plain data.

**What Omniscio enforces (your code cannot change any of it):**

- **https only**, and only to a site your manifest lists. Entries are exact names: no wildcards, subdomains, ports or IP addresses, at most 10.
- **The person approves your list once.** The first upload shows a native dialog naming your plugin and every listed site. Nothing is sent before they allow it. A "no" is remembered until the app restarts or your plugin is turned off and on, so asking again in a loop shows nothing.
- **A new site asks again.** If an update adds a site, the next upload asks about the new list. A site you removed is never sent to.
- **Only files from picked folders**, judged after following links, and never a credentials, key or `.env` file even inside one. Files up to 2 GB.
- **Redirects are not followed.** A `3xx` answer comes back to you as is.
- **Turning your plugin off, or uninstalling it, forgets the approval.**
- A refused upload rejects with an error that names the rule, such as `http.uploadFile: only https uploads are allowed`.
