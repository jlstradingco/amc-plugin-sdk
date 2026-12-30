# Changelog

All notable changes to the Omniscio Plugin SDK are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions listed here cover the published packages `@omniscio/plugin-sdk`,
`@omniscio/plugin-cli`, and `@omniscio/plugin-dev-shell` (named `@agent-mc/*` before 3.4.0),
which are released together.

## [Unreleased]

### Added

- **`storage.lastBackupAt()` tells a plugin's backend the time of Omniscio's newest backup of this
  computer.** It answers an ISO time or `null`, rejects when that cannot be told, needs only the `storage`
  permission, and is typed optional, so guard before you call it. Full notes: `docs/api/storage.md`.
- **A plugin is told when the person closes its overlay card.** `overlayCards.pinClosed` arrives when the
  person closes your pinned card and `overlayCards.offerDismissed` (`{ offerId }`) when they pick Not
  now; your own `unpin` and `dismissOffer` send nothing. `overlayCards.pinned()` answers which of your
  cards is pinned now. Full notes: `docs/guide/permissions.md`.
- **Business record types can declare `privateRecords`.** `business.types.<key>.privateRecords` states
  which records of a type are private and who may still read them: `{ flag, readers }` names the
  type's own yes-or-no field and its field listing people, and `follows: { type, field, by }` takes
  the privacy of another record of the same module, named `by` its `number` or its `record` id. It is
  opt-in. A private record is left out of every read for anyone it does not name; an owner of the
  company still sees it, and an owner's assistant sees it only while it names nobody. The SDK
  validator applies the host's checks. Full notes: `docs/guide/manifest.md`.
- **A rail plugin is told which of its chats is open.** `rail.chatSessionId` on the `surfaceTab` command is
  the id of the chat beside your rail, or `null`, so your menu can follow a chat the person opened from
  somewhere else. Omniscio also opens a rail plugin on its own page when it was left there, instead of
  putting a waiting chat over it.
- **A rail chat can wear your plugin's look.** `host.setSurfaceTab` accepts `rail.chatLook`
  (`'light'` or `'dark'`), which draws your open chat as a rounded panel in that look, and the
  `surfaceTab` command carries `rail.chatOpen`. Send it only when `host.getCapabilities()` lists
  `rail-chat-look`; an older Omniscio refuses the call.
- **A board's Done rule.** `boards.getBoard` now returns `done` (`{ columnId, labels, groupId }` or
  `null`), so a plugin can mark an item done with the board's own status value or Done group instead
  of guessing one. A status column the user cannot see is never named.
- **Quick answers from `ai.completeText`.** A new optional `thinking: 'off'` asks for an answer
  without the model's reasoning step, or at its lowest effort where it cannot be switched off.
- **`share.extend` renews the end date of a link your plugin published.** Call
  `Omniscio.share.extend({ token, expiresInDays })` to move a live link's end date later, keeping
  the same address, password and audience. `expiresInDays` is 1 to 180 whole days from now, and a
  link's end can never pass 700 days after it was published. Requires the `firebase` permission (a
  page-, picture- or video-only plugin must also declare it). Check for the `share-extend` host
  capability token first. The call resolves `{ token, url, expiresAt, pending }`; refusals carry
  `err.code` and a finer `err.reason`. Full notes: `docs/api/share.md`.
- **`share.publishVideo` accepts a file path, not only base64.** Pass `{ path, title?, expiresInDays? }` with a path relative to the plugin's own data folder (1 to 4096 characters, no `..`, no absolute path, no NUL) to publish one H.264 MP4 of up to 524,288,000 bytes (500 MiB). The host copies the regular file into a private staging folder, blanks source metadata in place, publishes the copy and removes it when the publish call settles. The base64 shape stays at 12,582,912 bytes and takes the same check-and-blank path. One publish gets 15 minutes; when the 15 minutes are up, copying, blanking and uploading stop and the call fails. Check for the new `share-video-file` host capability token first. Path refusals carry `err.code` and a finer `err.reason` (`share-video-path-forbidden`, `share-video-not-found`, `share-video-busy`, `share-video-disk-full`). Full notes: `docs/api/share.md`.
- **`share.getComments` reads comments on a link your plugin published.** Call `Omniscio.share.getComments({ token })` to read up to the newest 200 comments, oldest first, with `id`, `parentId`, `authorName`, `text`, `createdAt`, `editedAt`, `resolved`, `quotedText`, `timeMs` and `untrusted: true`. `text` comes back unchanged as plain text, including any HTML or instructions in it. Requires the `firebase` permission (a page-, picture- or video-only plugin must also declare it); the `firebase` description now names reading comments on the Shares links it published. Check for the new `share-comments-read` host capability token first. The call answers `null` for a token this plugin did not publish; the local lookup checks only that this plugin published the link, and the share service allows the read only for the account that owns it, so another account's link or a link that does not exist also answers `null`. It leaves out rows with no `createdAt`, stores nothing and changes no unread count. A comment deleted on the share can still show in a cached read for up to 60 seconds. It answers `{ comments, commentsEnabled, live, fresh }`; `fresh` is `true` only when the share service answered on this call, a read within 60 seconds for the same link, plugin and account answers from memory with `fresh: false`, an ended link answers an empty list with `live: false`, and an unreachable share service rejects with `SERVICE_UNAVAILABLE` (`share-comments-unavailable`) in plain words without stored comments. At most 120 reads a minute per plugin. Full notes: `docs/api/share.md`.
- **`film.start({ shareMaxBytes })`** now accepts 1,000,000 to 524,288,000 bytes (previously at most 12 MB).
- **`BridgeSharePublishVideoRequest` is a union**: the base64 shape, or the new `path` shape.
- **More pictures per plugin AI message and session.** `sessions.sendMessage` with `images` now takes 1 to 12 pictures per message (was 4), up to 12 MB encoded per message (was 6 MB), and up to 60 pictures or 18 MB encoded per session (was 20 pictures or 16 MB). Each picture stays at most 2 MB encoded and 2000 px on each side. The session total counts every picture the session already holds, from any message, including after an app restart and after the session moves to another computer; a refused message adds nothing. Check for the new `session-pictures-v2` host capability token before sending more than an older host accepts. Full notes: `docs/guide/permissions.md`.
- **`BridgeShareComment` and `BridgeShareComments`** are the result types of `share.getComments`.

## [4.0.0] - 2026-12-22

This is the next release after 3.5.0 on npm. Versions 3.6.0, 3.7.0, 3.7.1, 3.8.0 (prepared
2026-12-17) and 3.8.1 were never published to npm, so 4.0.0 is the first published artifact carrying
every change recorded under them as well as the breaking changes listed here. Read those sections
too when upgrading from 3.5.0. The items listed under "Deferred to 4.0.0" in the 3.8.0 section
remain deferred and are not removed in this release.

### Added

- **Event channel constants and payload types are exported.** `@omniscio/plugin-sdk` now exports
  `PHONE_UPLOAD_CHANNEL` (`'phone-upload'`), `PHONE_UPLOAD_MEDIA_TYPES` (`'image/png'`,
  `'image/jpeg'`, `'image/webp'`, `'image/heic'`), `PRESENCE_EVENT_CHANNELS` (`presence:locked`,
  `presence:unlocked`, `presence:suspended`, `presence:resumed`, `presence:idle`), `QUICK_CLIP_EVENT`
  (`'quickClip.clip'`), and the types `PhoneUploadMediaType`, `PhoneUploadPayload`, `PresenceSignal`,
  `PresenceSignalPayload` and `QuickClipPayload`. `PresenceSignalPayload<S>` is `{ at: number }` for
  every signal and `{ at: number; idleSeconds: number }` when `S` is `'idle'`; `QuickClipPayload` is
  a discriminated union on `tooLarge` (`{ text, imageDataUrl, tooLarge: false }`,
  `{ text, imageDataUrl: null, tooLarge: true }` or `{ text, imageDataUrl: null, tooLarge: false }`).
  Full notes: `docs/api/events.md`.
- **Business record types can declare `completeReads`.** `business.types.<key>.completeReads` states
  `{ command, types }`: the command that produces a derived record and the 1 to 64 record types it
  is derived from. It is opt-in, and the derived records are hidden from readers who cannot see all
  their contributing rows (narrowed grants, filters, masks, limits or uncleared tags touching those
  types or the producing command). The SDK validator now applies the host's checks: `command` must
  be a command the manifest declares in `business.commands`, and each `types` entry is accepted
  when it is a declared type of the manifest (a key or a stated `id`), a reference requested in
  `business.requests`, or a reference whose first segment matches the module's own namespace or a
  required or optional contract root (including a bare root). Prefer fully qualified type ids such
  as `retail.invoice_line`; single-segment entries are accepted too, and references under reserved
  prefixes remain accepted through `requests` and three-segment command names remain accepted.
  `PluginBusinessType`, `PluginBusinessCompleteReads` and the other business manifest types stay
  internal — type your manifest with `PluginManifest` or the manifest shape instead of importing
  them from the package root. The host's module loader validates `completeReads` with the same
  strict shape. Full notes: `docs/guide/manifest.md`.
- **Permission docs match full-power behaviour.** The events, permissions and README docs no longer
  claim `quickClip`, `phoneUpload` or `presence` permissions are required. These calls are not
  refused for a missing declared permission: event subscriptions, `ctx.presence` and
  `ctx.quickClip` need none, and `Omniscio.phoneUpload.send` is gated by the plugin being served on
  a phone, the photo's size and picture-signature checks, and a running backend subscribed to it.
- **The `musicFolder` namespace is documented.** The backend-only `ctx.musicFolder` namespace is
  reserved to the bundled Media plugin: its gate declares the `musicFolders` permission for the
  install consent card, the host enforces the `media` owner and refuses every other plugin, and
  granted permissions do not open it. Its eight worker methods (`enrollStandard`, `pick`, `list`,
  `remove`, `scan`, `watch`, `unwatch`, `mediaUrl`) enroll the computer's standard Music folder or a
  folder the person picks, page through audio files with `cursor`/`done`/`skipped`, watch for
  `musicFolder.changed` events, and mint playback URLs for scanned files. `PluginMusicFolder`,
  `PluginMusicFolderSummary`, `PluginMusicFileRow`, `PluginMusicScanSkipped`,
  `PluginMusicFolderError` and `PluginMusicFolderEnrollState` are exported from
  `@omniscio/plugin-sdk`. `createTestContext()` has no `musicFolder` option, so `ctx.musicFolder` is
  absent in tests unless you supply your own double. Full notes: `docs/api/music-folder.md`.
- **The `adsLedger` namespace is documented.** The backend-only `ctx.adsLedger.call(callName, data)`
  bridge is reserved to the bundled, first-party Search Ads plugin: it requires no permission,
  refuses every other caller, and sends one of twelve fixed shared-spend-ledger callables
  (`adsLedgerReserve`, `adsLedgerRelease`, `adsLedgerSettle`, `adsLedgerCreateBrand`,
  `adsLedgerSetLimits`, `adsLedgerSetStop`, `adsLedgerClearStop`, `adsLedgerRecordSpend`,
  `adsLedgerReadLimits`, `adsLedgerCheckCeiling`, `adsLedgerClearHolds`,
  `adsLedgerSetChannelDisconnected`) to the Omniscio-owned functions host with the person's Firebase
  ID token added in main; it never hands the plugin a bearer token or an arbitrary URL.
  `PluginAdsLedger` is exported from `@omniscio/plugin-sdk`, and `createTestContext({ adsLedger })`
  answers `ctx.adsLedger.call` in tests; without it `ctx.adsLedger` is absent. Full notes:
  `docs/api/ads-ledger.md`.
- **Business commands can state `summary` and `params`.** The manifest validator and
  `PluginBusinessCommand` type now accept the host's optional `business.commands.*.summary` and
  `params` fields.

### Breaking changes

- **`getGoogleIdToken` is first-party only.** `ctx.auth.getGoogleIdToken()` now carries the
  `firstParty` gate. A third-party call is rejected with an error rather than returning a token;
  use `ctx.auth.getUser()` for identity and `ctx.auth.getSession('google', scopes)` (with the
  `auth.session` permission) when you need a Google OAuth access token.
- **`getCost` can return no dollar amount.** `BridgeSession.getCost()` now returns
  `{ costUsd: number | null }`; `costUsd` is `null` when the engine reports no dollar cost. Handle
  `null` before displaying or computing with it.
- **Licenses are `free` only.** `PluginLicenseType` is now `'free'` (previously
  `'free' | 'paid' | 'trial'`), and the manifest validator accepts only `license: { type: 'free' }`.
  Update manifests that declared `paid` or `trial`.
- **The `manifestSchema` declaration and manifest validator rules changed.** The published
  TypeScript declaration of `manifestSchema` changed alongside the new manifest fields (for example
  the `netlify` permission and optional business-event `detail`), so code typed against the 3.5.0
  declaration should be re-typechecked against 4.0.0. The validator rule set also changed: it now
  rejects manifests declaring `paid` or `trial` (see Licenses above). 3.5.0-era free-licence
  manifests still validate (`bare-floor-manifest` and `marketplace-caret-validate`), and the
  marketplace consumer typecheck passes against the packed 4.0.0 SDK
  (`marketplace-caret-typecheck`).
- **`Omniscio.sessionHistory.getMessages` takes a positional `sessionId`.** The webview bridge
  method `PluginSessionHistory.getMessages` is now `getMessages(sessionId: string)` instead of
  `getMessages(options: { sessionId: string })`. Change
  `Omniscio.sessionHistory.getMessages({ sessionId })` to
  `Omniscio.sessionHistory.getMessages(sessionId)`. This API exists on the webview bridge only
  (`ctx.sessionHistory` is not part of the backend context). The host already read the first
  argument as a string, so runtime behaviour is unchanged.
- **54 host bridge methods were removed.** The entire `bridge.writer.*` namespace (51 methods,
  `Omniscio.writer.*`) and the three NightyTidy cloud spend methods
  (`bridge.nightytidy2.confirmCloudSpend`, `bridge.nightytidy2.getCloudSessionsAvailable`,
  `bridge.nightytidy2.getCloudSpendConfirmed`) were present in the 3.5.0 host gate table and are
  removed in 4.0.0. Remove calls to them; the writer bridge had no remaining plugin caller and the
  NightyTidy cloud bridge was retired, and neither has a plugin-bridge replacement.
- **The decks AI methods are decks-only.** `bridge.decks.assembleFile` and
  `bridge.decks.researchTopic` now require the `ai` permission and are reserved to the `decks`
  owner plugin. Third-party plugins must stop calling `Omniscio.decks.assembleFile()` and
  `Omniscio.decks.researchTopic()`; there is no public plugin-bridge replacement.

### Migration notes

- **Marketplace messages over 300 characters are shortened.** Automation rejection messages and
  server validation errors keep a short server message verbatim; a message longer than 300
  characters is replaced by a fixed fallback that names the HTTP status or says the validation
  error is too long to show.
- **`omniscio-plugin status` no longer starts a login.** Run `omniscio-plugin login` first; when
  signed out with no stored token, `status` prints an error naming `omniscio-plugin login` and
  exits 1, so it is safe in CI.
- **The testing RPC double records call origin.** `createRpcDouble()` now carries
  `ctx.rpc.callOrigin()` and `invokeFrom(origin, method, ...args)`. `backend.invoke` keeps the
  desktop origin, so 3.5.0-style tests behave as before.
- **`Omniscio.ai.completeText(request)` is new on the webview bridge.** It takes a
  `BridgeTextCompletionRequest` and resolves a `BridgeTextCompletionResult`. Hand-written
  `BridgeAi` fakes must add `completeText`; 3.5.0 callers have no need to call it.

### Flagged but compatible

- **Shipped runtime files changed in the CLI and SDK; no plugin or script change is required.**
  - `plugin-cli` `dist/commands/logout.js` now uses the shared `signOutStoredSession` helper. If
    the stored token file is unreadable, it is now deleted and logout prints `Signed out`; 3.5.0
    printed `Not signed in` and left the file. Expired tokens were already removed in 3.5.0.
    Evidence: `cli-secrets-signout.test.ts`.
  - `plugin-sdk` `dist/commands/client.js` now also reads the structured reason a newer host
    attaches (`host-busy`, `worker-not-ready`) and reports `refused` or `worker-not-ready`. 3.5.0
    had both codes but answered `outcome-unknown` when it did not recognise the host's wording.
    Evidence: `commands-client.test.ts`.
  - `plugin-cli` `dist/automation/lib/version-planning.js` now uses the shared `compareVersions`
    helper. For the X.Y.Z versions the marketplace accepts, the planned version is unchanged.
    Evidence: `version-planning.test.ts`.
  - `plugin-cli` `dist/automation/checks/secrets.js` adds an OpenAI project-key pattern and
    refines secret-assignment detection; `dist/automation/lib/envelope.js` adds `requiresApps`
    and `summary` to the shareable automation envelope fields. A project that ships a real secret
    may now be flagged where 3.5.0 missed it; shared envelopes may carry the two optional fields.
    Evidence: `preflight-banned-scan.test.ts` and the CLI automation tests.
  - `plugin-cli` `dist/commands/build.js`, `dist/commands/dev.js`, `dist/commands/info.js`,
    `dist/lib/package-selection.js` and `dist/lib/page-scripts.js` now share the guarded manifest
    loader (malformed `manifest.json` is a clean refusal), refuse unsafe manifest paths before
    building or installing, check zip uncompressed sizes, and report unreadable page and script
    files by name. Existing builds, installs and valid plugins keep working; a `package.json`
    build script that calls `omniscio-plugin build` itself is warned about instead of re-run.
    Evidence: `cli-manifest-guard.test.ts`, `build-link-safety.test.ts`,
    `page-scripts.test.ts`, `archive-size.test.ts`.
  - `plugin-cli` `dist/commands/create.js` validates `--sdk-version` as one version with at most
    one operator and reads categories from the SDK catalog; see Fixed below.
  - `plugin-sdk` `dist/testing/forged-rows.js` (`checkForgedRowsAreInert`) now also observes
    status values from declared tables, runs scheduled jobs before forging, passes the manifest
    into the test context, and names the trigger round when a forged row causes an effect.
    Evidence: `testing-forged-rows.test.ts`, `testing-harness.test.ts`.
  - `plugin-sdk` `dist/validators/command-tables.js` changed only in a source comment; no
    validation rule changed. `dist/types/manifest.d.ts` gains optional `alwaysOnTop` on
    `PluginManifest.ui.windows` entries, optional `ui.trayPopup`, and the optional business
    `scheduledReactions` list (`PluginBusinessScheduledReaction`: `key`, `command`,
    `intervalMinutes`). All additions are optional, so 3.5.0-era manifests and typed declarations
    still validate and compile. The manifest validator (`dist/validators/manifest.js`) accepts up
    to 10 scheduled reactions per module and rejects duplicate keys, a command the module does not
    declare, and a command whose risk is `protected`; 3.5.0-era manifests without
    `scheduledReactions` validate unchanged. Evidence: `bare-floor-manifest` and
    `marketplace-caret-validate`.
  - `plugin-cli` `dist/lib/compile.js`, `dist/lib/build-freshness.js`, `dist/commands/publish.js`,
    `dist/automation/commands/publish.js`, `dist/automation/checks/portability.js`,
    `dist/automation/checks/steps.js`, `dist/automation/lib/findings.js` and the new
    `dist/automation/lib/step-kinds.js` sharpen existing behaviour without changing the CLI
    contract: backend entry points and CommonJS UI scripts are bundled (and emitted page
    stylesheets linked into the HTML), packaging refuses a stale build (tsconfig, lockfiles and
    `node_modules` now count as inputs) or output with no matching source, publish warns instead
    of reporting a clean scan when the security-scan result is absent, version-conflict hints key
    on the server's `CONFLICT` code, shared automation recipes refuse unknown non-portable step
    kinds, approval and escalation steps must carry `approvalGate.message`, a `promptFile` counts
    as a prompt, and formatting treats a step name as already named only when quoted. Existing
    plugins, recipes and command output keep working; a few invalid recipes now report a clearer
    error. Evidence: the CLI build, compile, publish and automation test suites
    (`build-backend.test.ts`, `build-dist-cleanup.test.ts`, `build-freshness.test.ts`,
    `compile.test.ts`, `publish-security-report.test.ts`, `check-portability.test.ts`,
    `check-steps.test.ts`, `command-publish.test.ts`, `findings.test.ts`).

### Fixed

- `omniscio-plugin create --sdk-version` now accepts only one full version with at most one operator
  (`4.0.0`, `^4.0.0`, `>=4.0.0`), the forms Omniscio reads. Ranges such as `>=4.0.0 <5.0.0` were
  accepted and then only partly honoured.
- `omniscio-plugin create` now stops when Ctrl+C is pressed at the category, tags or icon question,
  instead of building the project anyway.

## [3.8.1] - 2026-12-21

This is the next release after 3.5.0 on npm. Version 3.8.0 was prepared on 2026-12-17 but never
published to npm; 3.8.1 was prepared with every change recorded under 3.8.0 below as well as the
fixes listed here, and was not published to npm either (see 4.0.0 above).

### Fixed

- **The root package entry re-exports the Netlify types.** `PluginNetlify`, `PluginNetlifyStatus`
  and `PluginNetlifyHandoverResult` are now exported from `@omniscio/plugin-sdk` alongside the other
  context types.
- **The published SDK surface includes the `netlify` permission.** The CLI contract fixture now
  matches the full permission set and stamps version 3.8.1.
- **The CLI secret-file list accepts any filename.** `DEV_SHELL_SECRET_FILES` is typed as
  `readonly string[]`, fixing the CLI typecheck failure in the sign-out test.
- **Business event declarations accept an optional `detail` key list.** The SDK types and manifest
  validator now mirror the host's event detail field.

## [3.8.0] - 2026-12-17

This is the next release after 3.5.0 on npm; 3.8.0 is prepared and not yet published to npm.
Versions 3.6.0, 3.7.0 and 3.7.1 were stamped in this changelog but never published to npm; every
entry recorded under them, and every change finished for this release, is first published in
4.0.0. Everything below is new to a plugin author upgrading from 3.5.0.

### Compatibility with 3.5.0

3.8.0 was prepared on top of the stamped 3.6.0 and 3.7.x line and was never published on npm. It
is not compatible with npm 3.5.0 (the breaking changes relative to 3.5.0 are listed in the
[4.0.0] section above), and it was not a compatible minor over the stamped 3.6.0/3.7.x line either:
relative to that line it restored parts of the 3.5.0 public surface (listed below), while moving the
SDK's public zod range back from 4 to 3, restoring the 3.5.0 `postAlert` return shape for the 3.5.0
option shape, and restoring command failure code `'failed'` with additive `causeCode`.

- **`WidgetSpec` is an interface again.** The 3.5.0 compact `WidgetSpec` interface is back, and
  `BridgeWidget.set` has a matching overload for it. Rich specs and widget selectors stay available
  through `CompactWidgetSpec`, `RichWidgetSpec`, `AnyWidgetSpec` and the second `set` overload.
  `BridgeWidget.action` stays available.
- **`ctx.inbox.postAlert` keeps `Promise<void>` for the 3.5.0 option shape.** The new options
  `openPlugin`, `ownerNeedsToSee` and `hub` remain on that shape. Pass `acknowledge: true` to type
  the result as `PluginAlertAck` (`{ stored: true, created }` or `{ stored: false, reason }`); a
  newer host already resolves that object at runtime and a 3.5.0-style caller ignores it. The test
  harness resolves `undefined` for the old shape and returns the acknowledgement only when
  `acknowledge: true` is passed.
- **Command failures reject with code `'failed'` again.** `settledResult` always throws a
  `CommandError` whose `code` is `'failed'`, as in 3.5.0. A backend that failed with a more
  specific `CommandError` code now exposes it as the additive `causeCode` property on the thrown
  error. The wire `StatusReply` keeps its additive `code` field for existing 3.7.x peers.
- **`launchWithDraft` accepts `autoSend?: boolean` again, deprecated and ignored.** The field stays
  in the type so 3.5.0 code compiles; the 3.5.0-era host schema already stripped the field and left
  the draft unsent, and Omniscio never sends automatically. The session always opens with the draft
  left in the composer for the person to send.
- **`REQUIRED_PERMISSION_PARTNERS` is exported again as inert data.** `@omniscio/plugin-sdk/validators`
  exports the exact 3.5.0 readonly tuple under the same name and type, marked deprecated for
  compatibility. It is data only: no permission-pairing validation or enforcement exists anywhere,
  and it does not affect consent.
- **Zod 3 public types.** The SDK depends on `zod` `^3.23.0` again, so a 3.5.0 consumer's Zod 3
  `z.infer` and `z.ZodEffects` use of `manifestSchema` compiles without upgrading Zod. The manifest
  schema returned to Zod 3 types but is not fully additive over 3.5.0: `license.type` accepts only
  `'free'` in 4.0.0, so a 3.5.0 manifest declaring `paid` or `trial` is rejected. A 3.5.0 manifest
  with `license.type: 'free'` still parses.
- **The test harness matches 3.5.0 defaults.** `ctx.inbox.postAlert` resolves `undefined` for the
  old option shape; the new options remain additive.

### Deferred to 4.0.0

These changes stay out of 3.8.0 and wait for the next major release:

- **Removing `autoSend` from `launchWithDraft`'s TypeScript type.** The field is deprecated and
  ignored in 3.8.0; removing it from the type is deferred to 4.0.0.
- **Removing the legacy compact `WidgetSpec` interface and its `BridgeWidget.set` overload.** Both
  stay in 3.8.0 so 3.5.0 code compiles.
- **Removing the `Promise<void>` `postAlert` overload.** It stays in 3.8.0; a future major can make
  the acknowledgement the only return shape.
- **Zod 4.** The SDK range stays `^3.23.0`; moving to Zod 4 is deferred to 4.0.0.
- **Dropping Electron 39 support from the dev shell.** The dev-shell manifest accepts
  `^39.0.0 || ^44.9.1`; narrowing it is deferred to 4.0.0.

`REQUIRED_PERMISSION_PARTNERS` is restored only as the deprecated inert data export described
under Compatibility; its old partner-pairing validation and enforcement stay retired and are never
reinstated.

### Releasing 3.8.0

- **The mirror sync is live; automatic release preparation is off.** The existing mirror sync
  copies the committed `plugin-sdk/` folder to its public read-only repository,
  `github.com/jlstradingco/amc-plugin-sdk`, with the generated reference and verified host
  evidence. The automatic compatible release preparation (`releasePrep`) ships OFF and nothing
  auto-releases today.
- **Only a fresh first-attempt push run on `master` can publish or establish a failure.** Manual
  rehearsals (`workflow_dispatch`) are read-only dry runs with no publish path and no authority to
  establish a failure; reruns have neither.
- **A verified published STABLE host is required first.** A stable SDK needs a verified published
  STABLE Omniscio host carrying SDK >= the target; experimental hosts never qualify. The newest
  qualifying stable host is picked by semver, each evidence file is validated, and the check fails
  closed on conflicting provenance, rollback or no valid qualifying host; invalid files are
  isolated and reported.
- **Bounded confirmed-failure recovery.** A retry happens only after a confirmed failed
  first-attempt push publish at the recorded commit (exact SHA, `run_attempt` 1, `verify` job
  succeeded and `publish` job failed). If the tip moved, the current tip must also return a
  complete empty run list (all pages read, no matching run). Candidate, decision, evidence, host
  and baseline are revalidated, the three-attempt cap and dedupe still apply, and everything else
  holds with a named reason.
- **Compatible changes and 4.0.0.** 3.8.0 was not a compatible minor over the stamped 3.6.0/3.7.x
  line: it moved the public zod range back to 3, restored the 3.5.0 `postAlert` return shape for
  the 3.5.0 option shape, and restored command failure code `'failed'` with additive `causeCode`.
  The narrowing of `license.type` to `'free'` came after the 3.8.0 stamp and is a breaking change
  of 4.0.0. Additions, widened parameters, host-provided members,
  fixes and unenforced partner data are compatible; incompatible additions and the deferred
  removals wait for 4.0.0. It was never published on npm; against npm 3.5.0 the first artifact to publish
  is 4.0.0, a major release with the breaking changes listed in the [4.0.0] section. A
  removed public export is always `major` and is never lowerable by evidence.
- **Consumer evidence has limits.** Executed rehearsal evidence binds candidate integrity, finding
  id and `evidenceDigest`; it proves only executed passing cases, lowers only a `major` behavioural
  finding that a passing case names, and never lowers a `hold` or a removed export. It cannot
  prove untested behaviour and never whitelists a break; missing, forged, stale or wrong-id
  records lower nothing.
- **Nothing auto-releases today.** Release preparation is off; a verified published stable host
  must be published first; landing and the dependency approval are still pending; and there is no
  `plugin-sdk/release-decisions/3.8.0.json` decision record and no override.

### Added - compare-and-set on plugin storage

Every `storage` key now carries a version that each write bumps. `storage.getVersioned(key)` answers
`{ value, version }` (a never-written key is version `0`), and `storage.set(key, value, { ifVersion })`
writes only when the stored version still matches, in one atomic step. A conflict writes nothing and
answers `{ ok: false, conflict: true, version, value }` with the current figures; a success answers
`{ ok: true, version }`. `set(key, value)` without options works exactly as before. Same `storage`
permission, same own-plugin scope.

### Added - a first-party backend can read and revoke agent access

`ctx.host.listAgentAccess()` and `ctx.host.revokeSession(sessionId)` now answer from a plugin
backend as well as from its screen, with the same arguments and the same answers. They cover only
the calling plugin's own product and only a first-party plugin; any other plugin is refused.
Allowing a session stays a click on the plugin screen: `allowSession` is not on the backend. Both
are optional on `PluginHost`, so read them as `ctx.host?.listAgentAccess?.()` on an older host.

### Added - `ai.completeText` can pin a model

`ai.completeText` takes an optional `model`, with `expectSeat` and `costLabel`. A pinned request runs
only on the person's own Anthropic API key, for a model the host lists; anything else answers
`model-unavailable` before anything is spent. `ai.availability({ model })` answers the seat
(`seatId`, price and policy). A manifest may list up to 16 `aiCostLabels` for `costLabel`. New
failure kinds: `model-unavailable`, `seat-changed`, `label-not-allowed`. Without `model` nothing
changes.

### Fixed — manifest validation, SDK types and release readiness follow the host

- **Full-power manifest validation.** `omniscio-plugin validate` now accepts every known permission
  on its own and in any combination, matching the host: `workspace.write`/`workspace.exec` without
  `workspace.read`, `people.read` without `members.read`, `teamChat.write` without `teamChat.read`,
  `boards.link` without `boards.read`, `chrome.widget` without `chrome`, `email.fromName` without
  `email.send`, and `network.upload` without an `uploadHosts` list are no longer rejected. The
  permission mirror now tracks the host's 106 permissions, including `auth.accountAddon`.
- **Business field `max_items`.** `business.types.<key>.fields.<field>.rules.max_items` is now
  validated and typed; the SDK entry-path rule matches the host copy after its relay annotation is stripped.
- **New bridge surface.** The webview types now declare `ai.rankRowsByMeaning`, `host.intakeLink`
  and `ocr.languages`, and backend handoff methods are compared from the generic `PluginHandoff`
  type instead of being reported as drift.
- **CLI resolves only the plugin's own packages.** `omniscio-plugin test` and the TypeScript
  compiler lookup walk the plugin's `node_modules` and its ancestors, ignoring an external
  `NODE_PATH`; a stray global `vitest` or `typescript` can no longer be picked up instead of the
  plugin's own install.
- **Read-only release readiness.** The mirror gains a `release-readiness.yml` workflow that runs on
  package, generated-file, script and build-config changes (not docs-only edits), packs and checks
  all three packages with `contents: read` only, compares shipped file contents against npm at the
  same version without any publish authority, and reports `RELEASE NEEDED` in the Actions summary
  when a version is missing or its content changed (including generated-only changes). Failures in
  the registry lookup or tarball fetch fail the job instead of reporting no release needed.

### Fixed — `create --icon` accepts every icon path `package` ships

`omniscio-plugin create` still refused an icon path outside a hardcoded per-template list of
folders, even though `package` ships every top-level folder the manifest names — the icon's
included. An author following the kit was told `images/logo.svg` would not ship when it did.
`create` and `validate` now share that one rule: any plain relative path inside the plugin is
accepted, and only a path that escapes the plugin is refused.

### Fixed — `preflight` and `publish` refuse a package the marketplace would refuse

The size check compared the zipped download with a 25 MB figure the marketplace never applied, so a
package that zips small passed preflight and was then refused on upload. The marketplace measures what
a package unpacks to: 20 MB in total, 5 MB for any one file and 10,000 entries. `preflight`, and so
`publish`, now read the sizes the archive declares and fail when any of the three is exceeded, naming
the largest files. `package` warns the same way and still writes the archive. An archive the CLI
cannot read fails the check instead of passing it, and the warning band below the limit is gone.
`MARKETPLACE_LIMITS.maxPackageBytes` is now 20 MiB (it was 25) and `maxPackageEntries` is new.

### Fixed — the banned-import scan reads a minified backend

The scan expected `require(` or a space after `from`, so a minified backend (`Ye("child_process")`,
`import{spawn}from"node:child_process"`) passed it. It now matches the minified form of every banned
module. A call whose only argument is a banned module's name, such as `x.startsWith("electron")`, is
flagged too.

## [3.7.1] - 2026-12-12

3.7.1 was stamped in this changelog but never reached npm; its entries are first published in 4.0.0.
Read the 3.7.0 section below, and the 3.6.0 one after it, as well: everything in them is new to you.

### Added — a business type may state the `id` other manifests reference

The host has always let `business.types.<key>` state an optional `id`, the name another manifest uses
to reference that type; without one it defaults to `<namespace>.<key>`. The SDK did not declare it, so
`omniscio-plugin validate` refused a manifest that stated one and TypeScript authors had no type for
it. The field is now validated with the host's own rules (lowercase dotted segments, at most 64
characters) and kept in the validated manifest. The `custom.`, `biz.` and `fin.` prefixes remain
reserved by the host.

## [3.7.0] - 2026-12-11

3.7.0 was stamped in this changelog but never reached npm; its entries are first published in 4.0.0.
Read the 3.6.0 section below as well: everything in it is new to you.

### Fixed — a TypeScript plugin ships every folder its manifest names, `ui/` included

`omniscio-plugin package` now includes every top-level folder your manifest's entry points name, in a
TypeScript project too. Before, a TypeScript plugin shipped only `dist/` (plus `assets/`), so a plugin
whose `ui.entryPoint` lived in `ui/` was packed without that folder and could not start once installed.
Entry points are found wherever the manifest declares them, a widget's page included.

The same command now refuses a package that would be missing a declared entry point. It names the entry
point it cannot find and says to create it, or to run `omniscio-plugin build` first, instead of writing
a plugin that installs and then cannot run. `omniscio-plugin validate` warns that an entry point is not
built yet and keeps checking, rather than refusing a plugin whose `dist/` has not been produced. The
banned-import scan now covers every shipped folder, not just `dist/`, and `.js.map` files no longer ship
in the package.

### Added - `errorCount` on the `surfaceTab` push

The `surfaceTab` command now carries `errorCount`, the number of your plugin's chats that need a fix: a
whole number, 0 or more. It is part of `sessionsCount` and never part of `needsYouCount`, so a plugin can
draw the same red, amber and green numbers as Omniscio's own Sessions tab, and an errored chat no longer
reads as running. It is 0 while Focus Mode hides session badges. `sessionsCount` and `needsYouCount` are
unchanged. An Omniscio older than this release leaves the key out, so read a missing `errorCount` as 0.

### Changed - session.launchWithDraft ignores autoSend

- The host has not honoured `autoSend` since F003: the arg schema accepts only
  `{ projectId, draftText }`, and the session opens with the draft left in the composer for the
  person to send. A plugin that still passes the flag is simply given a draft; nothing is sent on
  its behalf. In 3.8.0 the TypeScript type declares `autoSend?: boolean` again as deprecated and
  ignored, so 3.5.0 code compiles; removing the field from the type is deferred to 4.0.0.

### Added — `ctx.sessions.sendMessage` takes `clientRequestId`

- The backend `PluginSessions.sendMessage` gains an optional fourth `clientRequestId` (1 to 128 characters). A send that repeats it within 10 minutes returns the first delivery instead of injecting the operator message a second time, matching the panel surface. The key is positional, so pass `undefined` for `options` when you only need it.
- The host already accepted the key positionally but the SDK could not express it, and the worker argument check refused a fourth argument outright. Omitting it keeps the older in-flight-only behaviour. Older Omniscio builds ignore a fourth argument.

### Added — `backend.activation` lets a worker start on its first call

- A manifest may declare `backend.activation: "on-demand"`. The host then forks no worker at boot, starts
  the plugin's backend on the first call it receives through every door, and lets it rest again after a long
  idle period unless the worker holds a duty (a cron, an event or channel subscription, a tray entry, a
  sidebar or inbox item, a spawned process, a session, a recording, a board or a watch). Omitted, or
  `"boot"`, keeps the previous behaviour: one worker at startup.
- The first call after a cold start waits for the worker to be ready and is answered normally; nothing a
  person is waiting on is dropped. Hosts before this release ignore the key and keep the worker at boot,
  so a plugin needs no SDK-version check to stay correct.

### Added — `stt.transcribe` takes a `prompt` and a `model`

- `stt.transcribe(audio, { prompt, model })`. `prompt` is up to 400 characters of context, such as the
  scene and the last lines said, and is refused past that rather than cut; only Groq uses it, and other
  speech services ignore it. `model` picks the speech model: with Groq, `whisper-large-v3-turbo` (the
  default) or `whisper-large-v3`. A model the user's speech service does not offer is refused with
  `VALIDATION_FAILED`, and each model counts against the daily voice cap at its own price.
- Hosts before this release ignore `prompt` and `model`: the call succeeds with the default model and no
  prompt. A plugin that needs `whisper-large-v3` must check the SDK version; there is no runtime probe.

### Added — `ctx.youtube`, one-tap YouTube key setup

- A worker plugin with the new `youtubeKeySetup` permission can call `ctx.youtube.startKeySetup()`,
  poll `ctx.youtube.keySetupStatus()` and stop with `ctx.youtube.cancelKeySetup()`. The host opens a
  sealed Google window; the person signs in, and the host makes or reuses a project, turns on the
  YouTube Data API v3 and makes a key restricted to it. A finished status carries the key once.
- The host-union mirror carries `youtubeKeySetup`, and the test harness fakes `ctx.youtube`
  (`youtubeKeySetup` statuses in, `youtubeKeySetupStarts` and `youtubeKeySetupCancels` out).

### Added — `ctx.ai.usage`

- `ctx.ai.usage()` (backend) and `Omniscio.ai.usage()` (panel) answer your plugin's own AI use for the
  local calendar month: `{ month, requests, inputTokens, outputTokens, costUsd, billedTo, monthlyCapUsd }`.
  It needs only the `ai` permission and takes no argument, so a plugin reads only its own use. Tokens and
  dollars are exact for calls billed to an API key; a call billed to the person's Claude plan counts as a
  request (even one that cost nothing) and an estimated dollar figure, never as tokens.
### Added — `ctx.fs.zipCreate`, `ctx.fs.zipList`, `ctx.fs.zipReadEntry`, `ctx.fs.zipReadEntries`

- A plugin can build a zip from files in its data folder (`zipCreate`, at most 5,000 files and 256 MiB per call), list what is inside a zip of any size
  (`zipList`) and read one entry of it (`zipReadEntry`, up to 64 MiB uncompressed). All three are optional on `ctx.fs`, so feature-detect them; refusals carry a
  plain `reason` such as `zip-too-large` or `zip-no-such-entry`. `zipReadEntries` reads up to 5,000 named entries in one walk of the zip. Zip builds run one at a time across the app. The screen's `Omniscio.fs` has the same methods.

### Changed — `http.fetch` trusts the computer's certificate store

- A plugin's `http.fetch` (and `ctx.http.fetch`) page reads, that is GET and HEAD requests that send only ordinary page headers (`Accept`, `Accept-Language`, `User-Agent`, `Range`, `If-None-Match`, `If-Modified-Since`, `Cache-Control`), with no user name or password in the web address and no query name that is a key, token, secret, password, login, code or session id, now trust the certificate store of the computer as well as the built-in list of certificate authorities, so a page the person's browser opens is a page the plugin can read. A POST, or any request that carries a login or key, keeps the built-in list only. The store is read once, at the first page read, so a certificate installed later is trusted from the next start of Omniscio. A site neither list trusts still fails, as before.

### Added — `Omniscio.fs.thumbnail`

- `Omniscio.fs.thumbnail(path, { size })` (your screen only) makes a small preview of a picture file
  in your files area. `size` is the longest side: 160 (the default), 320, 480 or 640. It resolves
  `{ contentType, base64, width, height }`, always a JPEG, with see-through areas laid on white (a
  picture that is entirely see-through comes out white). A small picture may come back larger than
  it is: on some computers the preview is scaled up to `size`, so a 100 x 100 picture can come back
  160 x 160. Only png, jpg, jpeg and webp files are previewed; a picture over
  64 MB, an empty file, a file that is not really a picture and a file that cannot be read are each
  refused with a plain sentence.

### Added — `export.savePdf` can set the PDF's dates

- `export.savePdf({ filename, html, pdfDate })`: `pdfDate` is an ISO 8601 date-time with a zone
  (`2026-12-01T15:30:00Z`). The saved PDF's created and modified dates become that moment, written
  in UTC, instead of the time it was printed, so the same page printed twice is the same file. If
  Omniscio cannot set the dates the PDF is not saved and the call rejects.

### Added — `Omniscio.print.page` and `Omniscio.shell.openOwnFile`

- `Omniscio.print.page({ html, landscape? })` prints a page from a plugin screen through the computer's own print dialog. No
  permission is needed because the person chooses the printer and presses Print. It resolves `{ printed }`.
- `Omniscio.shell.openOwnFile(path)` opens a document or picture from your plugin's own files folder in the program the computer uses
  for it, without the `system` permission. Only pdf, png, jpg, jpeg, gif, webp, txt, csv, docx and xlsx open; a folder, a path that
  leaves your folder and any other kind of file are refused. On Windows the file opens in Protected View; one open every 3 seconds.
  `print.page` allows one waiting page and one start every 3 seconds per plugin, and gives up a dialog nobody answers after 5 minutes.

### Added — `ctx.floor.listDevices`

- `ctx.floor.listDevices()` (backend only) lists the devices paired to your plugin's own floor as
  `[{ id, name }]`: the host's id for the device and the name the owner gave it, nothing else. A
  device the owner revoked, or that Omniscio suspended or expired, is no longer listed. Optional on
  `ctx.floor`, so feature-detect it; a plugin still cannot pair, name or remove a device.

### Fixed — `appCloner.deleteStudy` is typed and reaches the background program

- `appCloner.deleteStudy(studyId)` is now on `PluginAppCloner` (optional, so feature-detect it) and
  on `ctx.appCloner` in the background program. Omniscio already exposed it to the App Cloner page;
  the background program, which is what calls it, could not reach it.

### Fixed — `ctx.ai.getImageSpend` answers in the dev shell

- `ctx.ai.getImageSpend()` now answers in the dev shell, so a plugin that reads its daily and
  monthly picture spend works under `omniscio-plugin dev` instead of crashing on a missing method.

### Added — the release center, the floor abilities and the pin proof

- `Omniscio.release.read({ lane })` (webview only) reads one lane of the release center —
  `readiness`, `inFlight`, `rollout` or `sites` — and answers its state, headline, line items,
  links and notes. Only the bundled `release-center` plugin may call it. Optional on `Omniscio`,
  so feature-detect it.
- `ctx.floor` and `ctx.pin` (backend only) give a plugin that declares a `floor` block in its
  manifest the abilities its own floor uses: `floor.checkPin`, `floor.emit`, `floor.endSignIns`
  and `floor.handle`, plus `pin.redeemProof`. A plugin without an open floor of its own is refused
  and changes nothing. Both are optional on `PluginContext`.
- The host-union pin moves to 71.
- `ctx.pin.request({ staffId, displayName, record, reason, action })` and
  `ctx.pin.makeRecord({ staffId, displayName })` (backend only) open Omniscio's own Manager PIN
  window on the host computer. Omniscio checks the PIN itself and answers a single-use proof, or
  the record to store; a refusal carries `pin-cancelled`, `pin-locked` or `pin-unavailable`.
  `ctx.pin.redeemProof` now takes `{ proof, method }` and answers the person only when `method`
  is the action the proof was issued for.

### Added — `members.manage`: invite and remove teammates, with the person's yes

- `Omniscio.members.invite(email)` and `Omniscio.members.remove(memberId)` (webview only), behind the
  new elevated permission `members.manage`, which requires `members.read`. Omniscio picks the
  workspace and the caller, applies the People screen's own rules, and asks the person in its own
  dialog before every change. Both are optional on `BridgeMembers`, so feature-detect them.
- The host-union pin moves to 70.

### Added — tool servers for AI sessions, local ports, and binary-safe process I/O

- `agentTools.mcpServers` (manifest) — 1 to 3 tool servers Omniscio adds to the person's AI sessions as
  `pl-<key>`. Each runs as a pinned `program`, a hashed `script`, or an exact-version `npm` package with a
  hashed lockfile. Servers run outside the plugin sandbox with the person's full access, so the person
  approves them at install and any update that changes them asks again.
- `localPorts` (manifest) — 1 to 4 ports, each 1024 or higher, the plugin's backend may connect to on this
  computer. Omniscio's own ports are always refused. The person approves the list, and an update that
  changes it asks again.
- `process.pinnedPrograms[].companions` (manifest) — extra files a pinned program needs beside it, each
  pinned by its own `sha256`.
- `ctx.process.exec` and `ctx.process.spawn` take `encoding: 'utf8' | 'base64'`; `base64` returns the
  program's bytes intact, and `onOutput` events carry an `encoding` field.
- `ctx.process.spawn` takes `stdin: true`, with new `ctx.process.write(processId, data, { encoding? })` and
  `ctx.process.closeStdin(processId)` to feed the program. Backend only; the webview `Omniscio.process`
  is unchanged.
- The generated manifest schema and types now describe all of the above.

### Added — programs on a tool server's PATH, and a backend view of its tool servers

- `agentTools.mcpServers[].programsOnPath` (manifest) — 1 to 3 names of programs the plugin pins in
  `process.pinnedPrograms`. Omniscio checks each one, then starts the tool server with the folders of those
  checked copies at the front of its `PATH`, followed by the computer's own `PATH`. A `PATH` in the server's
  `env` is ignored when this is set. A name the plugin does not pin, a repeated name or more than three names
  is refused at install, and adding or removing a name asks the person to approve the server again.
- `ctx.agentTools.status()` (backend only, no permission) — this plugin's own tool servers, each as
  `{ key, name, state, reason? }` where `state` is `'ready'`, `'installing'`, `'needs-node'` or `'failed'` and
  `reason` is a plain sentence. Only servers the person approved are listed.
- `ctx.agentTools.retry()` (backend only, no permission) — sets this plugin's own tool servers up again after a
  failure. It returns once the retry has started; read `status()` to follow it.
- `@omniscio/plugin-sdk/testing`: `createTestContext({ agentTools })` seeds `status()`, and
  `harness.agentToolRetries` counts `retry()` calls.

### Added — `@omniscio/plugin-sdk/keyboard`, the one way a panel hears a keystroke

A panel runs in its own document, so Omniscio's keyboard handling never reaches it and a panel that
wanted a shortcut had to hand-roll a listener. The SDK now publishes the primitive:

- `onKey(handler, options?)` installs one `keydown` (or `keyup`) listener on a window, document or
  element and returns the function that removes it. Options: `target`, `eventType`, `capture`,
  `enabled`. The entry has no dependencies, so a panel that imports it pulls nothing else.
- `isEditableTarget(target, options?)` answers whether the keystroke belongs to a text control, using
  the same rule Omniscio's own interface uses. Options: `includeSelect` (treat a select as editable),
  `ariaEditableSelectors` (also match widgets that own their keys: `[contenteditable=""]`,
  `[contenteditable="true"]`, `[role="textbox"]`, `[role="combobox"]`, `[role="listbox"]`,
  `[role="option"]` and `.amc-select`), and `editorHost` (default `true`; `false` skips the Monaco
  editor-host check).
- `isComposingKey(event)` answers whether an input method owns the keystroke, so a chord shared with
  a CJK input never fires your action.

The three are also re-exported from the package root. The guide's Keyboard page covers usage and the
migration from a hand-rolled listener.

### Added — help for your plugin's page

A manifest can now carry a `help` block: up to 10 `articles` (a `title` and an `http://` or
`https://` `url`) and up to 10 `videos` (a `title` and an Omniscio Shares video link,
`https://shares.omniscio.com/s/<token>`). The app's Help drawer — the top-bar help button, or
Ctrl+J — lists them on your plugin's page: an article opens in the person's browser, a video plays
inside the drawer. `validateManifest` refuses a video hosted anywhere else, exactly as the app does
when it loads the plugin. An Omniscio older than this release ignores the block. `PluginHelp` and
`PluginHelpLink` are exported for the manifest type.

### Added — the backend `ctx.ai` completions, `limits` and `live`, and three manifest keys

The published types now match what Omniscio accepts:

- `ctx.ai.availability()` and `ctx.ai.completeText()` are typed on the backend, the same two
  methods `Omniscio.ai` already had.
- `ctx.limits` and `Omniscio.limits` (permission `limits`) answer `status(name)` and `count(name)`
  for a limit Omniscio registered for your plugin. `ctx.live` (permission `live`) is the backend
  twin of `Omniscio.live`.
- The manifest accepts `storage.collections.<name>.cliAccess` (`'none'`, `'read'` or
  `'read-write'`), `ui.nativePanel`, `ui.mediaControls` and `business.types.<id>.fields` (each
  field's `visibility` is `'public'` or `'masked'`, and its `disclosure` is `'none'`, `'summary'` or
  `'full'`), and `process.pinnedPrograms[].source` is typed. `ui.nativePanel` is for plugins that
  ship with the app, so an outside author leaves it out.
- `ctx.print` (permission `print`) is published: `listPrinters()`, `labelImage(job)` and `raw(job)`,
  with the printer, job and refusal types Omniscio answers. The test harness mocks it and the dev
  shell answers a spooled job, so a plugin that prints can be tested off the machine. The test
  harness now also mocks `ctx.media` and `ctx.brands`.
- `settings[].offOnly` is typed. Marking a setting `offOnly` keeps it off unless the person turns it
  on in the plugin's own screens: a write from the control server that would change it from off to
  on is refused with a plain-language message, while a write that leaves it off still applies.
- `ctx.appCloner` and `Omniscio.appCloner` (permission `appCloner`) are typed with the 14 actions
  Omniscio answers — `openSignIn`, `finishSignIn`, `startStudy`, `stopStudy`, `snapshot`,
  `navigate`, `act`, `extractInventory`, `coverage`, `journal`, `undo`, `probeErrors`, `status` and
  `screenshot`. Only the bundled App Cloner plugin is granted the permission. The test harness
  records its calls and the dev shell answers a stubbed study.
- `ctx.storageBackup` (permission `storageBackup.read`) is typed on the backend: `backup()` seals
  every key this plugin keeps in `ctx.storage` into one encrypted backup, and `restore({ code })`
  puts it back on another device. The test harness answers both.
- `itemFolders`, `live`, `brands` and `appCloner` are no longer treated as permissions the SDK does
  not know. The host-union mirror now carries `mediaKeys`, `print` and `appCloner` too (`ctx.media`
  was already typed), and the pin moves to 70 with them (`storageBackup.read` joined the host after
  the appCloner work).

### Changed - `ctx.inbox.postAlert` and `resolveAlert` tell you whether it worked

`postAlert` now resolves `{ stored: true, created }` or `{ stored: false, reason }` instead of
`undefined`, and `resolveAlert` resolves `{ resolved: true }` or `{ resolved: false, reason }`. Neither
rejects for a storage failure, so code that ignored the result is unchanged. A host older than this
change still resolves `undefined`; treat that as "cannot say". The test harness and dev shell resolve
the stored form.

### Fixed — `omniscio-plugin login` spends the marketplace sign-in code instead of leaving it live

The CLI now asks for the finished sign-in with a one-time code instead of a reusable link. It mints a
verifier and prints a link carrying only that verifier's SHA-256, so the link on its own can no longer
collect the credential it started. It also tells the marketplace the hand-off is over the moment the
credential is saved to `~/.amc/marketplace-token`, so the stored copy is destroyed rather than left
collectable for the hour the server keeps it. A failed clean-up never fails a sign-in, and a failed
save never burns the code. Signing in against a marketplace older than this release keeps working
unchanged.

### Fixed — `build`, `dev`, `package`, `install` and `validate` run your own TypeScript

Those commands used to shell out to `npx tsc`, so on a checkout with no `typescript` installed `npx`
resolved the bin name `tsc` to the unrelated public npm package of that name and ran it, with no
prompt in CI. The compiler is now the `typescript` installed in your plugin folder, run directly by
Node, so nothing is fetched. When it is missing the command says so and tells you to run `npm install`
instead of printing a compile error.

### Added — a stable account string for browser storage keys

`host.accountNamespace()` returns an opaque string for the signed-in account: the same every time
that account is active, different for every other account and for every other plugin, and never the
account's id or email. A plugin that keeps data in browser storage can prefix its keys with it, so
the data of one account is never read under another. A panel opened under another account is refused,
so read it again after reloading on an account change. An Omniscio older than this release has no
such method, so call it as `host.accountNamespace?.()`.

### Added — delete your visible chats after the person confirms

`Omniscio.session.deleteVisible(sessionIds)` erases chats your plugin created in its own sandbox,
visible ones included, for the case `session.delete` refuses: a chat the person can open. Omniscio
shows its own confirmation dialog for the whole list (how many chats, and their titles), and the
plugin cannot answer it. On OK every chat is erased with its messages, search entries and
attachments; on Cancel, or when any id is unknown, another plugin's or in a real project, nothing is
deleted and the dialog is not shown. A list takes up to 100 ids. The rejected error carries
`refusedIds` (an id was refused), or `erasedIds` and `notErasedIds` (an erase failed part-way, which
cannot be undone), and none of them when the person cancels. Panels only: there is
no `ctx.sessions` version and a paired phone cannot call it. An Omniscio older than this release has
no such method, so check that `Omniscio.session.deleteVisible` is a function before calling it.

### Added — `needsYouCount` on the `surfaceTab` push

The `surfaceTab` command now carries `needsYouCount`, the number of your plugin's chats that are waiting
on the person: a whole number, 0 or more. It counts only chats that need the person, not running chats,
errors, chats waiting for capacity or interrupted ones, and it is 0 while Focus Mode hides session
badges. `sessionsCount` is unchanged. An Omniscio older than this release leaves the key out, so read a
missing `needsYouCount` as 0.

### Fixed — `whoami` and `publish` name your GitHub login, not a number

A credential written by an older CLI stores the numeric GitHub account id instead of the login, so
`omniscio-plugin whoami` printed the numeric id and `publish --as <login>` aborted against
it. Both commands — and `login`, `omniscio-automation publish` — now resolve that id to the account's
login (GitHub's own id-to-login lookup, matched back against the same id so a wrong answer is never
shown), write the login into `~/.amc/marketplace-token`, and print it from then on. A credential that
already holds a login costs no network call, and a lookup that cannot be made leaves the file alone
rather than reporting a guess.

### Added — read part of a row instead of all of it

`QueryOptions.fields` asks `db.query` for named columns only, so a summary that needs a few small
columns from a large collection never receives the documents those rows also hold. Every returned row
still carries `id`, `created_at` and `updated_at`. `where` and `orderBy` may name a column outside
`fields`; an unknown column is refused rather than ignored, and an empty list means no projection. An
Omniscio older than this release ignores the option and returns every column, so code that sends it is
correct everywhere and only faster on a newer host.

### Added — a Sessions side panel for plugins with their own tabs

- `ui.sessions.sidePanel` — a boolean. Omniscio shows your chats in a 320 px panel on the right, with
  an "Ask about your <plugin name>..." box at the top. Open and close it with the existing
  `host.setSurfaceTab({ tab: 'sessions' | 'items' })`; the `surfaceTab` command now carries
  `sidePanel: true` when this Omniscio shows the panel for you. Older Omniscio versions ignore the key.

### Added — check a widget spec or a batch of sidebar rows before you send it

- `validateWidgetSpec(spec)` returns the reasons Omniscio would refuse a widget spec, each with the
  field (`path`) and a plain `message`. An empty list means it would accept it.
- `validateSidebarItems(items)` returns `{ kept, dropped, refused? }`: the rows Omniscio keeps, the
  rows it drops with their `index`, `id` and `reason`, and a refusal when the whole batch is turned
  away (more than 200 rows, or not a list).
- Both use limits generated from the app, and a test compares them with the app's own schemas, so they
  cannot drift. `WIDGET_ACTION_IDS` and `SIDEBAR_WIDGET_TITLE_MAX` are exported too.
- `createTestContext` records `ctx.widget` calls: `widgetSpecs` holds the latest spec per widget and
  `widgetCleared` lists every clear.

### Added — update widgets from your backend

`ctx.widget.set(spec, selector?)` and `ctx.widget.clear(selector?)` work from background code. They
need both `chrome` and `chrome.widget`, run the same checks as the page and coalesce to one update
per widget every 250 ms. There is no `ctx.widget.action`, because an action needs a person's click.
`ctx.widget` is optional on `PluginContext`: an Omniscio older than this release does not have it, so
check `if (ctx.widget)` before you call it.

### Added — the dev shell previews your sidebar

`omniscio-plugin dev` now shows a **Sidebar preview** in its left column: one frame per widget in
`ui.widgets` (one tile named after the plugin when you declare none but hold `chrome.widget`), drawing
the latest `widget.set` spec. A spec that breaks a limit shows plain problems naming the field and the
limit, and the call rejects as it does in Omniscio. `widget.clear` empties a tile, `widget.action`
answers like the app (`open-place` runs, the other actions ask first, an unknown action rejects), and
a plugin without `chrome` and `chrome.widget` is refused with the app's wording. `sidebar.setItems` rows
and `sidebar.setBadge` show too, with dropped rows listed and the reason for each. Your page
(`Omniscio.widget`, `Omniscio.sidebar`) and your backend (`ctx.widget`, `ctx.sidebar`) feed the same
preview. Editing `manifest.json` re-reads your declared widgets.

### Changed — `omniscio-plugin create --template widget` scaffolds a sidebar plugin

The `widget` template now declares two sidebar widgets in `ui.widgets`, a `tile` and a `panel`, with
the `chrome` and `chrome.widget` permissions, and no longer declares a `ui.widget` popover. `ui/plugin.js`
fills the tile with a list and an Open inbox button, and the panel page switches the tile between a
list and a number. It is plain JavaScript with no build step.

### Changed — a bad sidebar row no longer drops the whole batch

`sidebar.setItems`, from your page and from your backend, now goes through one check that keeps every
valid row and drops each bad one, with one warning in the host log per call. Before, a single bad row
(a missing `status`, say) dropped the whole batch and nothing appeared. A batch where every row is bad
now empties your list. At most 200 rows per call, as before.

### Fixed — dev shell hot reload

Hot reload rebuilt your plugin and printed "reloading webview", but the page never reloaded: the
message it sent had nothing listening. It now reloads the page. It also watches a flat plugin's `ui/`
folder (and the folder of your widget page), which it did not watch before. Its startup check reads
your built output again, so a build that is already current is left alone instead of rebuilt every time.

**Migration:** nothing to do for an existing plugin. The `create` template and the dev shell's
Sidebar preview use the validators and facts that ship in `@omniscio/plugin-sdk`, so
`@omniscio/plugin-cli` and `@omniscio/plugin-dev-shell` need the matching SDK version. The three
packages are released together; update all three to the same version.

## [3.6.0] - 2026-11-14

### Added — fifteen permissions the published kit lacked

These permissions first reach npm in 4.0.0; 3.6.0 was stamped here but never published. A manifest
may declare any of them from 4.0.0 on, and the consent screen asks for each in its own, plainly
worded row:

- `ai.images` — ask to make pictures with Image Studio, paid from the person's Omniscio credit.
- `auth.actAsUser` — sign a webview into the person's own account through `getWebAuth()` (below).
- `boards.write` — add, move and update items and post comments on boards the person picks.
- `tasks.read` — read the task lists the person picks, with their due dates and status.
- `tasks.write` — add, edit, complete, move, archive and restore tasks in those lists.
- `sessions.control` — message, pause, unpause, snooze, archive and unarchive the person's sessions.
- `vault.read` / `vault.write` — search, list, open and change notes in the Vault folders the
  person picks (below).
- `inbox.read` — see the titles of the person's open inbox items and the sessions waiting on them
  (below).
- `calendar.read` / `calendar.write` — read the calendars the person picks and add, edit or delete
  their events (below).
- `teamChat.read` / `teamChat.write` — read the Team Chat conversations the person picks, and post,
  reply, react and send direct messages after they say yes (below).
- `people.read` — see when the workspace's people work and when they are away (below).
- `coaching-profile` — read the parts of the person's coaching profile they chose to share.

**Read the 3.5.0 section below as well.** It described `boards.write`, `tasks.read`, `tasks.write`
and `sessions.control` as added, but the `@omniscio/plugin-sdk@3.5.0` tarball on npm carried 43
permissions and none of those four. If you tried one of them against 3.5.0 and were refused,
nothing was wrong with your manifest — 3.6.0 is the kit that ships them.

### Added — widgets for the widget sidebar

A plugin can now offer widgets for Omniscio's widget sidebar, and the SDK types and checks all of it:

- `ui.widgets` declares up to 8 widgets, each a `tile` (draws the data you send) or a `panel` (shows your
  plugin's own page). `PluginManifestWidget` types one entry, and `omniscio-plugin validate` checks it
  with the app's own limits instead of silently dropping the block.
- `widget.set(spec, { widgetId })` and `widget.clear({ widgetId })` update one declared widget.
- Four rich shapes for the sidebar — `list`, `chart`, `note` and `progress` (`RichWidgetSpec`) — beside
  the five compact ones (`CompactWidgetSpec`).
- `buttons` on any spec: up to 3 Omniscio-drawn buttons (`WidgetButton`) that run through the app's
  action door and ask the user first unless the action only opens a place.
- `widget.action(request)` asks Omniscio to act from inside your page and resolves to a
  `WidgetActionResult`.
- A new `sidebar-widgets-demo` example offers a tile and a panel.

**Migration:** nothing to do. `ui.widget` and `widget.set(spec)` without a `widgetId` keep working;
`WidgetSpec` is now the union of the compact and rich specs, so code that built one compact spec still
compiles.

### Fixed — `omniscio-plugin test` finds a workspace-hoisted vitest

`test` looked for vitest in the plugin's own `node_modules/.bin` only, so a plugin kept inside a
bigger repo missed a vitest that lives in a parent folder — an npm or yarn workspace installs a
workspace's dependencies at the workspace root rather than in each package — and fell back to
`npx vitest`. That ran a different (usually slower, possibly downloaded) vitest than the author
installed, and often a different version from the one the plugin's own `import 'vitest'` resolves
to.

`test` now walks up from the plugin folder to the nearest `node_modules/.bin/vitest` — the same chain
Node walks to resolve the plugin's imports. A plugin with its own install still uses it, and `npx` is
used only when no folder above the plugin has vitest.

**Migration:** nothing to do.

### Fixed — `npm run build` works on a copied example, and the scaffold README stops lying

The eight example plugins ran `omniscio-plugin build` in their scripts but none of them declared
`@omniscio/plugin-cli`, so the documented `cd examples/<name> && npm install && npm run build`
failed with `omniscio-plugin: not found` unless the CLI happened to be installed globally. Each
example now declares the CLI, and a guard test keeps it that way.

The `webview` and `widget` scaffolds ship plain JavaScript with no build step, yet their generated
README listed `npm run build`, a `dist/` folder and a TypeScript `src/ui/` layout. Their README now
describes the layout they actually have.

### Fixed — a copied example says which kit version it needs, and the examples check knows it

`examples/auth-demo` declares `auth.actAsUser` for `getWebAuth()`, a permission no published kit
carried at the time, and it pins a published `@omniscio/plugin-sdk` range like every example does
(that pin is what keeps an example copyable). A fresh copy therefore installed the published 3.5.0
kit and stopped at `Manifest validation failed`, with nothing telling the author what to do.

The example's README now states the minimum kit version it needs and why, and the examples guard in
`packages/cli` checks every example against **the SDK release its `package.json` resolves**, not only
against the workspace source: the record `src/__tests__/fixtures/published-sdk-surface.ts` carries
the last published kit version and that release's permission list, and any permission the workspace
has that the published list lacks counts as unpublished — an example that needs one must state the
minimum kit version in its README and name the permission, or the guard fails. The record is swept
in the release commit that publishes those permissions, so it cannot drift.

### Changed — the newest powers are not open to outside developers yet

Until Omniscio turns them on, the marketplace refuses an upload from an outside developer that
declares `tasks.read`, `tasks.write`, `boards.write`, `vault.read`, `vault.write`, `calendar.read`,
`calendar.write`, `inbox.read`, `people.read`, `sessions.control`, `teamChat.read` or
`teamChat.write`, with a message naming the power. Plugins made by the Omniscio team are not
affected. See [Publishing](docs/guide/publishing.md#who-can-publish-and-the-newest-powers).

### Added — Pocket PM example plugin

`examples/pocket-pm` is a small project manager built on the new work-data powers: its panel opens
the board, task list, calendar, session and Team Chat pickers, and its backend builds a short update
from the picked board's items, the tasks due today, who is away this week (`ctx.people`), today's
events and the stuck sessions. Nudging a session (`ctx.sessionControl.message`) and posting the
update (`ctx.teamChat.messages.post`) each ask the person first, and every refusal code is shown as
a plain sentence. See [Examples](docs/examples/index.md).

### Added — post, reply, react and send direct messages in Team Chat, after the person says yes

With `teamChat.write`, a plugin's backend can post in a picked channel
(`ctx.teamChat.messages.post(channelId, text, { threadId })`), add or remove a reaction
(`ctx.teamChat.messages.react` / `unreact(channelId, messageId, emoji)`) and send a direct message in a
picked conversation (`ctx.teamChat.dm.send(memberUid, text)`). Omniscio asks the person first every
time, showing the whole text and how it will appear; each answers a typed result
(`{ ok: true, value: { id } }` or `{ ok: false, code }`), never a thrown error for an expected refusal.
Posts show under the person's name labeled "sent by" the plugin, or as the plugin's own card,
whichever the person picked; a card cannot reply in a thread. See [Team Chat](docs/api/team-chat.md).

### Added — read the Team Chat conversations the person picks

A plugin's backend can now read the Team Chat channels and direct messages the person picked for it:
`ctx.teamChat.channels.list()`, `ctx.teamChat.messages.list(channelId, { before, limit })`,
`ctx.teamChat.threads.list(channelId, messageId)`, `ctx.teamChat.unread(channelId)` and
`ctx.teamChat.search(query, { limit })`. `Omniscio.teamChat.requestAccess()` opens the picker, where
the person picks single conversations or "All, including new ones", and chooses whether the plugin's
posts will show under their name labeled "sent by" the plugin or as the plugin's own card. Reads run
as the person, so a plugin never sees a conversation they are not in, and search drops hits from
unpicked conversations. New permissions: `teamChat.read` and `teamChat.write` (both elevated;
`teamChat.write` requires `teamChat.read`). Available when the person has
turned on Plugin access to Team Chat in Labs. See [Team Chat](docs/api/team-chat.md).

### Security — a fresh scaffold installs without critical advisories

`amc-plugin create` wrote `vitest: "^3.0.0"` into every template that ships tests, and the SDK
declared `zod: "^3.23.0"`. A new plugin's very first `npm install` therefore reported audit
advisories before its author had written a line of code — two of them critical, from the test
runner itself — the worst possible first impression, and one an outside author cannot be expected
to read past.

The scaffold now pins `vitest: "^5.1.0"` and the SDK depends on `zod: "^4.6.6"`, both of which
install clean. Nothing changes for the plugin author: the same scripts, the same imports, the same
manifest. `PluginManifest` validation behaves as before, including the message naming a refused
general-purpose interpreter in `process.allowedCommands` — zod 4 stopped accepting a function as
`.refine()`'s second argument, so that one check is now a `superRefine` that adds the same issue.

**Migration:** nothing to do for a plugin you have already built. If your plugin pins `vitest` or
`zod` itself, move it to `^5.1.0` / `^4.6.6` to clear the same advisories.

### Changed — `AgentMC.auth.getWebAuth()` needs the new `auth.actAsUser` permission

`getWebAuth()` returns a Firebase custom token for the signed-in person, which reads and writes
their whole account in the shared project (Team Chat channels and direct messages included). It was
gated on `auth`, the same permission that only shows the person's name and email. It now requires
the new elevated permission `auth.actAsUser`, and `auth` alone refuses the call. A plugin that uses
`getWebAuth()` must add `"auth.actAsUser"` to its manifest; the consent screen then asks for full
account access in its own, clearly worded row instead of hiding it inside Identity. See
[the permissions guide](docs/guide/permissions.md#authactususer).

### Added — see when the workspace's people work and when they are away

A plugin's backend can now call `ctx.people.schedules.list()` to see the working days and hours of the
people in the workspace, and `ctx.people.timeOff.list({ from, to })` to see the days they are away
between two `YYYY-MM-DD` days (at most 366 days). It never sees more than the person could in Mission
Control: an admin or a project lead sees everyone's hours, anyone else only their own, and why someone
is away is shown only for the person's own days or, for an admin, everyone's, and never when it was
kept private. No email address or role is ever returned. New permission: `people.read` (standard; it
**requires** `members.read`). Available when the person has turned on Plugin access to people's
schedules in Labs. See [People](docs/api/people.md).

### Added — see the titles of what is waiting in the person's inbox

A plugin's backend can now call `ctx.inbox.listMine({ limit })` to see the titles of the person's open
inbox items and of the sessions waiting on them, newest first, with each item's kind, time and whether
it is asking the person something. It never returns an item's text, links, files, prompts, forms,
fields, sender or source session, and it leaves out snoozed and answered items, items filed for an
agent crew, items any plugin posted, and private, hidden, review or remote sessions. New permission:
`inbox.read` (elevated; separate from `inbox`, and neither needs the other). 1 to 100 items a call, 25
by default. Available when the person has turned on Plugin access to your inbox in Labs. See
[Inbox](docs/api/inbox.md).

### Added — read calendars and change events from the backend

A plugin's backend can now read the events and free or busy time on the Google and Outlook calendars
the person picked for it, and add, edit and delete events on the ones they can change. New
permissions: `calendar.read` and `calendar.write` (both elevated; `calendar.write` requires
`calendar.read` in the same manifest). The new `ctx.calendar` has `calendars.list`, `events.list`,
`freeBusy`, `events.create`, `events.update` and `events.delete`, and `Omniscio.calendar.requestAccess()`
opens the picker. The person can pick calendars or "All your calendars", which also covers calendars
they add later. Inviting or removing guests and every delete ask the person first; Google guests are
emailed only when the plugin asks and the person agrees, and Outlook always emails guests. Outlook
calendars are view only until the person turns on "Let plugins change Outlook calendars". A read
covers at most 90 days. A refused change resolves `{ ok: false, code }` instead of throwing.
Available when the person has turned on Plugin access to your calendars in Labs and a calendar is
connected. See [Calendar](docs/api/calendar.md).

### Added — read and change Vault notes from the backend

A plugin's backend can now search, list and open the notes in the Vault folders the person picked for
it, and add, edit, rename, move and delete them. New permissions: `vault.read` and `vault.write` (both
elevated; `vault.write` requires `vault.read` in the same manifest). The new `ctx.vault` has `search`
and `notes.list`, `notes.get`, `notes.create`, `notes.update`, `notes.rename`, `notes.move` and
`notes.delete`, and `Omniscio.vault.requestAccess()` opens the picker. The person can pick folders or
"All your notes, including new ones". A folder matches by whole name and covers its subfolders and
later notes. A plugin never reaches hidden notes, the Vault trash or the app's own folders. An edit
must carry `expectedUpdatedAt` from the last read, and a note that changed since is refused as
`CONFLICT`. A refused change resolves `{ ok: false, code }` instead of throwing. Deleting a note asks
the person first, every time, and moves it to the Vault trash; adding, editing, renaming and moving
never ask. Available when the person has turned on Plugin access to your Vault in Labs and the Vault is
on. See [Vault](docs/api/vault.md).

## [3.5.0] - 2026-11-09

### Fixed — `omniscio-plugin test` runs your plugin's own tests inside a bigger repo

`test` handed vitest no root and no config, so vitest searched the plugin folder *and every folder
above it* for a config. A plugin kept inside a bigger repo therefore picked up the **parent repo's**
`vitest.config.*` / `vite.config.*`, ran that config's suites, and never ran its own — ending in
`No test files found` and exit 1.

`test` now pins vitest's project root to the plugin folder and names the config explicitly: the
plugin's own `vitest.config.*` (or `vite.config.*`) when it has one, otherwise an empty built-in
config written to a fresh temporary folder for that run and removed afterwards. `--watch`, pattern
filters, the local-vitest-over-`npx` choice and the exit code are unchanged.

**Migration:** nothing to do for a plugin that already has its own vitest/vite config. If a plugin
was relying on inheriting its parent repo's config, add a `vitest.config.ts` in the plugin that
imports it — a `root` set inside a config is now replaced by the plugin folder. See
[the test command](docs/reference/cli.md#test).

### Added — manage the person's sessions from the backend

A plugin's backend can now message, pause, unpause, snooze, archive and unarchive the sessions and
projects the person picked for it, including sessions it did not start. New permission:
`sessions.control` (elevated). The new `ctx.sessionControl` has `list`, `message`, `pause`, `unpause`,
`snooze`, `archive` and `unarchive`, and `Omniscio.sessionControl.requestAccess()` opens the picker. A
picked project covers its later sessions. A plugin never sees what a session says, and never reaches
private AI Coaching or Journal sessions, hidden or review sessions, or another plugin's sessions. A
refused change resolves `{ ok: false, code }` instead of throwing. Messaging, pausing, archiving,
unpausing and unarchiving ask the person first unless they turned that ask off in Settings → Plugins;
snoozing never asks. Available when the person has turned on Plugin control of your sessions in Labs.
See [Session Control](docs/api/session-control.md).

### Added — read and change boards and tasks from the backend

A plugin's backend can now read the boards and task lists the person shared with it, and change them.
New permissions: `boards.write` (needs `boards.read`), `tasks.read` and `tasks.write` (needs
`tasks.read`). `ctx.boards` gains `getBoard`, `listItems`, `createItem`, `updateItem`, `setValue` and
`comment`; the new `ctx.tasks` has `listLists`, `list`, `get`, `create`, `update`, `complete`,
`reorder`, `archive`, `restore` and `delete`; and `Omniscio.tasks` lists the shared task lists and
opens the picker. A refused change resolves `{ ok: false, code }` instead of throwing. Assigning a
person, commenting on a board item and deleting a task ask the person first. Available when the person
has turned on Plugin access to boards and tasks in Labs. See [Boards](docs/api/boards.md) and
[Tasks](docs/api/tasks.md).

### Changed — a titlebar widget's `icon` only accepts a name the titlebar can draw

`WidgetSpec.icon` is now typed `WidgetIconName`, the exact allow-list Omniscio draws in the titlebar,
instead of any string. A name off the list used to compile and then show the generic `Puzzle` glyph;
it is now a type error when you build. `WidgetShape`, `WidgetTone` and the new `WidgetIconName` are
generated from Omniscio's own lists, so the SDK can no longer offer a value the app rejects. See
[the widget API](docs/api/widget.md#icons).

### Added — `omniscio-plugin login`

Signing in was only reachable as a side effect of `publish`, so an author who needed the
marketplace credential on its own — a release build's **My Plugins** tab borrows that exact file
and has no sign-in of its own — had no command to run, while the marketplace documentation
already told them the credential was the one `omniscio-plugin login` wrote. `login` runs the same
GitHub flow and writes the same `~/.amc/marketplace-token`; run it again while signed in and it
reports the stored account instead of reopening the browser. `whoami`'s signed-out hint now names
it too.

A sign-in that succeeds but cannot write the credential is now reported as exactly that, naming
the file, instead of being retried for two minutes and then reported as "Authentication timed
out". See [the login command](docs/reference/cli.md#login).

### Fixed — sign-in waits fifteen minutes instead of two

The browser sign-in behind `publish` and `login` gave up after 120 one-second polls, so an author
on a headless machine — a CI runner, a remote server, a container — had two minutes from the moment
the CLI printed the link to carry it to another device and finish GitHub OAuth and any two-factor
step. Miss the window and the command had to be started again. The CLI now polls for fifteen
minutes, and prints the link, the wait, a dot every ten seconds and the time left every two
minutes, so the wait is visible and `Ctrl+C` cancels it.

`getAuthSession` is rate-limited at 120 requests a minute, so the poll interval moved from one
second to two for margin. A sign-in that succeeds but cannot save the credential still reports
exactly that, naming the file, rather than timing out.

### Fixed — a scaffolded plugin's panel no longer opens blank

`tsc` leaves `export {};` at the end of `dist/ui/plugin.js`, and a page that loads it with a plain
`<script src="plugin.js">` stops on that line, so a freshly created plugin showed an empty panel in
Omniscio and in the dev shell. `omniscio-plugin build` now bundles each script a page loads into one
self-contained file with esbuild, so your UI can also be split across files and import npm packages.
`dev`, `install`, `package` (when `dist/` is missing) and the dev shell's hot reload build the same
way. The scaffold's and the examples' `npm run build` now run `omniscio-plugin build` instead of `tsc`.
See [the build command](docs/reference/cli.md#build).

### Added — the Panel scripts check in `package` and `preflight`

`package` refuses to write an archive whose page loads a script that is missing or would not load as
the page declares it. `preflight` and `publish` run the same check on the pages and scripts inside the
chosen `.amcplugin`, so an archive built before this fix is caught even after `dist/` is rebuilt. See
[Panel scripts](docs/reference/cli.md#panel-scripts).

### Added — `ctx.sessions.reveal` is typed

The app already answered `ctx.sessions.reveal(sessionId)` from a plugin's backend; `PluginSessions`
now declares it, and the testing context and the dev shell implement it. The fan-out and
model-picker types (`PluginSessionFanoutOptions`, `PluginSessionFanoutResult`, `ModelPickOption`,
`ModelPickRequest`, `BridgeModelPicker`) are exported from the package root.

### Changed — releases publish from GitHub, with provenance

Every version from this one on is published by the public repository's `publish.yml` workflow
through npm trusted publishing: no key exists to leak, and each version's npm page links the exact
commit and run that built it. See [RELEASING.md](RELEASING.md).

### Fixed — the public repository builds and tests on its own again

`pnpm build` in a clone of the public repository failed from 2026-09-23 because the SDK's build
step reached into the app's repository. The folder now builds, type-checks and tests with nothing
around it, and the app checks on every change that nothing in it reaches outside again. `pnpm
build` builds the three packages; the docs site is built and published from the app at
[docs.omniscio.com/sdk](https://docs.omniscio.com/sdk/).

### Dependencies

- `@omniscio/plugin-cli` now depends on `esbuild` (`^0.28.2`), which does the panel-script bundling.

## [3.4.0] - 2026-11-07

### Changed — the SDK is now published as `@omniscio/*`

The packages are renamed to `@omniscio/plugin-sdk`, `@omniscio/plugin-cli` and
`@omniscio/plugin-dev-shell`, the command is `omniscio-plugin` (and `omniscio-automation`), and
the panel bridge is `window.Omniscio`. Nothing existing breaks:

- **The old names keep working.** `@agent-mc/plugin-sdk` 3.3.0 stays on npm and keeps working
  with every Omniscio. The new CLI still answers to `amc-plugin` and `amc-automation`, and its
  `doctor` and `dev` find a plugin's SDK and dev shell under either name.
- **`window.AgentMC` stays.** Omniscio installs the same bridge as `window.Omniscio` and
  `window.AgentMC`, on the desktop and on the phone. The `AgentMC` type is kept as an alias of
  `Omniscio`.
- **Your `sdkVersion` pins still load.** This is a minor release, so a plugin declaring
  `^1`, `^2`, `^3` or a bare `2.0.0` keeps loading.

**Moving an existing plugin over** (optional, and safe to do whenever you next touch it):

1. In `package.json`, replace `@agent-mc/plugin-sdk` with `@omniscio/plugin-sdk` `^3.4.0`
   (and `@agent-mc/plugin-cli` with `@omniscio/plugin-cli`, if you depend on it).
2. In your source, replace `@agent-mc/plugin-sdk` with `@omniscio/plugin-sdk` in every import,
   and `AgentMC` with `Omniscio` in type imports.
3. In your panel, read the bridge as `window.Omniscio ?? window.AgentMC` so the plugin also runs
   on an Omniscio released before 3.4.0, which installs only `window.AgentMC`.
4. A classic (non-module) panel script that declares its own top-level `Omniscio` variable must
   rename it: the global now exists, so the declaration would fail.

### Added — types for 13 more capabilities

The panel bridge now types `boards`, `boardLinks`, `clipboard`, `members`, `navigation`,
`notifications`, `process`, `share` and `shell`, and the backend context types `members`,
`channel`, `launch`, `oauth` and `rss`. Each method list is checked against Omniscio's own, so the
types cannot drift from what the app accepts. Each has a page in the
[API reference](docs/api/index.md).

### Added — a Theming guide

[Theming](docs/guide/theming.md) lists every CSS token Omniscio sets on your panel, which ones are
always present and which need a fallback, with a starter stylesheet. `theme.get()` is documented
as the placeholder it is; the tokens are the live theme.

### Fixed — the dev shell now provides the bridge it promised

`omniscio-plugin dev` installs a mock bridge as `window.Omniscio` and `window.AgentMC` before your
page runs: `toast.show` draws a banner, `storage` and `settings` work in memory, and every other
call logs and resolves instead of throwing. Before, the quickstart's toast failed with a
`TypeError`.

### Fixed — first-run rough edges

- `omniscio-plugin package` prints one plain error when TypeScript fails, instead of a stack trace.
- New plugins scaffold on the `@omniscio/*` names with `^3.4.0`, and read the bridge with the
  older-app fallback.
- The quickstart no longer suggests an icon flag that makes `validate` warn.
- Every outsider-facing page links to omniscio.com instead of a private repository.
- The manifest guide now documents `linkClaims`, `uploadHosts` and `usageActions`.

### Added — `session.delete` and `ctx.sessions.delete`

A plugin can permanently erase a background session it created in its own sandbox: the host stops it,
then removes the session and everything it stored at once, through the same removal as the user's
own Delete chat. It refuses a session a person can see, one launched into a real project, and another
plugin's session, and a paired phone cannot call it. See
[the sessions reference](docs/api/sessions.md). An app that predates it answers `Unknown method`.

### Added — `ui.presentation`

The manifest `ui` block gains an optional `presentation` field, `"popup"` or `"full"`. `popup` opens the plugin from its top-bar button in a floating, draggable card on desktop; `full` (the default when the field is absent) takes over the main view as before, so existing plugins are unchanged. Only popup apps can be newly pinned to the top bar. See the manifest guide, "Popup or full".

### Added — `uiAnchors` on the manifest

A plugin can list the controls in its page that the in-app assistant may point at. Each entry has an
`id`, a one-line `label` and `description`, a `kind` and an optional `when`; put
`data-ui-anchor="<id>"` on the matching element. Omniscio names each one `plugin:<plugin id>:<id>`.
`validateManifest` checks the entries, and the generated manifest reference lists the key. See
[the manifest guide](docs/guide/manifest.md#uianchors). An app that predates the key ignores it.

## [3.3.0] - 2026-11-04

### Fixed — `amc-plugin preflight` no longer runs `npx amc-plugin`

Preflight packaged your plugin by running `npx amc-plugin package`. The npm name `amc-plugin` is not owned by this project, so on a machine without the CLI installed globally, npx could download and run someone else's package. Preflight now runs the CLI that is already running. Upgrade to 3.3.0; 3.2.0 and earlier are affected.

### Fixed — `mobile` on the manifest

Omniscio opens a plugin on the owner's phone only when its manifest declares `"mobile": true`, but
the SDK did not know the field, so `validateManifest` (and so `validate`, `build` and `package`)
dropped it. It is now typed on `PluginManifest`, kept by `validateManifest`, and refused when not a
boolean. See [the manifest guide](docs/guide/manifest.md#mobile).

### Added — the `webassembly` permission

A plugin may now declare `webassembly` so its own panel can compile and run WebAssembly. The person
approves it once at install (it is marked elevated). The panel's script policy then gains
`'wasm-unsafe-eval'` and nothing else; `'unsafe-eval'` stays blocked, and other plugins are
unaffected. `PLUGIN_PERMISSIONS`, the manifest schema and the permission reference list it. See
[the permissions guide](docs/guide/permissions.md#webassembly).

### Added — a visible unsubscribe link in plugin email

`PLUGIN_EMAIL_UNSUBSCRIBE_PLACEHOLDER` (`{{unsubscribe_url}}`) is exported from the SDK. Put it in
the `html` of `ctx.email.send` or `ctx.email.schedule`, usually as a link's `href`, and Omniscio's
cloud replaces it with each reader's own one-click unsubscribe link at send time, the same link the
email's unsubscribe header carries. Any other spelling is left as plain text, and a body without it
is sent unchanged.

### Added — `ctx.sessions.archive`

A worker backend can now archive a session it created: `ctx.sessions.archive(sessionId)`. It needs
the `sessions` permission you already declare for `create`/`stop`, and it runs the same ownership
check: a session from another plugin, or one the user started, is refused, and so is an unknown id.
A running session is ended first. The host may refuse with its own message when the session cannot
be archived yet (shared, holding unshipped work, or waiting on a final card the user has not read);
catch the error and retry later. Archiving is reversible and keeps the transcript. Panels have no
`session.archive`. The SDK test mocks implement it and report the session as `archived`.

### Added — a sender display name on `ctx.email.send`

`ctx.email.send({ ..., fromName: 'Weekly Digest' })` shows that name beside the user's agent address
in the reader's inbox. It needs the new elevated `email.fromName` permission, declared together with
`email.send`. The address never changes. The host removes quotes, angle brackets, `@` and
address-like words, caps the name at 64 characters, and refuses a name that reads as the app's own
(`from-name-not-allowed`). Passing a name without the permission is refused
(`from-name-not-permitted`). Leaving `fromName` out sends exactly as before.
`ctx.email.schedule` takes the same `fromName` with the same rules; the cloud checks the stored name
again when the issue is sent.

### Added — `documents.saveCopy` and `documents.saveCopies`

A plugin can now hand the user a NEW file, not only append to one they already opened. `saveCopy`
opens a native Save window for that one call and writes one file there — replacing an existing file
atomically, so an interrupted save leaves the original intact. `saveCopies` opens a folder window
and writes several, reserving each name exclusively and adding a number on a clash
(`report (2).pdf`) so nothing already in the folder is ever replaced. A call that fails part-way
removes the copies it had already written.

Neither method takes a path or a folder, neither leaves a folder grant or a Handle behind, and both
answer `{ saved: false }` when the user cancels — a cancel is not an error. The successful reply is
`{ saved: true, names }`, where each name is a bare file name and never a location. Names must be
bare file names (no separators, no `..`, no control characters), and one call carries about 24 MiB
of decoded bytes across all its files.

A host older than this release does not have the two methods: probe `AgentMC.documents.saveCopy`
before offering a save row.

### Added — plugins can tell a session recovery gave up on from one still being retried

- `ctx.sessions.getStatus(sessionId, { detail: true })` resolves `{ status, pendingAction,
  recoveryTerminal }`. Without the option it still resolves the bare status string.
- `ctx.sessions.onStatusChange` handlers receive a second argument, `{ pendingAction,
  recoveryTerminal }`. A one-argument handler keeps working.
- `AgentMC.session.getStatus()` adds an optional `recoveryTerminal` to its reply.
- New exported types `SessionStatusInfo` and `SessionStatusDetail`. The testing and dev-shell mocks
  honour `{ detail: true }`.
- `recoveryTerminal` is `true` once auto-recovery has given up on the session for good. An older
  Omniscio ignores the option, passes no second handler argument and omits the field.

## [3.2.0] - 2026-10-28

### Upgrading from 3.1.0 — read this first

- **This is the first published 3.2.0.** A 3.2.0 section was stamped here on 2026-10-12 but never
  published; npm goes from `3.1.0` straight to this release. Everything below ships for the first
  time now, including the CLI change under "Upgrading to CLI 3.2.0".
- **One breaking change, kept in a minor on purpose:** `export.saveFile` and `export.savePdf` no
  longer return the saved file's path. They resolve `{ saved: true }` or `{ saved: false }`, the
  return types are now `Promise<{ saved: boolean }>`, and a plugin that read `result.path` gets
  `undefined` (Omniscio strips it even on an older host). Code that used `.path` stops compiling
  — see "Changed — `export.saveFile` and `export.savePdf` no longer say where the file went" below.

### Added — `ctx.sessions.create` takes `clientRequestId`

The backend `PluginSessions.create` options gain an optional `clientRequestId` (1 to 128 characters). A create that repeats it within 10 minutes returns the first session's id instead of starting another one, matching the webview `session.create`. Older Omniscio builds ignore the field.

### Fixed — `amc-plugin validate` checks every manifest field Omniscio accepts

`validateManifest` silently dropped nine field groups that Omniscio reads, so a bad value passed `validate` and the plugin was only refused at install. It now checks each with Omniscio's own limits and messages:

- `plugin.requiresOrganization` — letters, digits, `_` and `-`, up to 128 characters.
- `storage.collections.<table>.cliReadOnlyColumns` — up to 64 columns, each one declared in `columns`.
- `storage.kv.agentWritable` — a boolean.
- `ui.sessions.realProjectContext` — a boolean.
- `keybindings` — up to 20; `commandId` is letters, digits and hyphens.
- `process.allowedCommands` — 1 to 20 bare command names, and no interpreter or shell (`node`, `bash`, `python`, `git`, …). The interpreter list is generated from Omniscio's own and exported as `PROCESS_INTERPRETER_DENYLIST`.
- `backend.timeouts` — seven optional deadlines, each a positive whole number of milliseconds.
- `ui.sessions.perContext` and `lockDown` — booleans; `chatPlacement` — `replace` or `beside`; `noContextText` — 1 to 200 characters.
- `linkClaims` — 1 to 20 `{ host, path }` claims: an exact lowercase domain name, and a path of literal or `{placeholder}` segments with at least one literal.

`validate` also refuses `boards.link` without `boards.read`, as Omniscio does. A manifest that relied on one of these being skipped now fails `validate` with the reason it would have failed at install.

`PluginManifest` gains `plugin.requiresOrganization`, `cliReadOnlyColumns`, `storage.kv`, `ui.sessions.realProjectContext` and `backend.timeouts`, so editors autocomplete them and flag a misspelling. None of these fields is reserved for Omniscio's own plugins: Omniscio honours each one for any plugin it loads.

A new test compares every nested key of the generated manifest schema with the validator and the type, in both directions, so the next field Omniscio adds fails the SDK's tests instead of drifting silently.

### Fixed — `publish` and `preflight` no longer upload "the first `.amcplugin` they find"

Both commands took the first `.amcplugin` in the plugin folder, whatever its version. On 2026-10-26 a Decks 1.3.2 submission nearly uploaded a leftover `decks-1.3.2-test.1.amcplugin` that was the only package in the folder. They now choose through one shared check, before anything is signed in or sent:

- More than one package and no `--package <path>`: refused, with every file listed.
- The chosen package must be named `<id>-<manifest version>.amcplugin`, and the `manifest.json` inside it must carry that version.
- A `-test.N` label in `manifest.json`, the file name or the archive's own manifest is refused.

`--package <path>` is new on both commands. No package at all still runs `amc-plugin package` first.

### Added — preflight refuses a developer README

`amc-plugin preflight` and `publish` now fail when the root `README.md` (the text shown on the store page) has raw HTML tags, a badge image, a `Developer notes` section or more than 3,000 characters. The message names the offending lines and points to `docs/DEVELOPMENT.md`.

### Fixed — webview event readiness and bridge failures

`AgentMC.events.on()` now returns a callable unsubscribe with a `ready: Promise<void>` property.
Await `ready` before sending an event a new listener must receive. `AgentMC.events.emit()` now returns
`Promise<void>` and rejects with the bridge's stable error `code`, so webviews can handle host failures
without waiting for their own timeout.

### Changed — `export.saveFile` and `export.savePdf` no longer say where the file went

Both now resolve `{ saved: true }` or `{ saved: false }`. They used to add the path the person
picked in the Save dialog — a path under their user folder that a plugin never needs (neither
method grants access to it) and must not learn. **Breaking for a plugin that read `result.path`:**
it is now `undefined`, and Omniscio strips it even from an older host. The return types are now
`Promise<{ saved: boolean }>`.

### Added — stable `err.code` values for a full disk, a refused folder, a read-only drive and a share refusal

A bridge call that fails because the computer or the share service refused it now rejects with a
code a plugin can branch on, instead of the generic failure: `DISK_FULL`, `NO_PERMISSION` (the
operating system said no; on Windows also a file another program has locked), `READ_ONLY`,
`SHARE_SIGN_IN_REQUIRED` and `SHARE_TOO_LARGE`. The messages never carry a file path, a user name
or an operating-system error name. A refusal by Omniscio itself is still `FORBIDDEN`, and every other
failure keeps its existing code, so a plugin written before these codes existed treats an unfamiliar
code as a generic failure. The new `BridgeHostFailureCode` type names the five values; the codes are
raised by the host, so nothing in your manifest changes.

### Added — `cli.endpoints[].preview` and `previewPath`

An endpoint marked `requiresConfirmation` may declare `preview: "two-step"` or `"card"` so the approval card can show what the action will do, written by the plugin. It must also declare `previewPath`, naming another endpoint of the plugin with the same method that is marked `safe`: that read-only endpoint is the only one Omniscio calls before the person approves, and it answers `{ "card": { ... } }`. The manifest validator and the published manifest reference accept the pair and reject a `preview` without a valid `previewPath`. `PluginCliEndpoint` now also types `safe`. See Manifest > Previews on the approval card.

### Changed — the approval card separates what Omniscio writes from what the plugin writes

The card now leads with request facts written by Omniscio (plugin name and id, the exact request Approve runs, who asked, query arguments and body) and puts the plugin's title, `verb`, rows and risk note in a box labelled "From the plugin". `verb` is shown as "Plugin says: ...", no longer as the Approve label, and `risk: "danger"` no longer recolours the button (Omniscio does that for a `DELETE` request). A field cut to its limit shows "… cut, N more characters". See Manifest > Previews on the approval card.

### Added — `details.oneLine`, `details.personal` and `details.marks` on the approval card

The card's `details` fold-out can carry a one-line summary of what the AI will be told, shown above it, and can flag personal data so Omniscio opens the fold-out for the person and highlights the listed names. Omniscio also opens it when it finds an email address in the text. See Manifest > Previews on the approval card.

### Added — `quiet` on an inbox item

`InboxItem.quiet` marks a row that stays in the Inbox and on the plugin's own screen but does not add
to the number on the plugin's sidebar row or appear in that number's popover. A non-boolean value
makes the host drop the whole batch, like any other wrong shape.

### Added — `ctx.inbox.onDismiss` is in the SDK type

The host has delivered a dismissal of a plugin's own inbox row (and its undo) to plugins that subscribe
since the inbox dismiss seam shipped, but the `PluginInbox` type did not declare it, so authors could not
subscribe without a cast. `onDismiss(handler)` and the `InboxDismissal` type are now declared, and
`createTestContext()` returns `dismissInboxItem(itemId, dismissed = true)` to drive a handler in a test.

### Fixed — a `settings[]` entry declares exactly the host's keys

`PluginSettingDefinition` and `validateManifest` accepted `testAction`, a field no Omniscio
code reads, so `amc-plugin validate` passed a manifest whose test button the app silently
ignored; `PluginSettingTestAction` is no longer exported. In the other direction the SDK
stripped `optionsSource`, which the host does read to build the live AI engine list, so a
manifest validated through the SDK lost a field the host honours; it is now typed and kept.
A settings key outside the host's set is stripped rather than refused, exactly as the host's
plain `z.object` strips it, so an existing manifest carrying `testAction` still validates.

### Fixed — `PluginManifest` matches the host manifest schema again

`PluginManifest` was missing two top-level keys Omniscio accepts and still carried three the
host strips. `keybindings` (an array of `{ shortcut, commandId, label }`, at most 20) and
`process` (`{ allowedCommands }`, 1–20 command names) are now typed. `migrations`, `cron` and
`workspace` are gone from the interface: Omniscio's schema has no such keys, so every one of
them was silently discarded at parse time. Cron is a runtime capability
(`ctx.cron.register`), and schema evolution is the host's automatic ADD COLUMN sweep. A manifest
that still declares those blocks keeps validating; only the type stops offering them.

### Fixed — a backend without `sdkVersion` no longer passes `validateManifest`

`sdkVersion` picks the Omniscio worker loader, so a backend without it never starts. `validateManifest`
(and so `validate`, `build`, `package`, `dev`, `install` and `preflight`) now refuses a manifest that
declares a `backend` and no `sdkVersion`, with Omniscio's own message. A UI-only manifest without it is
still accepted by the validator, as Omniscio accepts it.

### Added — `sessionTools` on the manifest

Omniscio gives a plugin's AI sessions no built-in tools (Read, Bash, Write, Edit…) unless the
manifest declares `"sessionTools": true`. The SDK did not know the field, so `validateManifest`
dropped it and accepted a value that was not `true` or `false`. It is now typed on
`PluginManifest`, kept by `validateManifest`, refused when not a boolean, and documented in the
manifest guide and on both session `create()` methods.

### Added — titlebar widgets (`chrome.widget`)

You can now build a widget in the Omniscio titlebar end to end.

- New permission **`chrome.widget`**. It requires an explicit `chrome` alongside it, and `amc-plugin validate` enforces that pairing the way Omniscio does.
- New webview API **`AgentMC.widget`** with `set(spec)` and `clear()`, and the types `WidgetSpec`, `WidgetShape`, `WidgetTone` and `BridgeWidget`. You send data (a shape, up to 8 characters of `value`, up to 16 of `label`, a semantic tone and an icon name) and Omniscio draws it. See [the Widget API](docs/api/widget.md), which also lists the icon names Omniscio accepts.
- New manifest field **`ui.widget.entryPoint`**: the page shown in the 320 x 256 popover when the widget is clicked. It must be a plugin-relative path, with the same rules Omniscio applies. `amc-plugin validate` checks the file exists and that `package` will ship it, and `package` ships it wherever it lives (under `dist/` for a TypeScript project).
- New scaffold: `amc-plugin create my-widget --template widget`.
- New example: `examples/widget-demo`.
- The dev shell has no titlebar, so it has no widget mock; try widgets inside Omniscio.

### Added — reading sessions and projects (`coreRead`)

- New elevated permission **`coreRead`** and the backend namespace **`ctx.core`**: `core.sessions.list/get`, `core.projects.list/get` and `core.messages.list` (capped at 200 messages per call). Types: `CoreSession`, `CoreProject`, `CoreMessage`, `PluginCore`. See [the Core API](docs/api/core.md).
- `createTestContext({ core })` seeds it, and the dev shell serves a small set of sample sessions, projects and messages.
- `PluginContext` gains an optional `core` member, like `rpc` and `host`, so a `PluginContext` double you build yourself keeps compiling. Check for it (`if (!ctx.core) …`) before use.

### Upgrading to CLI 3.2.0 — read this before you bump

`amc-plugin validate`, `preflight` and `publish` now **fail** on a manifest that declares a table
able to hold a runnable command: an instruction column (`type`, `command`, `action`…), an argument
column (`payload`, `payloadJson`, `args`…) and a status column (`status`, `state`…) together. That is
the shape of a "commands" queue a backend drains, and any AI agent session on the person's computer
could write or re-arm its rows. A plugin pinned to an older CLI is not affected until it moves to
3.2.0. When it does, there are two ways forward:

- **Move the commands onto the new command channel** (below), then retire the table or reduce it to
  a job list (`label`, `status`, `error`, times).
- **Or, if the table is genuinely safe**, add `"commandTableWaiver": "<why>"` to it (20–500
  characters). Marketplace review sees the reason. A waiver never covers an `agentWritable` table.

Fuzzier shapes (a prompt with a status, a queue-like table, an agent-writable table with a status)
only warn. The full rule and what it cannot catch are in the CLI reference under "Command tables".

`publish` and `preflight` also now fail on a banned import, such as `child_process`, in the files you
ship. See "Fixed" below.

`validate` also now checks `plugin.icon`. It fails on an icon path that is unsafe, missing, or outside
what `package` ships, and warns on a Lucide icon name. See "Fixed" below.

`validate` (and every command that validates the manifest) now **fails** on an entry point that leaves
your package: a `..` segment, a leading `/` or `\`, a drive letter, a URL scheme, a tab or line break,
or the same thing hidden behind `%2e`, `%2f` or `%5c`. Omniscio already refused to load these
plugins, so nothing that worked stops working. Fix the path to point at a file inside your package.
See "Fixed" below.

Your own tests may also change: `createTestContext` and the dev shell now page `db.query` like
Omniscio (100 rows unless you pass a `limit`), so a test that read more than 100 rows from one query
fails now, as the same code would on Omniscio. See "Changed" below.

### Added — a private command channel between a plugin's panel and its backend

A backend should act only on commands from its own panel or its own code, never on a table row.
`@agent-mc/plugin-sdk/commands` makes that the easy path:

- `createCommandChannel(ctx, { name, commands })` (backend). Each command checks its input before
  it is accepted. Writes run one at a time in arrival order; reads run in parallel up to a cap.
  Each result is handed over once, inputs and results are never logged, and the queue, input size
  and uncollected results are bounded.
- Commands live only in memory. The channel never reads or writes `ctx.storage`: an AI agent session
  on the person's computer can list, read and change a plugin's storage, so a command kept there
  could leak its input or be planted to run. A restart drops the commands still waiting, and their
  panels hear `outcome-unknown`.
- `channel.submit()` runs a command from the plugin's own code (for example an approved CLI action);
  `channel.retireRows()` settles a legacy command table's waiting rows once, without running them.
  It reads every page, warns once when rows will not change, and refuses a `retiredStatus` that is
  itself still-to-run.
- `createCommandClient(name)` (panel) returns typed `CommandError`s that say whether the command
  ran: `host-too-old`, `worker-not-ready`, `refused`, `invalid-input`, `failed` and
  `outcome-unknown`. It never writes a row. A waiting command reports how long the command ahead of
  it has been running (`onPending`), so a stuck queue is visible. The client keeps asking through a
  backend restart for up to a minute.
- The channel needs Omniscio v0.1.92 (`ctx.rpc` / `AgentMC.backend.invoke`): set
  `plugin.minAppVersion` to `"0.1.92"`. On older hosts the panel gets `host-too-old` and writes
  nothing.

See the new "Panel commands" guide.

### Added — `describeForgedRowsAreInert` and `createRpcDouble` in the testing kit

`createRpcDouble()` stands in for Omniscio's panel-to-backend channel: it makes the same JSON round
trip and fails with Omniscio's own messages. `describeForgedRowsAreInert({ describe, it }, options)`
runs each command once through the channel, then forges, edits and re-arms rows of every command
type in every declared table (every row, page by page) and plants each command in `ctx.storage`. It
fires every cron, the start-up hooks, a second round of commands and a restart, and fails on any
extra effect. `createTestContext` takes `rpc` and `host` options.

### Changed — the test double and the dev shell page `db.query` like Omniscio

- `createTestContext`'s `db.query` returns one page of 100 rows when a query gives no `limit`,
  caps `limit` at 10,000 and `offset` at 1,000,000, and truncates both, exactly as Omniscio does. It
  used to return every row, so code that reads only the first page passed its tests. The rule is
  exported as `hostQueryPage`.
- The dev shell's `db.query` pages the same way, so a plugin under development sees the page
  Omniscio will hand it.

### Added — the types Omniscio already had

- `ctx.rpc` (`PluginRpc`) and `AgentMC.backend` (`BridgeBackend`): the panel-to-backend request
  channel, present since Omniscio v0.1.92.
- `ctx.host` (`PluginHost`) and `AgentMC.host` (`BridgeHost`): capability tokens for feature
  detection. The webview half has existed since v0.1.89; the backend half is new on the host side.
- `agentWritable` on storage tables and on settings. On Omniscio builds that carry the plugin-table
  fence, a table only accepts writes from the local control server when it opts in, and a setting
  only changes from outside at once when it opts in. Older builds strip the key.
- All four members are optional, so existing plugins and hand-written test doubles keep compiling.

### Added — `boards.read` is an accepted permission

The host has gated `boards.read` since 2026-08; a manifest declaring it failed `amc-plugin
validate` and preflight. It now passes. The webview `AgentMC.boards` namespace is not typed yet.

### Fixed — `validate` refuses every entry path Omniscio refuses

Every entry point only had to be 1 to 500 characters, so `validate` passed paths such as
`%2e%2e/other-plugin/index.html`, `..<tab>/x.html`, `C:\x.html` and `/etc/x.html`. Omniscio refuses
all of them, so the plugin failed at install instead.

- The SDK now runs Omniscio's own entry-path rule, copied unchanged, on all six path fields:
  `ui.entryPoint`, `ui.overlay.entryPoint`, `ui.settingsPanel.entryPoint`,
  `ui.widget.entryPoint`, `ui.windows.<key>.entryPoint` and `backend.entryPoint`. The error
  messages are Omniscio's.
- A test pins the copy to Omniscio's file and fails when the copy is edited or goes 30 days
  without being checked against Omniscio again.
- A filename with two dots, such as `my..page.html`, is still accepted.

### Added — `ui.settingsPanel`, `ui.widget` and `ui.windows` on the manifest

Omniscio reads all three, but the SDK schema did not list them, so `validate` dropped them unseen
and never checked their paths. They are now typed on `PluginManifest` and validated with Omniscio's
limits: at most 4 windows, keys of lowercase letters, digits and hyphens (up to 40 characters),
titles up to 120 characters, and sizes of 200–10000 px.

### Fixed — new plugins no longer start out wearing the stock puzzle glyph

`plugin.icon` accepts either a Lucide icon **name** (Omniscio draws a generic stock
glyph) or a **path** to an image inside the package (Omniscio draws your logo), and
nothing told the two apart. `amc-plugin create` defaulted to the name `puzzle`, so
16 of the 17 plugins on the live registry (measured 2026-09-21) shipped a stock glyph, several while
carrying a perfectly good logo in their own package.

- `create` now defaults `--icon` to `assets/icon.svg` and writes a neutral
  placeholder SVG there for you to replace. A Lucide name passed with `--icon` is
  left alone.
- `validate` now checks the icon: it warns (exit code unchanged) when `plugin.icon`
  is a Lucide name, and fails when it is a packaged path that is missing from the
  package, is not among the entries `package` ships (so a logo under `images/` fails
  rather than silently disappearing), or is an unsafe path (`..`, a leading `/`, a drive
  letter or a URL scheme). `create` refuses an unsafe `--icon` path, or one the template
  would not ship (use a path under `assets/`), and writes the placeholder only for `.svg` paths.
- The SDK exports a new `classifyPluginIcon()` that returns `lucide-name`,
  `packaged-path`, `url` or `unsafe-path`, so tools can make the same distinction.
- The manifest guide now explains both icon forms and corrects the stated fallback.

### Fixed — the CLI now enforces the documented `child_process` ban, and `publish` is gated on it

The docs have always listed `child_process` (and `node:child_process`) as a banned
import, but the scan never checked for it. Marketplace plugin backends run under Node's
`--permission`, which denies spawning a child process, so a plugin built on it passed review, published,
installed, and then failed every call at runtime.

- `validate` and `build` now flag `child_process` / `node:child_process` in the
  shippable JS, in the CJS, ESM and dynamic-import forms.
- The scan reads `.js`, `.mjs` and `.cjs` files, and a flat plugin's single-file entries
  (for example `backend.entryPoint: "server.js"`), not only folders.
- `build` used to carry its own private copy of the scanner, which had drifted
  from `validate`'s. It now uses the shared one, and all three callers resolve
  the directories to scan through one helper.
- `publish` (and `preflight`) now fail on a banned import. It was only reachable
  by remembering to run `validate` first. With no built output to scan, the check
  warns rather than reporting a clean pass.

## [3.1.0] - 2026-09-22

### Fixed — new plugins no longer start out hidden in Omniscio (2026-09-25)

`amc-plugin create` in CLI 3.0.0 wrote `"sdkVersion": "^3.0.0"` into every new
plugin's manifest. That field is the Omniscio **host's** plugin-SDK contract, not
this package's version, and Omniscio provides contract `2.0.0`. It reads a caret
range as "this major only", so it marked every plugin scaffolded by CLI 3.0.0
incompatible and hid its toolbar button. The cause was the 3.0.0 floor raise
below, which moved the manifest field in step with the npm dependency range: the
npm range was right to move, the manifest field was not.

New plugins now declare a bare `"2.0.0"`, which Omniscio reads as a minimum
("this contract or newer"), so they load on every Omniscio since v0.1.103 and keep
loading as the host contract advances. The seven example manifests and the docs
carried the same caret and are fixed too; the manifest guide now explains the
rule. A new test checks every template and example against a hand-kept copy of
the host's contract.

**If you created a plugin with CLI 3.0.0**, change `sdkVersion` in its
`manifest.json` to `"2.0.0"` and publish a new version. Leave the
`@agent-mc/plugin-sdk` range in `package.json` as it is.

### Added — `plugin.screenshots` and `plugin.links` on the manifest (2026-09-22)

The marketplace detail page renders a screenshot gallery and a Support tab, and the
AMC host validates both fields, but the SDK's `PluginManifest` type and
`validateManifest` ended at `tags`, so no plugin author could discover either.
Measured on the live marketplace on 2026-09-22: 0 of 17 published plugins declared
screenshots or links. Both fields are now on the type and the validator with the
host's exact bounds: `screenshots` is up to 8 `http(s)` URLs of 2048 characters,
`links` is an object of optional `homepage` / `support` / `privacy` / `contact` /
`repository` `http(s)` URLs. A `javascript:`, `data:` or `file:` value fails
validation instead of being silently dropped by the marketplace. The new
`PluginSupportLinks` type is exported for authors who type their manifest.

### Fixed — `amc-plugin package` now ships the plugin's `README.md` (2026-09-22)

The marketplace renders the package's README as the plugin's long description, but
the packager only ever included `dist/` (plus `assets/`) for a TypeScript plugin and
the entry-point folders for a flat one, so a README in the repository never reached
the marketplace. Measured on the live marketplace: 15 of 17 published plugins showed
no README, including three first-party plugins published this month that each carry
one in their repository. The packager (and `amc-plugin install`, which shares the
entry list) now includes the root README under its on-disk name, matched
case-insensitively exactly as the marketplace matches it. Publish a new version to
pick it up.

### Added — a `Listing` preflight check (2026-09-22)

`amc-plugin preflight` and the preflight inside `publish` print one `Listing` line:
`pass` when the README, screenshots and support links are all present, otherwise a
**warning** naming what is missing. It never fails the publish — a plugin with
nothing to show can still ship.

## [3.0.0] - 2026-08-31

**Read this first if you are upgrading from npm: you are on 2.0.0.** Everything
below landed after the 2026-08-11 release and none of it has been on the
registry until now.

**This is a major because `ctx.workspace` write calls changed signature.** If
you call `writeFile`, `writeFiles` or `deleteFile`, you must pass a
compare-and-swap token — see the first section below. Nothing else here is
breaking.

### Fixed — the scaffold SDK floor, before it inverted again (2026-09-03)

`amc-plugin create` scaffolded new plugins against `^2.0.0`. That range was
deliberately wide while 2.x was current, but `^2.0.0` means `>=2.0.0 <3.0.0` —
so the moment this release publishes it *excludes* the current major, and every
plugin scaffolded by the 3.0.0 CLI would resolve to SDK 2.x: no compare-and-swap
write API, and a permission enum that rejects `stt` and `microphone`.

This is the same inversion the 2.0.0 entry below records for `^1.0.0`, caught
one release later. It has to ship *with* the bump rather than after it — the pin
travels inside the published CLI, so a follow-up merge cannot reach the artifact
that already went out. The scaffold floor is now `^3.0.0`; the docs that document
it move with the post-release version sweep.

### Added — the `stt` and `microphone` permissions and a typed `stt` namespace (2026-08-28)

The host ships both, and the SDK's permission enum rejected them, so a manifest
declaring either failed validation against a host that supports it.

- **They are two permissions, not one, because they leak differently.** `stt`
  sends a recording to the configured cloud speech service to be transcribed
  host-side; `microphone` gates raw `getUserMedia` inside a plugin webview. A
  plugin can legitimately want either alone.
- **`AgentMC.stt` is now typed.** Two things are easy to get wrong: an empty
  `text` is a **success** meaning silence, not a failure; and refusals carry a
  machine-readable code rather than only a message.
- **The parity guard could not have caught this drift**, and now says so. It
  compares the SDK against a hand-maintained mirror of the host union, so a
  stale mirror and a stale enum agree with each other. A real cross-import is
  impossible — the host consumes the published SDK, so importing back would be
  circular. Two substitutes ship instead: a provenance marker with a staleness
  budget that fails once the mirror goes unreconciled, and an opt-in live
  comparison against a real host checkout that skips with a logged reason rather
  than silently passing.
- **A diverging mirror now reports named deltas and explicit sizes.** The live
  check previously asserted two `Set`s were equal, and Vitest's truncated-set
  notation (`Set{ 'a', 'b', ...(N) }`) means *remainder* or *total* depending on
  rendered string length. Permission strings sit exactly at that boundary, so
  the same output meant opposite things run to run. On the first real failure two
  readers each derived a different, confident, wrong answer from one line.

  Provenance is recorded honestly: the mirror was reconciled against the host
  **feature branch**, not `origin/master`, because neither permission has landed
  there yet.

### Fixed — `amc-automation publish` hardening (2026-08-26)

All in `@agent-mc/plugin-cli`, from an audit of the automation publish path.

- **A detected possible-secret now blocks the publish** rather than warning past
  it; override with `--allow-secret` when the match is a false positive [F024].
- **`--changelog` text is scanned for secrets too** — it was the one field that
  reached the registry unscanned [F065].
- **The secret scan's depth cap was raised** to cover realistic nesting; deeply
  nested config was silently skipped [F075].
- **`--version` now defaults from the registry** instead of a hardcoded `1.0.0`,
  and a 409 explains itself. The marketplace treats a published version as
  immutable and a *refused* upload still burns one of the five attempts an
  account gets per hour, so a second publish that forgot `--version` re-sent
  `1.0.0` and spent a slot on a guaranteed collision [F025].
- **`AMC_MARKETPLACE_API_URL` must be `https://`** before the CLI sends a bearer
  token to it. Fails closed — an insecure or malformed override throws rather
  than falling back to the default, so a misconfigured environment cannot
  quietly ship the token elsewhere. Carve-out: plain `http://` to
  localhost/loopback, for pointing the CLI at a local emulator [F076].
- **Server error strings are bounded** on the automation API, so a hostile or
  broken response cannot flood the terminal [F064].
- **Dependency advisories:** `brace-expansion` overridden to `>=5.0.9` (ReDoS)
  [RT-F028]; `nanoid` and `postcss` pinned past their advisories, with the
  remaining dev-only residual documented [RT-F029].

### Changed — `ctx.workspace` reconciled with the host again (2026-08-21)

Verified against Agent-Orchestrator `origin/master@e4f85b5edc`. Two host slices landed
*after* the 2026-08-11 parity audit that recorded their absence, so the SDK has been
describing a host that no longer exists. Nothing here went red: every workspace
assertion in this repo compares the SDK against a vendored mirror, so a stale mirror and
a stale type agree with each other.

- **Breaking — the write methods now take a compare-and-swap token.**
  `writeFile(handle, content, expectedMtimeMs)` and `deleteFile(handle, expectedMtimeMs)`
  each gained a required positional argument, and every `writeFiles` batch entry gained a
  required `expectedMtimeMs`. Pass the `mtimeMs` you last read from `stat()` or `glob()`.
  `null` asserts the file **must not exist** — it is not a bypass — and `deleteFile`'s
  token is not nullable, because "must not exist" is meaningless for a delete. A mismatch
  refuses with `That file changed since you last read it. Read it again, then retry.` The
  SDK previously documented, in prose and in a test, that no such concept existed.
- **Added — the exec job path**: `exec`, `execStatus`, `execResults` and `execCancel`,
  taking `ctx.workspace` from 14 methods to 18. `run` is unchanged and still one-shot.
  The two are **not** interchangeable: `run` is bounded (120s ceiling) and may skip the
  confirm dialog for two exact `git status` forms; `exec` starts a job that lives for
  hours, always confirms, and is reaped by an idle watchdog — it dies from silence, never
  from age. Their PATHs point in opposite directions, and `exec`'s start request has no
  `timeoutMs` (the host strips one rather than rejecting it, so the SDK omits the field to
  make it a compile error). `execResults` is a **cursor read** of a JSONL stream; there is
  no whole-artifact fetch.
- **New types**, all exported from the package root: `WorkspaceExecJobState`,
  `WorkspaceExecStartRequest`, `WorkspaceExecStartResult`, `WorkspaceExecJobStatus`,
  `WorkspaceExecPollRequest`, `WorkspaceExecPollResponse`.
- **`WorkspaceExecJobState` has seven members, and `'failed'` is the one to handle.** It means
  the job never ran — most often because the user declined the confirm dialog. You can reach it
  without having raised that dialog: the job methods are not single-flight, so a second `exec`
  for the same command resolves `{ started: false }` carrying the *first* call's `jobId`. An
  exhaustive `switch` that omits it falls through at runtime. (The first cut of this type had
  six members; it is now pinned by a test.)
- **The reserved `encoding` option** is now typed on `writeFile`, `writeFiles` and `deleteFile`,
  matching `readFile` and the host. It is reserved, not functional — v1 is UTF-8 text only and
  the option exists so binary support is additive rather than breaking. `deleteFile` accepts and
  ignores it, since a delete has no bytes.
- **Not added, deliberately: `listBindings` and `requestBinding`.** The dependency spec
  still describes a stored command-binding model with manifest command slots and argument
  templates. The host **deleted** it in favour of the per-call native confirm — there is
  no bindings table, no binding id, no template and no vars on `origin/master`. Mirroring
  it would put a second, competing approval model into the SDK's public types and the
  packaging preflight. The two names are tombstoned in the test suite so a copy-paste
  revival from the spec fails loudly.

### Fixed — `ui.hideSessionsPane` survives the manifest parse (2026-08-21)

Host-real and host-validated, and absent from the SDK's type and schema — so a
full-width manifest round-tripped through the non-strict zod kept `hideProjectPanel` and
**silently lost its sibling**. "Full width" is both booleans together; setting one alone
just hands the pane to the other surface, so a packaged plugin un-full-widthed itself
while a dev-loaded build looked correct.

### Fixed — `ctx.workspace` no longer claims to be unimplemented (2026-08-21)

`PluginContext.workspace` carried "NOT YET IMPLEMENTED BY THE HOST" in its doc comment,
contradicting the `WorkspaceApi` interface directly above it, the permission mirror and
the published docs. The mocks still refuse to fake the namespace — that part was never
about the host.

### Documented — the `host.activeProjectChanged` event channel (2026-08-21)

The host broadcasts on a reserved `host.*` namespace that no SDK page mentioned. There is
exactly **one** channel, not the two an internal spec listed; the second was never built.
It is a notification, not a grant — it fires for projects your plugin has never been
granted access to.

### Added — `ctx.db.upsert`, `ctx.db.count`, `ctx.db.stats` (2026-08-13)

Three methods that existed in the host but were unreachable from a plugin.

- **`db.upsert(collection, conflictColumns, data)`** — an atomic
  `INSERT … ON CONFLICT DO UPDATE` on a UNIQUE column tuple your collection declares
  via `storage.collections[].uniqueIndexes`. This replaces query-then-insert-or-update,
  which is a real race when two AMC instances share one plugin database. The SDK docs
  have referred to this behaviour for a while (it is why `uniqueIndexes` exists); until
  now no SDK-consuming plugin could actually call it.
- **`db.count(collection)`** — a row count. Cheap: an index-only scan, not a table scan,
  and not the `query(collection, {}).length` workaround, which hydrates and
  JSON-deserialises every row just to produce a number.
- **`db.stats()`** — your plugin's storage footprint: per-collection row counts and
  allocated bytes, plus your rows in the shared key-value and secrets tables.

On `db.stats()` accuracy, because a retention policy depends on it: `method: 'dbstat'`
means the byte figures are page-accurate — they count indexes and partially-filled
pages, so they are within roughly +10%/−0% of true allocated storage. `method:
'payload-estimate'` is a degraded fallback that sums row payloads only; it misses every
index and reads roughly 33% low, with an error that scales with your collection's
*schema* rather than its data. **Branch on `method`** rather than trusting `totalBytes`
blindly. Two further caveats: `kvBytes`/`secretsBytes` are always payload-only (those
tables are shared across plugins, so page-level attribution is impossible), and after a
large delete your figure drops before the database file shrinks, because freed pages
return to SQLite's freelist until a VACUUM.

### Changed — `ctx.dataDir` is now YOUR plugin's directory (2026-08-13)

`ctx.dataDir` was AMC's app-wide userData ROOT — the same string for every plugin,
and NOT the root `ctx.fs` is scoped to. It is now `<userData>/plugins/<pluginId>/data`,
your plugin's own sandbox root, which is what the field always claimed to be.

This was a host security fix, not a rename: that value is also the root of the
plugin worker's Node `--permission` filesystem allow-set, so the old wide value
let a backend using raw `node:fs` read and write AMC's shared database — every
other plugin's collections and the encrypted plugin-secrets rows — walking around
the `ctx.fs` sandbox entirely.

What this means for a plugin:

- **`ctx.fs` with relative paths — unaffected.** This is, and remains, the
  recommended way to do file I/O.
- **`ctx.fs.readFile(path.join(ctx.dataDir, 'x.json'))` now WORKS.** It previously
  threw `Path escapes the plugin data directory`, because the joined absolute path
  landed outside the sandbox. It now resolves inside it.
- **A raw `node:fs` write to `join(ctx.dataDir, …)` now lands somewhere else.**
  It used to write to the app-wide root and succeed; it now writes inside your
  sandbox. **The old file is not migrated** — read it from the previous location
  once if you need to carry data over.
- **A raw `node:fs` write anywhere OUTSIDE `ctx.dataDir` now fails** with
  `ERR_ACCESS_DENIED`. Previously anything under the app data root was writable.
- AMC creates `ctx.dataDir` before your `activate()` runs, so it always exists.

Requires the host build carrying this fix; on an older host `ctx.dataDir` keeps
the old app-wide value.

### Added — the `host-capabilities` check for automations (2026-08-12)

`@agent-mc/plugin-cli` now checks that an automation declares the AMC apps it
actually uses, and runs it as part of the standard check pass.

A published automation runs on the **installer's** machine, where Jira may never
have been connected and Supermail may not be set up. AMC's portability model
knew only about dependencies on the *authoring* machine — a local script, a file
on disk — all of which are fatal, and had no vocabulary for a dependency on the
host that the installer could simply go satisfy. So a cross-app listing declared
nothing, published, installed cleanly, and then died partway through its first
run with a raw 400 the installer could not act on.

The check reads what the step prompts actually tell the agent to call and holds
`requiresApps` to it in both directions:

- **under-declared** — an error. Invisible until it breaks on someone else's machine.
- **over-declared** — a warning. Not dangerous alone, but it trains installers to
  ignore the requirements list, which devalues the honest ones.

A cross-app matrix snapshot ships with the CLI so this runs **offline**, before
an upload slot is spent — a third-party author has no access to AMC's internal
route table and previously had no way to know which apps their own prompts
touched. Infrastructure routes are excluded from the inference, since they are
not app requirements.

### Fixed — host parity reconciliation (2026-08-11)

Verified the whole SDK surface against host `origin/master@8722cc3fca`. The
suite was green throughout: every parity assertion compares the SDK against a
vendored mirror, so a stale mirror and a stale enum agreed with each other.

**Breaking — `ctx.workspace` was six methods of fiction.** The SDK declared 17
methods transcribed from a spec the host never implemented. The host ships 14.
Removed `listBindings`, `requestBinding`, `exec`, `execStatus`, `execResults`
and `execCancel` (and the `WorkspaceExecStatus`, `WorkspaceExecResults`,
`WorkspaceBinding`, `WorkspaceBindingResult` types); added `writeFiles`,
`mkdir` and `run`. `writeFile` takes 2 arguments and returns `void`;
`deleteFile` takes 1 — the `expectedMtimeMs` compare-and-swap token never
existed. There is no job model: `run` is blocking and single-shot.

**Breaking — `ctx.recording` could not work as typed.** `start()` takes no
arguments and resolves `{ ok, recordingId } | { ok, error }`, not a handle;
`stop()` takes a bare id string, so passing the old `RecordingHandle` was a
silent no-op. Removed `getShareUrl()` and `delete()` (deliberate
non-capabilities, not missing wiring) and `RecordingHandle`; added `get()`.
`Recording` loses the host-redacted `filename`/`createdAt`/`sizeBytes` and
gains `status`, `sourceType`, `sourceLabel`, `startedAt`, `endedAt`.

**`amc-plugin validate` rejected manifests the host accepts.** Six of the
host's own twelve builtins failed validation. `settings`, `storage`,
`migrations` and `sdkVersion` are no longer required (the host defaults or
omits all four); `cli.endpoints` accepts `PATCH` and no longer requires
`description` or `auth`; `backend.resourceLimits.memoryMb` loses its invented
512 ceiling.

**`amc-plugin validate` passed manifests the host rejects.** Added SQL
identifier validation at all six sites the host enforces it (it is the
injection boundary — the host wraps these names in double quotes without
escaping); made reserved-column matching case-insensitive, so `ID` no longer
reaches a `duplicate column name` crash; added the rule that
`workspace.write`/`workspace.exec` require an explicit `workspace.read`, which
both the host loader and the marketplace publish gate enforce.

**Added.** `cli.endpoints[].requiresConfirmation` — the flag that forces a
human inbox approval before a destructive AI-callable endpoint runs, which had
no SDK type at all. `'dev'` on `PluginSource`.

**Documented as inert.** The `cron` and `workspace` manifest blocks are read by
nothing host-side and are stripped at parse time. Cron is a runtime capability
via `ctx.cron.register`.

**Breaking — three namespaces were on the wrong surface.** `ctx.tts`,
`ctx.sessionHistory` and `ctx.firebase` are webview-only; the host builds no
backend entry for them, so calling one was a `TypeError` at activation rather
than a permission error. They now live on `AgentMC`. Conversely
`AgentMC.recording` never existed at all and is removed — recording stays on
`ctx`, where it is real.

**Breaking — `AgentMC.auth` had six methods; the host has one.** The backend's
`PluginAuth` had been assigned to the webview namespace. Replaced with
`BridgeAuth.getWebAuth()`.

**Breaking — `export.savePDF` is `savePdf`,** takes `html` rather than
`markdown`, and has no `metadata`. The whole namespace also stopped erasing its
return types: `saveFile`/`savePdf` report whether the user cancelled,
`pickFolder` resolves an object rather than a bare path string, and
`verifyFiles` exists for a result that was being thrown away as `void`. Added
`getDefaultFolder`.

**Breaking — `theme.get()` returns a Promise** (it was typed synchronous, so
`theme.get().mode` type-checked and was `undefined`), and its `visualTheme`
field never existed. The real payload is `{ mode, accent, surfaces }`, and it is
a static placeholder host-side.

**Breaking — `InboxItem.timestamp` and `SidebarItem.status` are required.** This
is the quietest failure of the set: the host validates each push against a
schema and, on any failure, logs a warning and drops the WHOLE batch without
throwing. `InboxItem`'s invented `body`/`icon`/`priority`/`actionLabel`/
`actionId` (replaced by the real `subtitle`/`dotColor`) therefore made
`setItems` resolve successfully while nothing reached the inbox. `PluginToast`
gains `'warning'` and `durationMs` and no longer requires `body`. Added
`inbox.postAlert`.

**Added `session.create({ clientRequestId })`** — the durable idempotency key
that prevents a retry minting a second *paid* session. A parity test had been
pinning its absence.

**Fixed three examples** that could never have run: `recording-demo` (drove a
non-existent `AgentMC.recording`, now backend-owned and driven over the event
bus), `auth-demo` (six webview methods that do not exist), and `inbox-demo`
(item fields that made every publish a silent no-op).

**Breaking — four silent runtime bugs.** Each of these compiled and did the
wrong thing:

- `ctx.cron.isRegistered` was typed `boolean` while returning a Promise, so
  `if (ctx.cron.isRegistered(id))` was **always true** — a Promise is never
  falsy. `register`/`unregister` are async too, and `register` *rejects* on an
  invalid cron expression, which nothing awaited.
- `ctx.events.on` returns **nothing** on the backend; it was typed
  `() => void`, so `off()` threw `TypeError: off is not a function`. There is
  no unsubscribe path on that surface at all. Both mocks had been handing back
  a working unsubscribe and two canary tests asserted it — the same
  `ctx.events` failure this repo cites as its cautionary tale, recurring inside
  the guard meant to prevent it. `BridgeEvents` narrows the member, since the
  webview genuinely does return one.
- `SpendWindow` was missing `codingOutOfPocket`. A window's real money is
  `outOfPocket + codingOutOfPocket`, so reporting the first alone
  **under-reported spend**. `SpendEngineLine` gains `outOfPocket`.
- `sidebar.setBadge` accepts `number | string | null`; `null` clears the badge
  and was previously unspellable.

**Documented, not changed:** `ctx.dataDir` is AMC's userData root, not your
plugin's directory, and not the root `ctx.fs` is scoped to — so
`ctx.fs.readFile(path.join(ctx.dataDir, x))` throws.
**Superseded** by the `ctx.dataDir` entry below (2026-08-13) — the host now scopes
this field to your plugin's own directory, and that call resolves.

**`documents` corrections.** The namespace is behind the host's
`plugin-documents-io` unreleased-feature flag, so on a stock build every call
rejects with `This capability is not available.` — nothing said so. The
capability token in the `@doc` URL is already shipped (that URL is a secret
today, not eventually), and `stat()` already re-pins a replaced document.
Host line-number citations throughout `bridge.ts` were replaced with symbol
names; four were already pointing at unrelated code.

### Fixed — scaffold SDK floor (2026-08-11)

- `amc-plugin create` scaffolded new plugins with `sdkVersion: "^1.0.0"` and a
  `@agent-mc/plugin-sdk: "^1.0.0"` devDependency. That range was deliberately
  wide while 1.x was current, but `^1.0.0` means `>=1.0.0 <2.0.0` — so from the
  moment 2.0.0 was published it *excluded* the current major. Every plugin
  scaffolded by the 2.0.0 CLI resolved to SDK 1.0.7 and immediately hit the
  1.0.7-era gaps this release exists to fix: the permission enum rejects `tts`,
  `sessions.readHistory`, `firebase` and `spend`, and a non-strict manifest
  parse silently strips `ui.hideProjectPanel`. The scaffold floor is now
  `^2.0.0`, and the docs that document it were moved in step.

  Note this ships inside `@agent-mc/plugin-cli`, so it does not reach anyone
  until a release is cut. `create` in the published 2.0.0 CLI still scaffolds
  `^1.0.0`.

## [2.0.0] - 2026-08-10

**Read this first if you are upgrading from npm: you are on 1.0.7.** Versions
1.1.0, 1.2.0 and 1.3.0 were each stamped and changelogged in this file but never
published, so the registry's `latest` goes straight from 1.0.7 to 2.0.0. The
1.1.0, 1.2.0 and 1.3.0 sections below are part of *this* upgrade — everything in
them reaches npm for the first time here, including 1.2.0's four new permissions
(`tts`, `sessions.readHistory`, `firebase`, `spend`) and the whole
`amc-automation` binary added in 1.3.0.

**Why this is a major rather than the 1.3.0 the version files carried.** Semver
here is measured against what is on npm, not against the last number committed.
The breaking items below make a previously-compiling plugin stop compiling, and
1.3.0 sits inside `^1.0.7` — so publishing under that number would have upgraded
every consumer into these changes automatically, with no action on their part.
2.0.0 is the number that lets `^1.x` consumers stay where they are.

### Changed — BREAKING

These correct types that described behaviour AMC does not have. Each was a silent wrong answer
before, so the break is the point: code that stops compiling was already not doing what it looked
like it was doing.

- **`ctx.sessions.create()` no longer accepts `projectId`.** AMC has always derived the project
  from the plugin's own virtual project (`__plugin_<id>__`) and never read a caller-supplied one,
  so passing it appeared to target a project and silently did not. *Migration:* delete the option.
  If you need to launch into one of the user's real projects, use
  `AgentMC.session.launchWithDraft({ projectId, draftText })` from a webview.
- **`AgentMC.session.getStatus()` is typed `Promise<{ status, pendingAction }>`**, not
  `Promise<string>` — which is what AMC has always returned. *Migration:* read `.status`. Any
  `const s = await getStatus(id); if (s === 'ended')` was comparing an object to a string and was
  always false; that bug is now a compile error. Our own `sessions-demo` had it, and consequently
  polled forever.
- **`PluginMigrationOperation.type` is now `add_column | add_index | drop_index`.**
  `remove_column` and `remove_index` were SDK-only fictions AMC has never accepted; `drop_index`
  was missing. `column` is now required on every operation (AMC has no `.optional()` on it) and the
  `index` field is gone — an index operation identifies its index by a single column.
- **`amc-plugin validate` now refuses `id`, `created_at` and `updated_at`** as column names, in
  both a collection schema and a migration operation. AMC manages those three itself and rejects
  them at install, so a manifest declaring one passed validation here and then failed to install.

### Added

- **The `workspace.*` permissions and `ctx.workspace` — typed ahead of AMC, and
  deliberately marked as such.** Read, write, and run user-bound test or build
  commands against real project checkouts and worktrees. **AMC does not implement
  this yet** — there is no host `workspace` namespace on any build, so every call
  rejects at runtime. It is typed here so a plugin can be authored and packaged
  against it; `amc-plugin preflight` passing validates shape, not host support.
  Both SDK mocks reject on every `ctx.workspace.*` method rather than faking one,
  so a plugin's unit tests cannot go green against a capability that cannot run.
  See [the Workspace API docs](docs/api/workspace.md).
- **The host's tool-content markers** (`TOOL_CALL_MARKER`, `TOOL_RESULT_MARKER`
  and their regexes) plus a fence-aware `stripToolLines`, so plugins parsing
  session transcripts stop hardcoding `▸` and `←`.
- **`ui.hideProjectPanel`, `ui.sessions`, `ui.overlay` and `storage.uniqueIndexes` now survive
  validation.** All four are real in AMC — `uniqueIndexes` materialises real unique indexes and is
  what makes `collectionUpsert` atomic — but a non-strict parse stripped them from this SDK's
  output, so a packaged plugin could not rely on them.
- **`HistorySession.status` is typed `SessionStatus`** rather than a bare `string`.
- **`SessionStatus`, `SessionPendingAction`, `SessionMessage` and `PluginSuggestedPrompt`** are
  exported. The status unions are deliberately open (`| (string & {})`): they keep autocomplete for
  the known values without going stale — and silently misrouting an exhaustive `switch` — the day
  AMC adds one.
- **`BridgeSessionMessage` and `BridgeSessionStatus`** describe the webview surface, whose message
  body is named `content` where the backend names it `text`. Naming the two shapes separately makes
  mixing them a compile error instead of the `m.text ?? m.content ?? ''` hedge plugins have been
  writing.
- **`BridgeSession.launchWithDraft` accepts `autoSend`**, which AMC reads.
- **`createMockSessionMessage` is exported from `@agent-mc/plugin-sdk/testing`.** The SDK's test
  harness and the dev shell's mock now share one definition of the backend message row instead of
  keeping a copy each. The point is not the lines saved: that surface names the body `text` while
  both webview surfaces name it `content`, so a mock drifting from the host teaches plugin authors
  the wrong field. A plugin author hand-rolling a session mock can use it rather than inventing a
  fourth shape.
- **`AgentMC.documents` and `DocumentHandle`** type the host's file-picker namespace — `open`,
  `list`, `stat`, `append` and `close` — mirrored from AMC `origin/master` `dc0adf22dc` and pinned
  by a compile-time canary, so host drift breaks this build instead of a plugin at runtime.
  Webview-only and permission-free by design: the picker is the consent, and `documents` is
  deliberately absent from `PluginContext` because AMC's backend `ctx` has no such namespace.
  Two shapes mislead on sight and are documented rather than smoothed over — `size` is live when
  the Handle is serialized, so a copy you hold still goes stale (`stat()` before every `append()`),
  and `url` is opaque and must never be parsed, logged, or persisted, since an in-flight host
  change makes it carry a capability token. **No mock ships with it:** both SDK mocks implement
  `PluginContext`, so neither can host a webview namespace without typing a capability a backend
  cannot call — stub it yourself rather than let a fake go green over a dead path. See
  [the Bridge-Only APIs docs](docs/api/index.md#documents).

### Fixed

- **`amc-plugin dev` now launches.** The documented "test a plugin locally" command could not start
  on Windows at all, and the dev shell rendered on no platform — so in practice it had never worked
  for an external developer anywhere. Four defects, fixed together (#47, fixes #46):
  - The CLI resolved Electron and then spawned `electron/cli.js` directly. A `.js` file is not
    executable on Windows, so `spawn()` threw `EFTYPE`; the fallback then tried `npx`, which is
    equally broken there without `shell: true`. It now spawns the platform binary that
    `require('electron')` returns, and reports an actionable error instead of falling back.
  - `packages/dev-shell` is ESM, but `shell-window.ts` used `__dirname`, which is undefined under
    ESM — so `loadFile()` threw before the shell chrome could render, on every OS. It is now derived
    from `import.meta.url`.
  - Electron moved from a `devDependency` of `@agent-mc/plugin-dev-shell` to a `dependency`, and
    the dev shell is now a dependency of `@agent-mc/plugin-cli`. Previously neither installing the
    shell nor installing the CLI brought Electron, and a globally installed CLI cannot see a plugin's
    own `node_modules`, so its advice to install the shell locally pointed somewhere it could never
    look. **Note the tradeoff:** `amc-plugin` now pulls Electron on install, including for
    build-only uses such as `validate`, `package` and `publish`.
  - A fresh clone installed a non-functional Electron, because pnpm 10 blocks dependency build
    scripts by default and Electron's postinstall is what downloads the binary. `pnpm-workspace.yaml`
    now allow-lists it. This governs *this repo's* install only — a consumer on pnpm 10 needs the
    same `onlyBuiltDependencies: [electron]` in their own workspace, or `amc-plugin dev` will report
    Electron as missing.
- **The dev shell's mock session status was frozen.** `getStatus` hardcoded `'running'` and
  `stop()` never changed it, so a plugin polling until its session ended looped forever against
  the dev shell while working correctly against AMC.
- **Two dev-shell sessions created in the same millisecond shared one ID.** The mock built its ID
  from `Date.now()`, so a plugin spawning sessions in a loop saw them silently merge — one status
  and one message history across what should have been separate sessions. It now uses a counter.
- **`ui.entryPoint` and `ui.sidebar` are optional**, as they have always been in AMC, and now carry
  its length bounds (500 / 50 / 50). A manifest declaring only `ui: { hideProjectPanel: true }`
  installed fine and failed `amc-plugin validate` — the parity inversion pointing the wrong way.
- **`ctx.sessions.getMessages()` is typed** as `{ id, role, text, timestamp }` rather than
  `unknown[]`, and documented as the only one of the three message reads that filters nothing.
- **The mocks stopped inventing AMC behaviour.** `getMessages` resolved `[]` on every surface,
  which could never teach an author which field to read; both mocks now replay what they were sent
  in the real shape. The testing harness's `stop()` set the status to `'stopped'`, which is not one
  of the eleven statuses AMC can report.
- **Docs corrected.** `api/sessions.md` documented the `projectId` option, both wrong return types,
  and a `needs_input` status that does not exist. `guide/manifest.md` documented the two fictional
  migration ops and claimed migrations "run in order by version".

### Documented

- **`AgentMC.events.onSessionStatus` is not what its own comment claimed.** It said "sessions your
  plugin launched"; the host broadcasts every session's status change to every subscriber, with no
  ownership filter and no permission gate, so filter on `sessionId` yourself. It also fires **only
  in an overlay window** — the method exists in an in-panel webview because both share a preload,
  but nothing delivers the channel there, so a panel subscription is silently never called.
  `BridgeSessionStatusEvent` is now exported to document the payload; the callback parameter stays
  `unknown` deliberately, because the host validates that payload advisory-only and narrowing it
  would promise a guarantee nothing enforces.
- **Declared `migrations` are never executed by AMC.** They are parsed, validated, retained, and
  read by nothing — there is no migration runner and no path that can drop a plugin column or
  index. What actually evolves a schema is an automatic ADD COLUMN sweep on a version bump. The
  capability is kept and still validates so existing manifests work, but plugin authors had every
  reason to believe it did something.
- **The `ui` block stays optional here though AMC requires it** — a deliberate SDK-is-looser gap, so
  this SDK keeps accepting the backend-only manifests it always has.

**How this was verified.** Every item was checked against the AMC host source
(`Agent-Orchestrator` at `origin/master` 9a95c573fa), reading the actual handlers, Zod schemas and
the host's own locking tests — not against this SDK's mock. That distinction is the lesson behind
this whole changeset: the mock previously implemented `ctx.events` as a real in-memory emitter, so
plugin unit tests passed for months while the production path was dead in both directions. The
vendored values now live in `src/__tests__/fixtures/host-mirror.ts` with per-value
`file:line` citations.

## [1.3.0] - 2026-07-28

### Added

- **`AgentMC.events` — the renderer half of the plugin event bus is now typed.**
  The bus spans both of a plugin's surfaces, but the SDK could only describe the
  backend side, so the UI side was invisible to authors: a plugin panel had no
  documented way to reach its own backend and the workaround was polling a shared
  collection. The new `BridgeEvents` type is exported from the `./browser` entry
  point alongside the other bridge types.

  ```ts
  // In your UI
  window.AgentMC.events.emit('run.start', { id })
  const off = window.AgentMC.events.on('run.progress', (data) => render(data))
  ```

  `BridgeEvents extends PluginEvents` — `emit` and `on` are identical on both
  surfaces, so a channel means the same thing on either side and the shared half
  cannot drift. The UI adds `onSessionStatus`, which the backend has no use for.

  An `emit` fans out to both surfaces and is self-inclusive: the surface that
  emitted also receives, if it subscribed to that channel. It is fire-and-forget
  and returns nothing — a refusal (oversized payload, over-long channel) is
  logged to the plugin's own devtools console, not thrown. Payloads must survive
  JSON, so a `Date` arrives as an ISO string, and channels are scoped to your own
  plugin. See [Events](https://jlstradingco.github.io/amc-plugin-sdk/api/events)
  for the full rules.

- **`amc-automation` — a second binary for publishing AMC automations.** Until
  now the only way to share an automation was to build a recipe inside AMC's UI
  and click Publish; there was no way to validate one, publish from a repo or CI,
  or keep a published automation under version control. The automation catalog
  has been live and empty since it shipped.

  Four commands, mirroring the plugin CLI so anyone who has published a plugin
  already knows it:

  - `amc-automation init <name>` — scaffolds a `.recipe.json` plus a README. The
    template is a working two-step automation, not a stub: a test asserts that
    `init` followed by `validate` reports zero findings.
  - `amc-automation validate` — six groups of local checks (structure, steps,
    portability, secrets, marketplace limits, and an advisory list of fields the
    envelope will not carry). Exits `1` on an error, `0` on advisories only, so it
    drops into CI. `--json` for machine-readable findings.
  - `amc-automation publish` — validates, authenticates, and submits for review.
    `--dry-run`, `--as <user>`, `--version`, `--category`, `--changelog`.
  - `amc-automation status` — the review verdict, scoped to the automation in the
    current directory.

  It ships from `@agent-mc/plugin-cli` rather than a new package, so it shares
  the existing marketplace token, sign-in flow, docs site and release train.

  **Validation is deliberately split.** The share envelope's schema lives in AMC
  and is version-gated; copying it wholesale would recreate exactly the drift that
  stranded four permissions in 1.2.0. So the server holds the authoritative
  verdict (`validate --check`), and the local checks exist to fail the hopeless
  cases before an upload slot is spent.

  Two caveats, because the original framing of this split was too neat. First, the
  local checks are **not** purely advisory: `checkPortability` walks pipeline steps,
  which neither AMC's share gate nor the marketplace validator does, so it can
  refuse a submission the server would have accepted. That is intentional — a
  pipeline step running a local script installs fine and then cannot run, which is
  worse for the importer than a publish the author has to think about — and
  `--skip-validation` remains the way past it. Second, the values that *are*
  mirrored from the server (the id pattern, the version pattern, the categories,
  the step and definition allow-lists, the 200-step and 256 KB caps) do need parity
  guards, and now carry them: each is pinned by a test naming the file it was
  derived from.

  `validate --check` and `status` depend on the marketplace's `validateAutomation`
  and `getMyAutomations` endpoints. Where `validateAutomation` is not deployed,
  `--check` prints a notice and the local result stands; an unreachable server is
  never treated as a validation failure.

- **`amc-automation validate` takes `--version` and `--category`.** `--check`
  used to build its dry-run envelope with a placeholder version, which made the
  server's version-collision verdict meaningless. It now sends the same
  submission `publish` would, so "the marketplace accepts this" is an answer
  about the publish you are actually about to make.

- **`amc-automation publish` takes `--switch-account`,** matching `amc-plugin
  publish`. Both binaries share one token file, so switching here switches both.

- **API reference pages for the four 1.2.0 namespaces.** `tts`,
  `sessions.readHistory`, `firebase` and `spend` were typed, mocked and permitted,
  but every other namespace had a page under `/api/` and these four did not — so
  the headline capabilities of the release were the only ones an author browsing
  the reference could not find. Each page documents the surface, the failure modes
  that are expected rather than exceptional, and how to seed it in
  `createTestContext()`.

### Changed

- **The marketplace API moved off Firebase Cloud Functions.** It now runs inside
  AMC's own backend, mounted at `/marketplace` on the shared `amc-backend`
  service, and the CLI's default base URL points there. Every endpoint kept its
  exact name as a path segment, so nothing about the request or response shape
  changed and no command behaves differently.

  Both front doors read and write the same Firestore, so the previous Cloud
  Functions URL continues to serve while it remains deployed — an older installed
  CLI keeps working, and `AMC_MARKETPLACE_API_URL` still overrides the default for
  a staging or fork deploy.

- **An out-of-date CLI is now told so, instead of failing opaquely.** The
  marketplace can answer `426 Upgrade Required` once the legacy Cloud Functions
  are switched off. Because a published CLI hardcodes its API URL, that response
  is the only way an old install can learn why it stopped working — so it is
  raised as a distinct `MarketplaceUpgradeRequiredError` naming the exact fix
  (`npm i -g @agent-mc/plugin-cli@latest`) rather than a generic HTTP failure that
  looks retryable.

### Fixed

- **A published step no longer carries whatever the author's file happened to
  hold.** The envelope's allow-list stopped at the top level: `steps` and
  `pipelines` were copied VERBATIM, so every field inside a step travelled. The
  guarantee the allow-list exists to make — "anything not named here does not
  travel" — was therefore true of the recipe and false of its steps, which is
  where the author's own content lives. AMC's share path never had the hole; it
  maps every step through a 21-field allow-list first. Reachable by the ordinary
  workflow: copy a recipe out of AMC to edit as a file, and its step ids, local
  project references and engine pins all published. The same allow-list is now
  applied at both levels, and mirrored server-side so it no longer depends on
  every client choosing to honour it.

- **The secret scan covers every field a step publishes.** It named `prompt` and
  `exitMessage` by hand, which missed `approvalGate.message` and
  `supervisor.systemPrompt` — both free text, both shareable, and both scanned by
  AMC's own share-time scanner. A key pasted into either was flagged in the app
  and waved through by the CLI. The scan is now driven off the step allow-list, so
  a field added to the envelope is swept the day it is added, and a local-only
  field is deliberately not swept at all.

- **An entry that is not a step is reported instead of silently dropped.** The
  step collectors skip a `null` or a stray string so a malformed entry cannot
  renumber the steps around it — correct for labelling, but it meant no check ever
  saw them and the envelope then dropped them without a word. The author's
  published automation was missing a step, and nothing anywhere said so.

- **`validate --json` always emits a payload.** When the recipe file was missing,
  unreadable, not JSON, or ambiguous, it exited `1` having printed nothing — so a
  CI step parsing stdout received an empty string and had to special-case "no
  output" to tell a missing recipe from a crashed process. The file problem is now
  a `recipe-file` finding in the same payload shape as everything else.

- **The four namespaces this release adds are now importable by name.** `tts`,
  `sessions.readHistory`, `firebase` and `spend` got typed `ctx` namespaces and
  were re-exported from `src/types/index.ts` — which is INTERNAL. The package
  exposes `.`, `./browser`, `./validators` and `./testing` and nothing else, so
  `SpendReportBreakdown`, `PluginTts`, `HistoryMessage` and the rest could not be
  imported from `@agent-mc/plugin-sdk` at all. The namespaces still worked
  structurally through `PluginContext`, which is exactly why nothing caught it:
  an author could use them but not name them. A guard test now compares the two
  barrels as source text, so the next namespace cannot repeat it.

- **`--version` and `--category` are checked before an upload is spent.** Both
  were passed straight through to the marketplace, which refuses a non-semver
  version or an unknown category with a bare `400`. A refused upload still costs
  one of the five attempts an account gets per hour — the exact waste the local
  checks exist to prevent — and both flags are retyped on every publish, so they
  are where a typo lands. `init` had validated its own `--category` since it
  shipped; `publish` and `validate` trusted the same flag. Neither
  `--skip-validation` nor `--dry-run` bypasses this: a malformed version is not
  advice about your file, it is something the server cannot accept either way.

- **The step checks walk pipelines.** `recipe-steps.ts` was introduced so that
  every check reasoning about steps goes through one collector; `checkSteps` was
  the one that still read `recipe.steps` directly. A step inside a `pipelines`
  array with an empty prompt or no name published clean and then could not run —
  the precise outcome that check exists to prevent, since `pipelines` rides the
  publish envelope's allow-list and is executed like any other step.

- **The secret scan covers everything a publish ships.** It named `description`
  and `runLabel` by hand, leaving `parameters`, `onComplete` and `supervisors` —
  all on the envelope's allow-list, all able to carry an author's string —
  swept by nothing. It is now driven off `SHAREABLE_FIELDS` itself and descends
  into nested objects and arrays, so a field added to the envelope is scanned the
  day it is added. Still warnings only.

- **`validate` honours an explicit `null` token.** The option is typed
  `StoredToken | null`, so `null` means "signed out" — but `??` treated it as
  absent and fell through to the real disk-and-network lookup. `status` already
  had this right; the two now agree.

- **`amc-automation publish` now actually confirms the publishing account.**
  `-y` / `--yes` was declared, documented as "skip the identity confirmation
  prompt", threaded through the options and passed by every test — but never
  read, because no confirmation existed. Every publish went out unconfirmed
  under whatever account the browser happened to be signed into, while the
  plugin CLI has gated that same trap since it shipped. A published automation
  carries the author's name permanently, so this was the more consequential half
  of the pair. It now routes through the plugin CLI's own
  `evaluatePublishAccount` rather than a second copy, so the two binaries cannot
  drift apart again.

- **The local checks now walk `pipelines`.** A recipe holds steps in two places:
  the top-level `steps` array and the named arrays under `pipelines`. Both are
  published — `pipelines` is on the publish envelope's allow-list — but the
  portability and secret checks only ever walked `steps`, and the server does not
  walk pipelines either. So a `script` step or a pasted API key inside a pipeline
  reached the marketplace with no warning from either side. AMC's own share-time
  scanner has always walked both.

- **`validate` catches the marketplace's hard limits before an upload is spent.**
  The automation id is derived from the recipe name and never typed, so the
  server's `400` naming it was baffling. The marketplace requires 2–64
  characters: a one-character name slugged to one character, and the local
  100-character name limit slugged past 64 — both passed `validate` clean and
  were then refused. Step count (200) and definition size (256 KB) are checked
  locally for the same reason.

- **`amc-automation status` and `validate --check` renew the token silently.**
  Both read the stored token directly, so both announced "Not signed in" the
  moment the hour-long ID token lapsed — the same bug 1.2.0 fixed for `whoami`
  and `info`, left behind on the newer surface. The automation API client also
  now renews and retries a credential refused mid-flight, which only the plugin
  client did.

- **`amc-automation status` reports the server's own reason.** Every failure was
  reported as "Could not reach the marketplace. Check your connection", so a
  rejection the server had already explained sent authors off to debug their
  network instead.

- **A permanent `403` no longer re-uploads the package.** The renew-and-retry
  path treated every `401` and `403` as a stale credential, but the marketplace's
  `403` is `FORBIDDEN` — publishing into a namespace another developer owns —
  which no fresh token can change. The retry re-sent the entire request: up to
  50 MB of package bytes for a guaranteed failure, plus a second slot burned
  against the hourly upload limit. `401` still always retries; a `403` earns one
  only if its body says `AUTH_REQUIRED`.

- **`whoami` no longer promises a renewal it cannot guarantee.** A revoked
  session fails at exactly the renewal the message called silent.

- **The dev shell's mock spend report is stamped at the epoch,** matching
  `createTestContext`. A wall-clock timestamp made the two mocks disagree about
  the same host and made a plugin's own snapshot tests non-deterministic.

## [1.2.0]

### Added

- **Four permissions the SDK was missing.** `tts`, `sessions.readHistory`,
  `firebase` and `spend` are all gated by the AMC host and accepted by the
  marketplace validator, but the SDK's enum rejected them — so `amc-plugin
  validate` failed any plugin that declared one, and four shipped host
  capabilities were unbuildable with the public SDK. Among them
  `sessions.readHistory`, which backs AMC's documented "Session history access"
  feature, and `spend`, which AMC's own `daily-spend-report` plugin uses.

  Each also gets a typed `ctx` namespace, since a permission you can declare but
  not call is barely better than one that is rejected:

  - `ctx.tts` — `isAvailable()`, `synthesize(text)`. Metered; the host enforces a
    per-plugin daily cap and `synthesize()` rejects once it is hit.
  - `ctx.sessionHistory` — `requestAccess()`, `listProjects()`, `listSessions()`,
    `getMessages({ sessionId })`. Default-deny and text-only; `getMessages()`
    throws for a session the user never granted.
  - `ctx.firebase` — `listAccounts()`, `listProjects()`,
    `listProjectsForAccount(email)`, `setupStatus()`, `startLogin()`. Lists
    resolve empty rather than rejecting when the Firebase CLI is absent.
  - `ctx.spend` — `getBreakdown()`, returning the host's global spend report.

  Signatures were taken from the host's bridge handlers rather than an idealized
  shape, to avoid repeating the type drift 1.1.0 had to correct.

- `createTestContext()` mocks all four, reproducing the host's real posture —
  `sessionHistory` is default-deny, `tts` rejects with no voice configured, and
  the `firebase` lists resolve empty.

### Fixed

- **The CLI no longer makes you sign in again roughly every hour.** It has stored
  a refresh token since the first sign-in and never used it, so publishing a few
  versions in one afternoon meant several trips through GitHub OAuth. Renewal is
  silent, and every failure (expired, revoked, offline) still falls back to the
  interactive flow.

  Renewal also reaches the read-only commands. `whoami` and `info` read the
  stored token directly, so they announced "Not signed in" the moment the
  hour-long ID token lapsed — the very symptom the refresh exists to end. `info`
  now renews silently before checking marketplace status; `whoami` reports the
  stored identity (a local fact, no network) and says when renewal is pending.
  Neither can trigger a browser.
- **`logout` now clears an expired token instead of ignoring it.** It read
  through the same expiry check, so an expired token made it print "Not signed
  in" and return *without* deleting the file — stranding the long-lived refresh
  token on disk, which silent renewal then turns back into a working credential.
  Signing out has to remove the credential precisely when it looks stale.
- **`publish` no longer rejects the four permissions this release adds.** The
  preflight check kept its own hand-copied permission list, so a manifest
  declaring `tts`, `sessions.readHistory`, `firebase` or `spend` still failed at
  "Unknown permission(s)" and exited 1 — the SDK enum was fixed but the gate one
  layer out was not. That list is now derived from the SDK enum rather than
  restated, which also restores `system` and `chrome`, missing from it since
  before this release.
- **The marketplace token is stored `0600`.** Silent renewal turns the stored
  refresh token into an indefinitely reusable publish credential, so the default
  world-readable mode was no longer acceptable. Existing files are tightened on
  the next write.
- **A rejected token is renewed mid-flight.** Freshness is only checked before a
  command runs, so a long upload, a clock skewed past the 5-minute buffer, or a
  server-side revocation still met a raw `401`. Authenticated calls now renew and
  retry once — never twice, and never for non-auth failures.
- A renewed token's lifetime is floored at the freshness buffer, so a zero or
  negative `expires_in` can no longer mint a token that is expired on arrival.
- `createTestContext().ctx.firebase.startLogin()` now reports `started: false` by
  default (seedable via `firebase.loginStarts`), agreeing with the dev-shell mock
  and with its own `cliInstalled: false` default instead of contradicting both.
- **A fresh clone can build again.** `pnpm-workspace.yaml` carried unanswered
  `pnpm approve-builds` placeholders, which made pnpm 11 abort every install and
  script in the workspace with `ERR_PNPM_IGNORED_BUILDS`. CI never hit it because
  it passes `--ignore-scripts`. Also pins `packageManager`.
- The SDK↔host permission parity mirror claimed a 14-permission host union and
  reasoned that `firebase` was an ungated browser namespace. Both were wrong — the
  host declares 19 and denies the `firebase` namespace without the permission.
  Because the guard compared the SDK enum against that mirror, a wrong mirror and
  a wrong enum agreed and the suite stayed green while the gap above shipped. The
  guard now pins the host union size and requires every permission to have a typed
  namespace.
- Corrected the sign-in URL in the publishing guide (it named a host the CLI does
  not open) and documented all four new permissions, which had no reference entry.

### Compatibility

No breaking changes. Every 1.1.0 plugin builds unchanged; this release only widens
what a manifest may declare.

Note that AMC now enforces the `sdkVersion` field, which was never checked before.
A **bare** version (`"sdkVersion": "1.0.7"`) is read as a **minimum**, not an exact
pin, so existing plugins keep loading as the host SDK version advances. Only a real
range like `^2.0.0` can refuse, and an unparseable value is ignored.

## [1.1.0]

### Changed

- **`PluginDb` query/update types now match the host runtime.** The SDK types
  had drifted from the actual plugin host behavior; they are now aligned so
  what you write in a plugin compiles to exactly what the host executes.
  - `QueryOptions.orderBy` is now an object map, `Record<string, 'asc' | 'desc'>`,
    replacing the previous string-based `order` field. The host has always
    ordered from this object form.
    ```ts
    // Before (SDK type only — never matched the host)
    ctx.db.query('notes', { order: 'createdAt desc' })
    // After (matches the host runtime)
    ctx.db.query('notes', { orderBy: { createdAt: 'desc' } })
    ```
  - `PluginDb.update(...)` now returns `Promise<void>` instead of resolving to
    the updated row. The host update path does not return the row.

  These are compile-time type corrections. Plugins were already running against
  the object-`orderBy` / void-`update` runtime, so no runtime behavior changes —
  but a plugin whose TypeScript relied on the old (incorrect) `order` string or
  on `update` returning a row will need the one-line adjustments above.

### Fixed

- Cleared the two resolved entries from the SDK↔host type-parity guard fixture
  now that both historical deltas (`QueryOptions.orderBy` and `PluginDb.update`)
  are closed.

### Dependencies

- Bumped vulnerable dev/build dependencies (`vitest`, `vite`, `esbuild`) to
  patched versions and pinned scoped `pnpm` overrides so the fixes stay in the
  resolved tree. No changes to the published runtime dependency (`zod`).

### Dev Shell

- Brought `@agent-mc/plugin-dev-shell` onto the shared release train (it was
  lagging at `1.0.0`). Its mock context already implements the aligned
  `orderBy` / `update` types from #33; it now ships them as `1.1.0`.
- Added a `files: ["dist"]` allow-list so `npm publish` ships only the built
  output (matching `plugin-sdk` and `plugin-cli`) instead of the whole package.
  Its `@agent-mc/plugin-sdk` dependency stays at `^1.0.0`, which already
  satisfies `1.1.0`.

## [1.0.7]

- Baseline for this changelog. See the git history for changes prior to 1.1.0.
