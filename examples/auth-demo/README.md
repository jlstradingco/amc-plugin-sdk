# Auth Demo

Minimal Omniscio plugin demonstrating the **auth** identity API and the **auth.session** scoped-token API.

## Requirements

Requires `@omniscio/plugin-sdk` 3.8.0 or newer.

This example declares `auth.actAsUser` for `getWebAuth()`, a permission first published in the 3.8.0
kit. On an older kit the CLI refuses this manifest with `Manifest validation failed` and
`Invalid enum value … received 'auth.actAsUser'` — for `build`, `validate`, `dev` and `package`
alike. `npm install` here brings 3.8.0 or newer, so a fresh copy runs as documented.

`getWebAuth()` is available only to built-in plugins and to marketplace plugins the marketplace
classifies as first-party, and the host refuses it unless the manifest declares `auth.actAsUser`.

## What It Shows

- `Omniscio.auth.getWebAuth()` — the webview's one auth method: Omniscio's Firebase config plus a
  custom token for the signed-in person, so your page signs in as the same identity Omniscio holds
- Which auth calls are backend-only (`ctx.auth.getUser` / `isAuthenticated` / `requestSignIn` /
  `onAuthStateChange` / `getSession`) and how a webview hands the work to its own backend instead

## Permissions

| Permission | Why |
|---|---|
| `auth` | Read the signed-in identity (name / email) |
| `auth.actAsUser` | Sign a webview into the person's own account through `getWebAuth()` |
| `auth.session` | Request scoped Google / GitHub access tokens |
| `network` | Included so you can call the provider APIs with the returned token |

The backend identity methods (`getUser`, `isAuthenticated`, `requestSignIn`, `onAuthStateChange`) need
only `auth`; `getSession()` additionally needs `auth.session`. The webview's `getWebAuth()` needs
`auth.actAsUser`, because the custom token it mints acts as the signed-in person.

## A Note On Tokens

`getSession()` returns a real OAuth access token. This demo **masks** it before rendering — never
display or log a raw access token in a production plugin. GitHub sessions carry a synthetic 8h TTL;
Google sessions expose the provider's real `expiresAt` (epoch ms).

## Running

```bash
cd examples/auth-demo
npm install
npm run build
npm run dev
```

With a published kit older than 3.8.0 these commands stop at `Manifest validation failed` - 3.8.0 is
the first published kit that carries `auth.actAsUser`.
