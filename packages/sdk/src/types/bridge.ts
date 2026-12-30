import type { PluginHandoffKind } from './manifest.js'
import type { SessionDisplay } from './context.js'
import type { PluginHandoff, PluginOverlayCards, PluginHandoffRefusal, PluginAppCloner, PluginFriction, PluginStorage, PluginDb, PluginSettings, PluginEvents, PluginSidebar, PluginToast, PluginAi, PluginLimits, PluginInbox, PluginTts, PluginSessionHistory, PluginFirebase, PluginSpend, PluginCredits, PluginMarketing, PluginPerformance, PluginUsage, SessionStatus, SessionPendingAction, PluginSessionImage, PluginSubjectIdentifiers, PluginMember, PluginTaskListView, PluginTaskAccessOutcome, PluginSessionControlAccessOutcome, PluginVaultAccessOutcome, PluginCalendarAccessOutcome, PluginTeamChatAccessOutcome, PluginProcessOptions, PluginProcessExecOptions, PluginProcessOutput, PluginProcessExit } from './context.js'

/**
 * Re-exported so a webview author can NAME the types they now receive.
 * `@omniscio/plugin-sdk/browser` maps straight to this file, so a type declared
 * only in `./context.js` is unreachable from a webview — `BridgeSessionStatus`
 * would hand back a `status` whose type could not be written down.
 */
export type { SessionStatus, SessionPendingAction } from './context.js'

export type { PluginTaskListView, PluginTaskAccessOutcome } from './context.js'

export type { PluginSessionControlAccessOutcome } from './context.js'

export type { PluginVaultAccessOutcome } from './context.js'

export type { PluginCalendarAccessOutcome } from './context.js'

export type { PluginTeamChatAccessOutcome } from './context.js'

/**
 * The `err.code` a bridge call rejects with when the computer, the host or the share service
 * refuses it. It is the app's own machine-readable error vocabulary plus `firebase-quota`.
 * Branch on it instead of matching the message, which never carries a path or an OS error name.
 * `NO_PERMISSION` is the operating system saying no (on Windows also a file another program has
 * locked); a host-policy refusal is `FORBIDDEN`. A publish past the person's hosted-video allowance
 * is `firebase-quota`. A workspace-only publish without a workspace (or signed out) is
 * `SHARE_NO_WORKSPACE`. A plugin must still treat an unfamiliar code as a generic failure, since
 * newer hosts may add one.
 */
export type BridgeHostFailureCode =
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PAYMENT_REQUIRED'
  | 'INTERNAL'
  | 'SERVICE_UNAVAILABLE'
  | 'METHOD_NOT_ALLOWED'
  | 'UNPROCESSABLE'
  | 'REQUEST_TIMEOUT'
  | 'PM_BACKEND_ERROR'
  | 'PM_GROUP_REQUIRED'
  | 'OVERRIDE_REQUIRED'
  | 'APPROVAL_REQUIRED'
  | 'SPAWN_QUEUE_FULL'
  | 'TOO_MANY_CONFIRMATIONS'
  | 'RECORDING_CONSENT_REQUIRED'
  | 'GONE'
  | 'MAIN_BUSY'
  | 'AI_REVIEW_SWITCHED_OFF'
  | 'MODEL_RETIRED'
  | 'VIEWER_MODE'
  | 'FEATURE_OFF'
  | 'SHEET_NOT_TRUSTED'
  | 'SHEET_FOLDER_UNCHECKED'
  | 'SHEET_COLUMN_NOT_ALLOWED'
  | 'DOC_NOT_TRUSTED'
  | 'NO_CONNECTED_COMPUTER'
  | 'BAD_GATEWAY'
  | 'UPSTREAM_TIMEOUT'
  | 'DISK_FULL'
  | 'NO_PERMISSION'
  | 'READ_ONLY'
  | 'SHARE_SIGN_IN_REQUIRED'
  | 'SHARE_TOO_LARGE'
  | 'SHARE_NO_WORKSPACE'
  | 'PAYLOAD_TOO_LARGE'
  | 'NOT_IMPLEMENTED'
  | 'REVIEW_ROAD_SUGGESTED'
  | 'OUTCOME_UNKNOWN'
  | 'firebase-quota'

/**
 * What `Omniscio.theme.get()` resolves to.
 *
 * `visualTheme` was declared here and has never existed. The real payload is
 * `{ mode, accent, surfaces }` — and note it is a STATIC PLACEHOLDER host-side:
 * `mode` is always `'dark'`, `accent` a fixed RGB triple, `surfaces` always
 * `{}`. Do not build on it expecting the user's real theme.
 *
 * The real, live theme reaches your page as CSS custom properties on `:root`
 * (`--surface-50` … `--surface-950`, `--accent-rgb` and more), set before your
 * first paint and updated in place when the user changes theme. Style with
 * those — see the Theming guide.
 */
export interface BridgeSettings extends PluginSettings {
  onChange(callback: (changed: Record<string, unknown>) => void): () => void
}

export type BridgeStorage = Omit<PluginStorage, 'lastBackupAt'>

export interface BridgeAppCloner extends PluginAppCloner {
  deleteStudy?(studyId: string): Promise<void>
}

export interface BridgeFriction extends PluginFriction {
}

export interface BridgeThemeValue {
  mode: string
  /** An `r,g,b` triple, e.g. `'139,92,246'`. */
  accent: string
  surfaces: Record<string, unknown>
}

/**
 * What `Omniscio.theme.getFull()` resolves to: the active theme id (a built-in id or
 * `custom:<id>`), the mode painted now, and each mode's values keyed exactly like the
 * `dark` / `light` blocks of a `.theme.json` custom theme file.
 */
export interface BridgeFullTheme {
  id: string
  mode: 'dark' | 'light'
  dark: Record<string, string>
  light: Record<string, string>
}

export interface BridgeTheme {
  /**
   * Returns a PROMISE. This was typed synchronous, so `theme.get().mode` type
   * -checked and was `undefined` at runtime.
   */
  get(): Promise<BridgeThemeValue>
  /**
   * The person's whole active theme, both modes, every custom-theme key the theme paints.
   * Resolves `null` until the app has reported its theme once since it started.
   */
  getFull(): Promise<BridgeFullTheme | null>
  /**
   * Subscribes to `plugin-theme-change` — a channel with NO emitter anywhere in
   * the host, so this callback never fires. Kept because the subscription is
   * real and harmless; do not wait on it.
   */
  onChange(callback: (theme: BridgeThemeValue) => void): () => void
}

/**
 * `Omniscio.ai` — same methods as the backend's `PluginAi`, with one real
 * difference the shared type was hiding.
 *
 * On THIS surface `generateMessage` can resolve `null`: the host's response
 * schema for it is `z.string().nullable()`, so a failed generation comes back
 * as `null` rather than a rejection. Typed as `Promise<string>`, the obvious
 * `(await ai.generateMessage(...)).trim()` was a crash waiting on a bad day.
 *
 * The backend path returns a plain string, which is why this is narrowed here
 * rather than widened for everyone.
 */
export interface BridgeAi
  extends Omit<PluginAi, 'generateMessage' | 'generateTextViaSubscription' | 'completeText'> {
  completeText(request: BridgeTextCompletionRequest): Promise<BridgeTextCompletionResult>
  hasOpenAiKey(): Promise<boolean>
  askOpenAiWebSearch(input: { question: string; model?: string }): Promise<{
    provider: 'openai'
    model: string
    question: string
    answerText: string
    citations: string[]
    checkedAt: string
  }>
  rankRowsByMeaning(request: {
    docKey: string
    query: string
    rows: Array<{ id: string; text: string }>
    limit: number
  }): Promise<
    | {
        ok: true
        results: Array<{ id: string; score: number }>
        considered: number
        embedded: number
        skippedShort: number
        total: number
        incomplete: boolean
      }
    | { ok: false; kind: 'unavailable'; cause: 'off' | 'failed' | 'warming' }
    | { ok: false; kind: 'busy' | 'invalid' | 'refused' }
  >
  /** `null` when generation failed — check before using it. */
  generateMessage(systemPrompt: string, userPrompt: string): Promise<string | null>
  generateTextViaSubscription(
    systemPrompt: string,
    userPrompt: string,
    opts?: { model?: string }
  ): Promise<string | null>
  /**
   * Omniscio's own price for ONE picture, from Image Studio. Free. Needs the
   * `ai.images` permission; panel only (the worker is refused).
   */
  estimateImage(request: BridgeImageRequest): Promise<BridgeImageEstimate | BridgeImageRefusal>
  /**
   * Make ONE picture through Image Studio, paid from the user's Omniscio
   * credit. Omniscio prices it, shows the user its own confirmation and spends
   * only on their yes, inside this plugin's daily picture limit. Needs the
   * `ai.images` permission; panel only (the worker is refused). Check
   * `host.getCapabilities()` for `ai-images` before offering the action.
   */
  generateImage(
    request: BridgeImageRequest,
    opts?: BridgeImageRequestOptions
  ): Promise<BridgeImageResult | BridgeImageRefusal>
  estimateImageSet(
    requests: BridgeImageRequest[],
    opts?: BridgeImageSetOptions
  ): Promise<BridgeImageSetEstimate | BridgeImageRefusal>
  generateImageSet(
    requests: BridgeImageRequest[],
    opts?: BridgeImageSetOptions
  ): Promise<BridgeImageSetResult | BridgeImageRefusal>
  onImageSetItem(callback: (event: BridgeImageSetItemEvent) => void): () => void
  getImageSpend(): Promise<BridgeImageSpend | BridgeImageRefusal>
  /**
   * Get back the pictures already made and paid for under a `requestId`, for 24 hours after
   * each was made. Free: it never prices, asks or charges. Needs the `ai.images` permission;
   * panel only. An unknown, expired or another plugin's id answers `not-found`.
   */
  claimImages(requestId: string): Promise<BridgeImageClaim | BridgeImageRefusal>
  /**
   * Omniscio's own price for enlarging one of this plugin's pictures, or removing its
   * background. Free. Needs the `ai.images` permission; panel only (the worker is refused).
   */
  estimateImagePolish(
    polish: BridgeImagePolish
  ): Promise<BridgeImagePolishEstimate | BridgeImageRefusal>
  /**
   * Enlarge one of this plugin's pictures, or remove its background, through Image Studio.
   * The picture's own pixels are kept — it is transformed, never redrawn. Omniscio prices it,
   * shows the user its own confirmation (unless this plugin is built in) and spends only on
   * their yes, inside this plugin's daily picture limit. Needs the `ai.images` permission;
   * panel only. Only a picture THIS plugin made can be polished; any other answers `not-found`.
   * Pass an optional `{ requestId }` to name the polish: a repeat is refused
   * `duplicate-request`, and `claimImages(requestId)` returns the kept picture for 24 hours.
   */
  polishImage(
    polish: BridgeImagePolish,
    opts?: BridgeImageRequestOptions
  ): Promise<BridgeImageResult | BridgeImageRefusal>
  /**
   * Omniscio's own price for ONE short silent clip. Free. Needs the `ai.clips` permission;
   * panel only (the worker is refused).
   */
  estimateClip(request: BridgeClipRequest): Promise<BridgeClipEstimate | BridgeClipRefusal>
  /**
   * Make ONE short silent clip, paid from the user's Omniscio credit. Omniscio prices it,
   * shows the user its own confirmation (for any plugin that is not built in) and spends only
   * on their yes, inside this plugin's own daily clip limit. Needs the `ai.clips` permission;
   * panel only. Check `host.getCapabilities()` for `ai-clips` before offering the action.
   */
  generateClip(
    request: BridgeClipRequest,
    opts?: BridgeClipRequestOptions
  ): Promise<BridgeClipResult | BridgeClipRefusal>
  /** Follow a clip while it is being made; the return value unsubscribes. */
  onClipProgress(callback: (event: BridgeClipProgressEvent) => void): () => void
  /**
   * Get back the clip already made and paid for under a `requestId`, for 24 hours after it was
   * made. Free: it never prices, asks or charges. Needs the `ai.clips` permission; panel only.
   */
  claimClip(requestId: string): Promise<BridgeClipClaim | BridgeClipRefusal>
  /**
   * List the music sources this person can use, and whether each is ready. Free. Needs the
   * `ai.music` permission; panel only. `credits` is listed too, with the price Omniscio's own
   * credit charges for one track.
   */
  getMusicSources(): Promise<BridgeMusicSources | BridgeMusicRefusal>
  /**
   * Connect a music source's own API key, through Omniscio's own dialog. The key is kept in the
   * app's main process and never reaches this plugin. Free. Needs the `ai.music` permission;
   * panel only, and only from a real click.
   */
  connectMusicKey(request: { source: BridgeMusicSourceId }): Promise<BridgeMusicConnect | BridgeMusicRefusal>
  /**
   * Make ONE music track. A track on the person's own stored key for its source bills that
   * account instead of their credit; a track on `credits` is priced by Omniscio, confirmed by
   * the person and paid from their credit, inside this plugin's own daily music limit. Needs
   * the `ai.music` permission; panel only. Check `getMusicSources` first: a source with no key
   * answers `no-key`.
   */
  generateTrack(
    request: BridgeMusicRequest,
    opts?: BridgeMusicRequestOptions
  ): Promise<BridgeMusicResult | BridgeMusicRefusal>
  /** Follow a track while it is being made; the return value unsubscribes. */
  onTrackProgress(callback: (event: BridgeMusicProgressEvent) => void): () => void
  /**
   * Get back the track already made and paid for under a `requestId`, for 24 hours after it was
   * made, including one the app is still waiting on. Free: it never prices, asks or charges.
   * Needs the `ai.music` permission; panel only.
   */
  claimTrack(requestId: string): Promise<BridgeMusicClaim | BridgeMusicRefusal>
  /**
   * Delete one picture THIS plugin made, from Image Studio's stored library and from the
   * 24-hour copy Omniscio kept of it. Free: it never prices, asks or charges, and a picture
   * already gone counts as done. Needs its own `ai.imageDelete` permission — `ai.images`
   * alone is refused; panel only. Any other id — another plugin's, or one nobody made —
   * answers `not-found`.
   */
  deleteImage(imageId: string): Promise<BridgeImageCleanup | BridgeImageRefusal>
  /**
   * Delete every 24-hour kept picture copy of this plugin. The pictures in Image Studio's
   * stored library, the plugin's paid-once request markers and its kept clips are left alone.
   * Free. Needs its own `ai.imageDelete` permission — `ai.images` alone is refused; panel only.
   */
  clearTemporaryCopies(): Promise<BridgeImageCleanup | BridgeImageRefusal>
  /**
   * Open Settings → Plan & Usage at Buy credit, for a button beside an
   * `insufficient-credit` refusal. Needs the `ai.images` permission; panel
   * only. Resolves with no value; at most once a second, so a burst is harmless.
   */
  openAddCredit(): Promise<void>
  /**
   * Open Settings → Accounts at the AI provider setup, so the person can add a
   * credential. Resolves with no value; rate-limited, so a burst is harmless.
   */
  openSetup(): Promise<void>
}

/** Where a completion's spend lands: real money on an API key, covered by the plan on a subscription. */
export type BridgeAiRoute = 'api-key' | 'subscription'

/** What {@link BridgeAi.availability} answers. */
export interface BridgeAiAvailability {
  route: BridgeAiRoute | 'none'
  /** The host-chosen model id, or `null` when no route answers. */
  model: string | null
  /** List price per million tokens; `null` exactly when `route` is `'none'`. */
  pricing: { inUsdPerMTok: number; outUsdPerMTok: number } | null
  /** `true` on the API-key route (real money), `false` on the subscription route. */
  billed: boolean
  limits: { maxConcurrent: number; maxRowsPerRun: number | null }
}

/** What the host promises about one pinned model's seat. */
export interface BridgeAiSeatPolicy {
  /** The model ids an answer may report: the pin, or the pin with a `-YYYYMMDD` snapshot date. */
  servedAs: string[]
  /** `true`: the vendor may keep prompts under its commercial retention terms. */
  retainsPrompts: true
  serverTools: []
  localAccess: false
  /** Where the retention terms are published. */
  source: string
}

/** What {@link BridgeAi.availability} answers when it is asked about one pinned model. */
export interface BridgeAiStrictAvailability {
  /** `'api-key'` only on a direct Anthropic API key; anything else is `'none'`. */
  route: 'api-key' | 'none'
  model: string
  /** Pass this back as `expectSeat`; `null` when `route` is `'none'`. */
  seatId: string | null
  pricing: { inUsdPerMTok: number; outUsdPerMTok: number } | null
  policy: BridgeAiSeatPolicy | null
}

/** What {@link PluginAi.usage} answers: this plugin's own AI use for the local calendar month. */
export interface BridgeAiUsage {
  /** The local calendar month, `YYYY-MM`. */
  month: string
  /** Every AI call this plugin made this month, on a key or on the person's plan, even one that cost nothing. */
  requests: number
  /** Tokens of calls billed to an API key: exact. A plan-billed call adds none. */
  inputTokens: number
  outputTokens: number
  /** Dollars of key calls (exact) plus an estimate for plan-billed calls. */
  costUsd: number
  /** Where the next call is billed; with no route set up, where most of this month's calls were. */
  billedTo: 'subscription' | 'api-key'
  /** The monthly dollar limit that applies to this plugin, or `null` for none. */
  monthlyCapUsd: number | null
}

/** The one argument {@link BridgeAi.completeText} takes. Extra fields are refused. */
export interface BridgeTextCompletionRequest {
  /** The system prompt, up to 32 KB. */
  system?: string
  /** The user prompt, 1 to 32 KB. */
  prompt: string
  /** 1 to 8192. */
  maxOutputTokens?: number
  thinking?: 'off'
  /** The route you showed the person; a different resolved route is refused `route-changed`. */
  expectRoute?: BridgeAiRoute
  /**
   * Pin a model (1 to 64 characters). A pinned request runs only on a direct Anthropic API key
   * and only for a model the host lists; anything else is refused `model-unavailable` before
   * anything is sent. Without `model` the host chooses.
   */
  model?: string
  /** The `seatId` from `availability({ model })`; a different seat now is refused `seat-changed`. */
  expectSeat?: string
  /** One of your manifest's `aiCostLabels`; recorded on the charge only. */
  costLabel?: string
}

export type BridgeTextCompletionFailureKind =
  | 'no-credential'
  | 'cap'
  | 'usage-limit'
  | 'too-long'
  | 'timed-out'
  | 'busy'
  | 'unavailable'
  | 'route-changed'
  | 'model-unavailable'
  | 'seat-changed'
  | 'label-not-allowed'
  | 'other'

export type BridgeTextCompletionResult =
  | {
      ok: true
      text: string
      route: BridgeAiRoute
      model: string
      inTokens: number
      outTokens: number
      /** `true` when the token counts were estimated rather than reported by the provider. */
      tokensEstimated: boolean
      /** `true` when the answer hit `maxOutputTokens`. */
      truncated: boolean
    }
  | { ok: false; kind: BridgeTextCompletionFailureKind; message: string }

/** What `AgentMC.ai.estimateImage` / `generateImage` take. Extra fields are refused. */
export interface BridgeImageRequest {
  /** What to draw, up to 4,000 characters. */
  subject: string
  /** An Image Studio model id. */
  model: string
  aspectRatio: '1:1' | '4:3' | '3:4' | '16:9' | '9:16'
  style?: string
  imageSize?: '0.5K' | '1K' | '2K' | '4K'
  transparentBackground?: boolean
  /** This picture's OWN references, at most two. */
  referenceImages?: string[]
}

/** What this plugin has spent on pictures today, and its daily limit, from the host's cost ledger. */
export interface BridgeImageLedger {
  /** Spend recorded today for this plugin's pictures. Absent on a host too old to report it. */
  spentTodayUsd?: number
  /** This plugin's daily picture limit, the one the host enforces. Absent on an old host. */
  capUsd?: number
}

export interface BridgeImageRequestOptions {
  requestId?: string
}

/** The whole set's options: its own handle, and the photos every picture in it uses. */
export interface BridgeImageSetOptions {
  /** Your own handle for the set, 1 to 64 letters, digits, `-` or `_`. Comes back on every event. */
  requestId?: string
  /**
   * Photos every picture in the set uses, up to 6, as `data:image/png;base64,...` (or `jpeg` /
   * `webp`) strings, each up to 1,500,000 characters. A picture carries these plus its own
   * references, up to 6 in total. Sent once for the whole set, not once per picture.
   */
  referenceImages?: string[]
}

export interface BridgeImageSetItemEvent {
  requestId: string | null
  index: number
  count: number
  item: BridgeImageResult | BridgeImageRefusal
  costUsd: number
}

export interface BridgeImageSetEstimate extends BridgeImageLedger {
  ok: true
  items: { model: string; priceUsd: number }[]
  priceUsd: number
}

export interface BridgeImageSetResult extends BridgeImageLedger {
  ok: true
  items: (BridgeImageResult | BridgeImageRefusal)[]
  costUsd: number
}

export interface BridgeImageSpend {
  ok: true
  todayUsd: number
  monthUsd: number
  dailyLimitUsd: number
  /** Present only when this plugin holds `ai.clips`: its clip spend today. */
  clipTodayUsd?: number
  /** Present only when this plugin holds `ai.clips`: its clip spend this calendar month. */
  clipMonthUsd?: number
  /** Present only when this plugin holds `ai.clips`: its daily clip limit. */
  clipDailyLimitUsd?: number
}

export interface BridgeImageEstimate extends BridgeImageLedger {
  ok: true
  model: string
  /** What the user's credit would be charged at most, Omniscio's fee included. */
  priceUsd: number
}

export interface BridgeImageResult extends BridgeImageLedger {
  ok: true
  imageId: string
  url?: string
  base64?: string
  model: string
  costUsd: number
}

/** Why a picture was not made. Branch on `code`; `message` is a sentence for the user. */
export interface BridgeImageRefusal {
  ok: false
  code:
    | 'plugin-images-off'
    | 'signed-out'
    | 'plugin-image-daily-cap'
    | 'insufficient-credit'
    | 'declined'
    | 'busy'
    | 'image-service-error'
    | 'duplicate-request'
    | 'not-found'
  message: string
}

export interface BridgeImageClaim {
  ok: true
  items: { index: number; item: BridgeImageResult }[]
}

/**
 * What {@link BridgeAi.polishImage} and {@link BridgeAi.estimateImagePolish} take: exactly one
 * `op`, the picture's own id, and only the option that op allows — `scaleFactor` with
 * `'upscale'`, `provider` with `'remove-background'`. Any other field, or the other op's
 * option, is refused before anything is priced.
 */
export type BridgeImagePolish =
  | { op: 'upscale'; imageId: string; scaleFactor?: 2 | 4 }
  | { op: 'remove-background'; imageId: string; provider?: 'bria' | '851-labs' }

export interface BridgeImagePolishEstimate extends BridgeImageLedger {
  ok: true
  /** The operation being priced: `'upscale'` or `'remove-background'`. */
  op: string
  /** What the user's credit would be charged at most, Omniscio's fee included. */
  priceUsd: number
}

/** What `AgentMC.ai.estimateClip` / `generateClip` take. Extra fields are refused. */
export interface BridgeClipRequest {
  /** What the clip shows, 1 to 2,000 characters. */
  prompt: string
  /** Length in whole seconds, 4 to 8. */
  durationSec: number
  aspectRatio: '1:1' | '16:9' | '4:5'
  /** At most ONE first-frame picture, as a small `data:image/png|jpeg|webp;base64,...` string. */
  referenceImage?: string
}

export interface BridgeClipRequestOptions {
  /** Your own handle, 1 to 64 letters, digits, `-` or `_`. Comes back on every progress event. */
  requestId?: string
}

/** What this plugin has spent on clips today, and its daily clip limit. */
export interface BridgeClipLedger {
  spentTodayUsd?: number
  capUsd?: number
}

export interface BridgeClipEstimate extends BridgeClipLedger {
  ok: true
  model: string
  /** What the user's credit would be charged at most, Omniscio's fee included. */
  priceUsd: number
}

export interface BridgeClip {
  ok: true
  clipId: string
  /** The clip's bytes, a silent H.264 MP4 at most 720p and 12 MB. */
  base64: string
  model: string
  costUsd: number
}

export interface BridgeClipResult extends BridgeClip, BridgeClipLedger {}

/** Why a clip was not made. Branch on `code`; `message` is a sentence for the user. */
export interface BridgeClipRefusal {
  ok: false
  code:
    | 'plugin-images-off'
    | 'signed-out'
    | 'plugin-clip-daily-cap'
    | 'insufficient-credit'
    | 'declined'
    | 'busy'
    | 'clip-service-error'
    | 'duplicate-request'
    | 'not-found'
  message: string
}

export interface BridgeClipClaim {
  ok: true
  clip: BridgeClip
}

export interface BridgeClipProgressEvent {
  /** Your own `requestId`, or `null` when you gave none. */
  requestId: string | null
  state: 'queued' | 'making' | 'made' | 'failed'
  elapsedSec: number
}

/** A music source this person can make a track on. */
export type BridgeMusicSourceId = 'elevenlabs' | 'stability'

/** What `AgentMC.ai.generateTrack` takes. Extra fields are refused. */
export interface BridgeMusicRequest {
  /** Where the track is made: the person's own key for that source, or Omniscio credit. */
  source: BridgeMusicSourceId | 'credits'
  /** What the track should be, 1 to 2,000 characters. */
  prompt: string
  /** Length in whole seconds; 1 to 190 on Stability, 10 to 300 on ElevenLabs. */
  durationSec: number
}

export interface BridgeMusicRequestOptions {
  /** Your own handle, 1 to 64 letters, digits, `-` or `_`. Comes back on every progress event. */
  requestId?: string
  /** The most of your credit one track may cost. A track priced above it is refused. */
  maxPriceUsd?: number
}

/** One music source, and whether this person can use it now. */
export interface BridgeMusicSource {
  id: string
  label: string
  ready: boolean
  /** What one track costs on Omniscio's own credit, on the `credits` source only. */
  priceUsd?: number
}

export interface BridgeMusicSources {
  ok: true
  sources: BridgeMusicSource[]
}

export interface BridgeMusicConnect {
  ok: true
  source: BridgeMusicSourceId
  ready: boolean
}

export interface BridgeMusic {
  ok: true
  trackId: string
  source: string
  /** The track's own content type, such as `audio/mpeg`. */
  mimeType: string
  /** The track's bytes, at most 16 MB. */
  base64: string
  costUsd: number
}

/** What this plugin has spent on music today, and its daily music limit. */
export interface BridgeMusicLedger {
  spentTodayUsd?: number
  capUsd?: number
}

export interface BridgeMusicResult extends BridgeMusic, BridgeMusicLedger {}

/** Why a track was not made. Branch on `code`; `message` is a sentence for the user. */
export interface BridgeMusicRefusal {
  ok: false
  code:
    | 'music-off'
    | 'signed-out'
    | 'no-key'
    | 'declined'
    | 'insufficient-credit'
    | 'plugin-music-daily-cap'
    | 'busy'
    | 'duplicate-request'
    | 'provider-error'
    | 'bad-length'
    | 'bad-price'
    | 'price-changed'
  message: string
}

export interface BridgeMusicClaim {
  ok: true
  track: BridgeMusic
}

export interface BridgeMusicProgressEvent {
  /** Your own `requestId`, or `null` when you gave none. */
  requestId: string | null
  state: 'queued' | 'making' | 'made' | 'failed'
  elapsedSec: number
}

/** What {@link BridgeAi.deleteImage} and {@link BridgeAi.clearTemporaryCopies} answer on success. */
export interface BridgeImageCleanup {
  ok: true
}

export interface BridgeEmojiOffer {
  imageBase64: string
  contentType: string
  suggestedShortcode: string
}

export interface BridgeTeamChatEmojiRefusal {
  ok: false
  code:
    | 'unsupported-type'
    | 'too-large'
    | 'invalid-image'
    | 'invalid-shortcode'
    | 'busy'
    | 'rate-limited'
    | 'team-chat-unavailable'
    | 'not-found'
  message: string
}

export type BridgeEmojiOfferResult =
  | { ok: true; outcome: 'added'; shortcode: string }
  | { ok: true; outcome: 'dismissed' }
  | BridgeTeamChatEmojiRefusal

export interface BridgeCustomEmojiEntry {
  shortcode: string
  imageUrl: string
  animated: boolean
}

export type BridgeCustomEmojiList =
  | { ok: true; workspaceName: string; emoji: BridgeCustomEmojiEntry[] }
  | BridgeTeamChatEmojiRefusal

export interface BridgeCustomEmojiImageRequest {
  shortcode: string
}

export type BridgeCustomEmojiImage =
  | { ok: true; base64: string; contentType: string; animated: boolean }
  | BridgeTeamChatEmojiRefusal

export interface BridgeTeamChat {
  requestAccess(): Promise<PluginTeamChatAccessOutcome>
  offerCustomEmoji(offer: BridgeEmojiOffer): Promise<BridgeEmojiOfferResult>
  listCustomEmoji(): Promise<BridgeCustomEmojiList>
  getCustomEmojiImage(request: BridgeCustomEmojiImageRequest): Promise<BridgeCustomEmojiImage>
}

export interface BridgeReportRequest {
  picture: { type: 'image/png' | 'image/jpeg'; base64: string }
  reason: 'hateful' | 'sexual' | 'violent' | 'harassment' | 'someone-elses-work' | 'other'
  note?: string
}

export type BridgeReportResult =
  | { ok: true }
  | {
      ok: false
      code: 'declined' | 'report-limit' | 'invalid-picture' | 'busy' | 'no-window' | 'unavailable'
      message: string
    }

export interface BridgeReports {
  submit(report: BridgeReportRequest): Promise<BridgeReportResult>
}

/** A flat feedback payload: string, number, boolean or null values only. */
export type BridgeFeedbackPayload = Record<string, string | number | boolean | null>

export type BridgeFeedbackRefusalCode =
  | 'undeclared-type'
  | 'too-large'
  | 'nested'
  | 'declined'
  | 'egress-disabled'
  | 'unavailable'
  | 'rate-limit'

export type BridgeFeedbackResult =
  | { ok: true }
  | { ok: false; code: BridgeFeedbackRefusalCode }

/**
 * `Omniscio.feedback` - send a small, flat, previewed text feedback to the host. Requires the
 * `feedback` permission, which only first-party plugins are granted. Webview only. The host shows
 * the exact payload before anything leaves the computer.
 */
export interface BridgeFeedback {
  submit(request: { typeId: string; payload: BridgeFeedbackPayload }): Promise<BridgeFeedbackResult>
}

export type BridgeInbox = Pick<PluginInbox, 'setItems' | 'postAlert'>

/**
 * `Omniscio.auth` — the webview's auth surface, which is ONE method.
 *
 * This is not `PluginAuth`. Earlier versions assigned the backend's six-method
 * `PluginAuth` here; none of those six exists on the bridge, so every one was a
 * `TypeError`. What the host actually exposes is a Firebase web-auth handoff so
 * a plugin webview can sign into the same identity AMC holds.
 *
 * Requires the `auth` permission. Throws a humanized error when AMC has no
 * cached identity.
 */
export interface BridgeAuth {
  getWebAuth(): Promise<{
    config: {
      apiKey: string
      authDomain: string
      projectId: string
      storageBucket: string
      messagingSenderId: string
      appId: string
    }
    customToken: string
    organizationId: string | null
  }>

  /**
   * A credential scoped to ONE shared service, minted for the person signed in to Omniscio.
   *
   * This is never the person's own Omniscio sign-in: the token is accepted by the one backend that
   * declared that audience and refused by every other. `serviceUrl` is where it is meant to go —
   * check it before you connect, because an address you were not given is an address the token was
   * never minted for.
   *
   * Requires `auth.actAsUser`, and only a first-party plugin may ask.
   */
  getServiceToken(audience: 'tables', force?: boolean): Promise<{
    serviceToken: string
    expiresAtMs: number
    serviceUrl: string
  }>
}

/**
 * One message from `Omniscio.session.getMessages()` — the WEBVIEW shape.
 *
 * The body field is called `content` here, where the backend's
 * `ctx.sessions.getMessages()` calls it `text`. Same underlying row, two field
 * names, depending on which surface you asked from.
 */
export interface BridgeSessionMessage {
  id: string
  /**
   * `'user'` for operator turns, `'assistant'` for agent turns, otherwise the
   * host's raw source. `system` rows are NOT filtered out on this surface.
   */
  role: 'user' | 'assistant' | 'system' | (string & {})
  /** The message body. Raw: tool calls and tool output are NOT stripped here. */
  content: string
  timestamp: string
  /**
   * Pages the assistant turn actually fetched through WebFetch, in fetch order.
   * Each entry carries the url argument and the page title when the tool result
   * carried one, otherwise an empty string. Absent on turns that fetched no page
   * and on non-assistant rows; at most 50 entries, url at most 2048 characters,
   * title at most 300.
   */
  fetchedPages?: Array<{ url: string; title: string }>
}

/** What `Omniscio.session.getStatus()` resolves to — an object, not a bare string. */
export interface BridgeSessionStatus {
  display?: SessionDisplay
  status: SessionStatus
  /** `null` unless the session is waiting on something. */
  pendingAction: SessionPendingAction | null
  /** `true` once auto-recovery has given up on the session. Absent on an older host. */
  recoveryTerminal?: boolean
}

export interface BridgeSession {
  /**
   * Create a session on your plugin's own virtual project.
   *
   * `prompt` is the only option this surface reads. The backend's
   * `ctx.sessions.create` additionally takes `userInitiated`, but the host
   * strips unknown keys here before the handler sees them, so passing it from a
   * webview would silently do nothing — hence its absence.
   *
   * Concurrent calls with an identical prompt are de-duplicated host-side and
   * resolve to the SAME `sessionId` — the in-flight key is the prompt hash
   * (`plugin-bridge/session-handler.ts`, the `coalesceSpawn(key, …)` call keyed on
   * `hashPrompt`).
   *
   * The session has NO built-in tools (Read, Bash, Edit…) unless the manifest
   * declares `sessionTools: true` (see `PluginManifest.sessionTools`).
   */
  create(opts: {
    prompt?: string
    /**
     * The durable idempotency key. Re-sending the SAME id short-circuits to the
     * original `sessionId` instead of minting a SECOND PAID session, which is
     * what a retry-on-timeout or a bridge re-dispatch would otherwise do.
     *
     * The host has accepted this since F026 and the SDK omitted it, so the
     * documented replay protection was literally unreachable through typed SDK
     * code. Omitting it falls back to in-flight-only coalescing by prompt hash,
     * which does not survive a retry after the first call resolves.
     */
    clientRequestId?: string
  }): Promise<{ sessionId: string }>
  /** Resolves the new message id, or `{ resumed: true }` if it woke an idle session. */
  sendMessage(
    sessionId: string,
    opts: {
      text: string
      /**
       * The durable replay key, the same one `create` takes. Re-sending the SAME id
       * short-circuits to the original delivery instead of injecting the operator
       * message a second time, so a retry after a timeout or a bridge re-dispatch
       * cannot post the same message twice.
       *
       * The host has accepted this since F055 and the SDK omitted it, so the
       * documented replay protection was unreachable through typed SDK code.
       * Omitting it keeps the older behaviour: no replay protection.
       */
      clientRequestId?: string
      images?: PluginSessionImage[]
      subject?: PluginSubjectIdentifiers
    }
  ): Promise<{ messageId: string } | { resumed: true }>
  /**
   * The transcript, with still-streaming rows dropped.
   *
   * `system` rows ARE included and the body is raw — tool calls and tool output
   * are not stripped. For a cleaned, user/assistant-only transcript use
   * `Omniscio.sessionHistory.getMessages()` (requires `sessions.readHistory` and a user grant) instead.
   */
  getMessages(sessionId: string): Promise<BridgeSessionMessage[]>
  /**
   * Resolves `{ status, pendingAction }` — an OBJECT.
   *
   * The backend's `ctx.sessions.getStatus` resolves a bare string for the same
   * method name. Comparing this result directly to a string (`status ===
   * 'ended'`) is always false and is a mistake this type now catches at compile
   * time; read `.status` instead.
   */
  getStatus(sessionId: string): Promise<BridgeSessionStatus>
  rename(sessionId: string, name: string): Promise<void>
  stop(sessionId: string): Promise<void>
  /**
   * Permanently erase a hidden background session your plugin created in its own
   * sandbox and never revealed: the host stops it, then deletes the session and
   * every message it stored, at once (not a hidden or archived row). Rejects, and
   * removes nothing, for a session a person can see (`userInitiated` or revealed),
   * one launched into a real project, another plugin's session, one already gone,
   * or one that cannot be stopped. Desktop only: a paired phone cannot call it.
   */
  delete(sessionId: string): Promise<void>
  /**
   * Permanently erase chats your plugin created in its own sandbox, hidden or visible,
   * after the person confirms. Omniscio shows its own dialog naming how many chats and
   * listing their titles; a plugin cannot supply the answer. Resolves once every chat is
   * gone (messages, search entries and attachments included) and rejects if the person
   * cancels, with nothing deleted. Up to 100 ids per call. Refuses the whole call, shows
   * no dialog and deletes nothing when any id is unknown, another plugin's, or a session
   * launched into a real project. All-or-nothing holds up to the confirm, not through the
   * erase: if one erase fails part-way the rejection carries `erasedIds` and `notErasedIds`
   * (string arrays), because an erase cannot be undone; a refusal carries `refusedIds`; a
   * cancel carries none of them. Desktop panels only: no phone, and no `ctx.sessions` version.
   */
  deleteVisible(sessionIds: string[]): Promise<void>
  /**
   * Open a session in a real project with the draft left in its composer, for the
   * person to send. Nothing is sent for you and there is no option to send it: the
   * draft waits until the person presses Send.
   *
   * @deprecated `autoSend` is ignored; Omniscio only leaves the draft in the composer.
   */
  launchWithDraft(opts: {
    projectId: string
    draftText: string
    /** @deprecated Ignored: the draft is left in the composer for the person to send. */
    autoSend?: boolean
  }): Promise<void>
  /**
   * Launch a session on a REAL project (not your plugin's virtual one), from a
   * prompt. Carries the same `clientRequestId` replay protection as
   * {@link create}.
   */
  launchBuild(opts: {
    projectId: string
    prompt: string
    clientRequestId?: string
  }): Promise<{ sessionId: string }>
  /** Re-attach a session your plugin launched but lost track of across a reload. */
  reregisterLaunched(sessionId: string): Promise<void>
  /**
   * Accrued cost of one session, in USD. `costUsd` is `null` when the engine reports no dollar
   * figure (a subscription-billed engine) - never a made-up zero. Matches `sessions.getUsage`.
   */
  getCost(sessionId: string): Promise<{ costUsd: number | null }>
  /**
   * Ask the host to place `draftText` (at most 32,768 characters) in a session, letting the person
   * pick which one. Nothing is sent: the text is put in the chosen composer, above whatever they had
   * already typed. No session id is returned, and the host never reveals a session title.
   *
   * Rejects `too-large`, `no-sessions` or `cancelled`; the last one is also the answer when nobody
   * chooses within five minutes.
   */
  prefillDraft(opts: { draftText: string }): Promise<{ ok: true; opened: true }>
}

export interface BridgeSessionsPane {
  setContext(context: { key: string; label: string } | null): Promise<void>
  /**
   * Open this plugin's own Chat for the open item, beside the pane. When it is already open the
   * quote goes into its composer, above whatever the person had typed; nothing is sent. `quote` is
   * 1-4,000 characters and `page` a positive whole number. Needs `ui.sessions` in the manifest.
   * Watch `chatOpenChanged` on `events.on('sessionsPane.chatOpenChanged', open => ...)`.
   */
  openChat(options?: { quote?: string; page?: number }): Promise<void>
  /** Close this plugin's Chat if it is open. */
  closeChat(): Promise<void>
  /**
   * Save this plugin's chat layout: `beside` keeps the plugin on the left with the chat in a strip
   * on the right, `above` stacks the chat above the plugin. Remembered per plugin across restarts.
   */
  setChatLayout(options: { layout: 'beside' | 'above' }): Promise<{ layout: 'beside' | 'above' }>
  /** This plugin's saved chat layout; `beside` until `setChatLayout` saves one. */
  getChatLayout(): Promise<{ layout: 'beside' | 'above' }>
}

/**
 * Save files and pick folders through the OS dialogs, on `Omniscio.export`.
 *
 * Permission-free: the native dialog IS the consent. But note that `pickFolder`
 * also SEEDS a per-plugin folder grant — `writeFiles`, `verifyFiles` and
 * `openFolder` are restricted to directories the user has picked, so call
 * `pickFolder` first rather than assembling a path yourself.
 *
 * Every method here previously returned `Promise<void>`, which threw away the
 * answer: `saveFile` and `savePdf` tell you whether the user CANCELLED,
 * `pickFolder` returns an object rather than a bare string, and `verifyFiles`
 * exists purely for its result.
 */
export interface BridgeExport {
  /** `type` is optional host-side. Resolves `{ saved: false }` if the user cancels; never says where the file went. */
  saveFile(opts: {
    filename: string
    content: string
    type?: string
  }): Promise<{ saved: boolean }>
  /**
   * NOTE THE CASING — `savePdf`, not `savePDF`. The mis-cased spelling this SDK
   * shipped resolved to nothing on `window.Omniscio`, so it was a `TypeError`.
   *
   * It also takes **`html`**, not `markdown`, and there is no `metadata` — the
   * host renders the HTML you give it. `preferCSSPageSize` and `landscape`
   * control the page setup.
   *
   * `pdfDate` (an ISO 8601 date-time with a zone, such as `2026-12-01T15:30:00Z`) sets the saved
   * PDF's created and modified dates to that moment instead of the time it was printed, so the same
   * page printed twice is the same file. If Omniscio cannot set the dates, the PDF is not saved and
   * the call rejects.
   */
  savePdf(opts: {
    filename: string
    html: string
    preferCSSPageSize?: boolean
    landscape?: boolean
    pdfDate?: string
  }): Promise<{ saved: boolean }>
  /**
   * Show the OS Save window and let the HOST stream one file out of your plugin's data folder to
   * the place the person chose. `name` is a path relative to your data folder.
   *
   * Nothing passes through your panel: the bytes go kernel-to-kernel, so a 3 GB backup takes the
   * same path as a 3 KB text file and there is no size cap. The copy lands atomically — an
   * existing file at the chosen place is never left half-written if the copy fails.
   *
   * Resolves `{ saved: false }` when the person cancels.
   */
  saveDataFile(opts: {
    name: string
    suggestedName?: string
    title?: string
  }): Promise<{ saved: boolean }>
  /**
   * Show the OS Save window and let the HOST stream one file out of a project folder the person
   * granted your plugin, to the place they choose. Needs `workspace.read` and a grant from
   * `workspace.requestAccess`. `projectId`, `worktree` (`null` for the main folder) and `path`
   * name the file exactly as `workspace.readFile` does, and the same refusals apply: a file
   * outside the grant, a secret or a missing file all answer "That file is not available to this
   * plugin."
   *
   * Nothing passes through your panel, so a large video has no size cap. The copy lands
   * atomically: an existing file at the chosen place is never left half-written if it fails.
   *
   * Resolves `{ saved: false }` when the person cancels.
   */
  saveCopy(opts: {
    projectId: string
    worktree: string | null
    path: string
    suggestedName?: string
    title?: string
  }): Promise<{ saved: boolean }>
  /**
   * Show the OS Open window and let the HOST stream the chosen file INTO your plugin's data
   * folder, so you can read it with `fs`. `name` picks the path inside your data folder; leave it
   * out and the file keeps the name it had where it was picked. Nothing passes through your panel
   * and there is no size cap.
   *
   * Resolves `{ opened: true, name }` with the path relative to your data folder, or
   * `{ opened: false }` when the person cancels.
   */
  openDataFile(opts?: {
    name?: string
    title?: string
  }): Promise<{ opened: true; name: string } | { opened: false }>
  /** Resolves an OBJECT, not a bare path string. */
  pickFolder(opts?: {
    defaultPath?: string
    title?: string
  }): Promise<{ selected: true; path: string } | { selected: false }>
  /**
   * 1-256 files. Resolves how many were written.
   *
   * Each file's `encoding` is `'utf8'` (the default: `content` is text) or `'base64'` (`content`
   * is the base64 of the raw bytes, written exactly, so images, PDFs and zips survive). A file
   * over 20,000,000 bytes after decoding, or a `content` that is not strict base64, refuses the
   * WHOLE call and writes nothing.
   */
  writeFiles(opts: {
    directory: string
    files: { name: string; content: string; encoding?: 'utf8' | 'base64' }[]
  }): Promise<{ written: number; directory: string }>
  /**
   * Renders each file's `html` to a PDF and writes it into `directory`, with no dialog: the
   * folder you picked with {@link pickFolder} is the consent. 1-32 files, each `name` ending in
   * `.pdf` and distinct; all of them are checked before any is rendered, so one refused name
   * writes nothing. The files are made one after another; if one fails, the files before it stay
   * written and the message says how many. Each PDF may be up to 20,000,000 bytes. A background
   * worker can make the same call with `ctx.export.writePdfs`, into its own data folder.
   */
  writePdfs(opts: {
    directory: string
    files: {
      name: string
      html: string
      preferCSSPageSize?: boolean
      landscape?: boolean
    }[]
  }): Promise<{ files: { name: string; bytes: number }[] }>
  /** The whole point is the result — `verified`, plus which files were `missing`. */
  verifyFiles(opts: {
    directory: string
    files: string[]
  }): Promise<{ verified: boolean; kickoffContent?: string; missing: string[] }>
  openFolder(opts: { path: string }): Promise<{ opened: true }>
  /** The host's default export folder. */
  getDefaultFolder(): Promise<{ path: string }>
}

export interface BridgeProject {
  /**
   * Rows are `{ id, projectId, name, color }`, plus `folderPath` ONLY when your
   * plugin holds the `sessions` permission — the host withholds the path
   * otherwise, which is why this stays `unknown[]`.
   */
  listAll(): Promise<unknown[]>
  /** The project the user is currently looking at, or `null`. */
  getActive(): Promise<unknown | null>
  findByFolder(folderPath: string): Promise<unknown | null>
  /**
   * `folderPath` must be your plugin's own virtual project
   * (`__plugin_<pluginId>__`) or a child of it — the host refuses anything else.
   */
  create(opts: { name: string; folderPath: string }): Promise<unknown>
  /** Both the options object and `preselectedFolder` are optional host-side. */
  openAddDialog(opts?: { preselectedFolder?: string }): Promise<unknown>
}

export interface BridgeAssets {
  readFile(path: string): Promise<string>
  listFiles(path: string): Promise<string[]>
}

/**
 * The renderer half of your plugin's event bus, on `Omniscio.events`.
 *
 * `emit` and `on` are exactly `PluginEvents`, so one bus spans both of your
 * plugin's surfaces and a channel means the same thing on either side. The host
 * conforms to this deliberately: its renderer bridge declares `emit` as `void`
 * *because* the SDK does. Extending rather than re-declaring is what makes that
 * shared half impossible to drift.
 *
 * How delivery works, and its limits — enforced by the host, not by this type:
 * - An `emit` fans out to BOTH surfaces: your webview subscribers and your
 *   backend worker's `ctx.events.on`. Delivery is self-inclusive, like any
 *   pub/sub — the surface that emitted also receives, if it subscribed to that
 *   channel. Re-emitting from your own handler therefore loops; that is yours to
 *   avoid, the host does not guard it.
 * - `emit` is fire-and-forget. It returns nothing and tells you nothing about
 *   whether anyone was listening, and a failure surfaces only in your devtools
 *   console — not as a thrown error you can catch.
 * - Everything is scoped to your own plugin. You cannot reach, or be reached by,
 *   another plugin's channels.
 * - Payloads must survive JSON: a `Date` arrives as an ISO string, `undefined`
 *   object properties are dropped, and a `Map` or `Set` arrives as `{}`.
 * - A channel name is capped at 200 characters and a payload at 1 MiB. Over
 *   either, the emit fails silently per the previous point.
 * - You may hold at most 200 live subscriptions at once.
 */
/**
 * The payload handed to an {@link BridgeEvents.onSessionStatus} subscriber.
 *
 * Only `sessionId` and `status` are dependable. The host broadcasts this from
 * roughly twenty different producers and validates the payload **advisory-only**
 * — a producer that omits a field logs a warning and the event is forwarded
 * anyway — so every other field is genuinely optional at runtime, whatever a
 * given producer happens to send.
 */
export interface BridgeSessionStatusEvent {
  sessionId: string
  status: SessionStatus
  previousStatus?: SessionStatus
  pendingAction?: SessionPendingAction | null
  /** Seconds the session has been actively working. */
  activeSeconds?: number
  statusChangedAt?: string
  snoozedUntil?: string | null
  recoveryTerminal?: boolean
  lastAgentMessageContent?: string | null
}

export interface BridgeEventSubscription {
  (): void
  readonly ready: Promise<void>
}

export interface BridgeEvents extends Omit<PluginEvents, 'emit' | 'on'> {
  emit(channel: string, data: unknown): Promise<void>
  /**
   * Unlike the backend's `ctx.events.on`, THIS surface really does hand back a
   * working unsubscribe — the preload wraps the host's `events.subscribe` /
   * `events.unsubscribe` pair. Call it to stop listening.
   */
  on(channel: string, handler: (data: unknown) => void): BridgeEventSubscription
  /**
   * Subscribe to session status changes. Call the returned function to stop.
   *
   * ::: Two things this does NOT do :::
   *
   * **It is not scoped to your plugin.** Despite what earlier versions of this
   * comment claimed, the host broadcasts every session's status change to every
   * open subscriber — including sessions belonging to the user and to other
   * plugins. There is no ownership filter and no permission gate on this
   * channel. Filter on `sessionId` yourself against sessions you created.
   *
   * **It only fires in an overlay window.** The host sends this channel solely
   * to plugin overlay windows. The method exists in an in-panel plugin webview
   * because both surfaces share a preload, but nothing delivers the channel
   * there, so a subscription from a panel is silently never called. For a panel,
   * poll `Omniscio.session.getStatus()` instead.
   *
   * The backend's `ctx.sessions.onStatusChange(sessionId, handler)` is NOT the
   * same shape: it takes a session id, is ownership-checked, and hands the
   * handler a bare status string rather than this object.
   *
   * The parameter stays `unknown` on purpose. {@link BridgeSessionStatusEvent}
   * documents the shape the host sends, but the host validates that payload
   * advisory-only — a producer that sends the wrong thing logs a warning and the
   * event is forwarded regardless — so narrowing this to a struct would promise a
   * guarantee no code enforces. Narrow it yourself:
   *
   * ```ts
   * Omniscio.events.onSessionStatus((e) => {
   *   const { sessionId, status } = e as BridgeSessionStatusEvent
   *   if (sessionId !== mySessionId) return
   * })
   * ```
   */
  onSessionStatus(callback: (event: unknown) => void): () => void
}

/**
 * One open Document, minted by {@link BridgeDocuments.open} — the host's own
 * `DocumentHandle` (`plugin-bridge/document-handles.ts`, the `DocumentHandle` interface).
 *
 * A Handle is a capability over exactly ONE file in exactly one mode, and it is
 * everything a plugin gets: the host deliberately does not send the file's path.
 */
export interface DocumentHandle {
  /** 16 CSPRNG bytes as hex — the host validates `/^[0-9a-f]{32}$/`. */
  id: string
  /** The file's base name, for display. Not a path. */
  name: string
  /**
   * The Document's length in bytes, LIVE as of the moment this Handle was
   * serialised — the host re-stats the file every time it hands one over, rather
   * than reporting the length captured when the user picked it
   * (`documents-handler.ts`, `currentLengthOr`). The one exception is a file that
   * can no longer be stat'd — moved or deleted since the pick, which `list()`
   * does not prune — where it falls back to that mint length.
   *
   * It still goes stale in your hands: the number froze when the call resolved,
   * and anything may write to the file afterwards. So never feed a `size` you
   * are holding into {@link BridgeDocuments.append}'s `expectedLength` — call
   * {@link BridgeDocuments.stat} first, every time.
   *
   * Being stale is NOT reliably an error, which is why this matters. The host
   * refuses only when the region you would discard is LARGER than the payload
   * you are writing (`document-append.ts`, the `shorter-than-expected` /
   * `discards-more-than-it-writes` bounds). A slightly stale length —
   * say you appended 50 bytes since, and now write 100 — passes that bound and
   * silently overwrites your own 50 bytes, logging `repairing …` and nothing
   * else. There is no error to catch; only calling `stat` first avoids it.
   */
  size: number
  /** Fixed at mint. A `read` Handle can never be written — `append` refuses it. */
  mode: 'read' | 'readwrite'
  /**
   * An absolute loopback URL for `fetch()` — hand the bytes on to pdf.js or a
   * Blob from there. OPAQUE: never parse it, never log it, never persist it.
   *
   * It is NOT usable as an `<img src>`, an `<iframe src>`, or any other direct
   * element source. The host serves every Document as `application/octet-stream`
   * with `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`,
   * `Cache-Control: no-store`, `Accept-Ranges: none` and a
   * `default-src 'none'; sandbox` CSP (`plugin-server.ts`,
   * `documentResponseHeaders`) — a deliberate choice, since a sniffed content
   * type would be attacker-influenced input. So it only works through
   * `fetch`/XHR.
   *
   * **This string is a SECRET.** The capability token is already shipped, not
   * forthcoming: the URL is
   * `http://127.0.0.1:<port>/plugin/<pluginId>/@doc/<handleId>.<capToken>`, and
   * that trailing token grants read access to the file. Anything that logs it or
   * puts it in a bug report leaks the Document. Its shape is not a contract
   * either, so never parse it.
   */
  url: string
}

/**
 * A file the person chose to have RECALLED, returned by
 * {@link BridgeDocuments.grants} and accepted by {@link BridgeDocuments.reopen}.
 *
 * A grant survives a restart, unlike a {@link DocumentHandle}. It carries the
 * file's base name and never its path.
 */
export interface DocumentGrant {
  /** The opaque id {@link BridgeDocuments.reopen} takes. */
  grantId: string
  /** The file's base name, for display. Not a path. */
  name: string
  /** The mode fixed when the person first picked the file. */
  mode: 'read' | 'readwrite'
  /** When the grant was last used to open the file, ISO-8601. */
  lastOpenedAt: string
}

/**
 * Read and append to files the user explicitly picked, on `Omniscio.documents`.
 *
 * ::: OFF BY DEFAULT — check before you build on this :::
 *
 * The entire namespace sits behind the host's `plugin-documents-io` unreleased
 * -feature flag. `requireDocumentsAccess()` runs before every method (and before
 * the `@doc` HTTP route), so on a stock AMC build EVERY call — including
 * `list()` — rejects with `This capability is not available.` Nothing in the
 * types can tell you that, and it is not a permission error you can fix from the
 * manifest. Confirm the flag is on for your target build first.
 *
 * ::: Both surfaces, and the picker is the consent :::
 *
 * This namespace is on both surfaces — `Omniscio.documents` from a panel and
 * `ctx.documents` from your backend. The methods that open a picker or place a
 * new file need NO manifest permission: `documents` is in the host's
 * `SELF_GATED_NAMESPACES`, because the file picker IS the consent. What a plugin
 * gains is NARROWER than the ungated `fs` reach it already had, not wider — one
 * file, in one fixed mode, per user gesture.
 *
 * Two later groups DO need a permission and take no picker of their own:
 * {@link pageCount} / {@link pageSize} / {@link renderPage} need
 * `documents.pages`, and the `upload*` methods need `documents.uploads`. They
 * work only on a Handle the person already picked.
 *
 * The namespace is a read path, exactly ONE write to a file you were handed
 * ({@link append}), and two ways to place a NEW file the person chooses
 * ({@link saveCopy}, {@link saveCopies}) that never touch the one you opened.
 *
 * Refusals arrive as `documents.<method> [code]: prose`, and the code set is
 * wider than the few named below — `unknown-handle`, `protected-path`,
 * `not-a-file`, `file-too-large`, `too-many-handles`, `too-many-requests`,
 * `could-not-read`, `could-not-open`, `could-not-write`, `nothing-to-append`,
 * `bad-name`, `copy-too-large`, `name-exhausted`.
 */
export interface WordToPdfFinding {
  /** `block` stops the conversion; `warn` reports something the sender should look at. */
  severity: 'block' | 'warn'
  /** A stable machine code, such as `tracked-changes`, `comments` or `header`. */
  code: string
  /** One sentence a person can read, naming what was found. */
  detail: string
}

export interface WordToPdfResult {
  /** True when the document must not be converted until the blocking findings are resolved. */
  blocked: boolean
  findings: WordToPdfFinding[]
  /** The converted PDF as base64, or null when `blocked`. */
  pdf: string | null
}
export interface BridgeDocuments {
  /**
   * Show the OS file picker and mint a Handle for each file the user chose.
   *
   * Resolves `[]` when they CANCEL — not a rejection. So `const [doc] = await
   * open(…)` leaves `doc` as `undefined` on cancel; guard on `doc` before use.
   *
   * `options` is REQUIRED and so is `mode` — unlike `export.pickFolder`, calling
   * `open()` bare fails host validation (`bridge-method-schemas.ts`,
   * `DOCUMENTS_SCHEMAS.open`).
   * Ask for `read` unless you will genuinely write: the mode is frozen into
   * every Handle this call returns and cannot be widened afterwards.
   */
  open(options: {
    mode: 'read' | 'readwrite'
    title?: string
    filters?: { name: string; extensions: string[] }[]
    multiple?: boolean
    /**
     * Ask the host to REMEMBER the picked files so {@link reopen} can mint a
     * Handle for them in a later run without a dialog.
     *
     * The ask never holds up this call: the pick resolves whether or not the
     * person answers, and their answer arrives later as a grant that shows up
     * in {@link grants}. A grant is capped (64 per plugin) and expires after 90
     * unused days.
     */
    remember?: boolean
  }): Promise<DocumentHandle[]>
  /**
   * The Handles this plugin still holds, with freshly re-stat'd sizes.
   *
   * Handles outlive a webview reload, so this is how a panel recovers them after
   * one — no need to re-prompt the user for a file they already picked.
   */
  list(): Promise<DocumentHandle[]>
  /**
   * The Document's CURRENT length — the number to pass as {@link append}'s
   * `expectedLength`.
   *
   * REJECTS on an unknown or closed Handle; it does not resolve `null`.
   */
  stat(handleId: string): Promise<{ length: number }>
  /**
   * Turn a Word document the person already opened into a PDF, and say what in it needs a second
   * look before it goes out for signature.
   *
   * Requires the `documents.convert` permission. The Handle must come from {@link open}, so the
   * plugin can only convert a file the person picked; the source file is never changed.
   *
   * A document with tracked changes or comments is BLOCKED: `blocked` is true, `pdf` is null and
   * the findings name what has to be resolved first. Headers, footers, footnotes, endnotes and
   * text boxes are WARNINGS.
   *
   * A converted PDF comes back as `pdf`, base64-encoded. Calls reject with a `code` on a Handle
   * that is unknown or closed (`bad-handle`), a PDF over the host cap (`pdf-too-large`), or a
   * host without the conversion engine (`conversion-unavailable`).
   */
  wordToPdf(handleId: string): Promise<WordToPdfResult>
  /**
   * Append bytes — the namespace's only write. Resolves the file's new length,
   * re-stat'd from disk, which is exactly the `expectedLength` for your next
   * call.
   *
   * **Always {@link stat} immediately before `append`.** `expectedLength` is a
   * bounded compare-and-swap, NOT a strict one: the host refuses
   * `shorter-than-expected` when the file is shorter than you claim, and
   * `discards-more-than-it-writes` only when rewinding would drop MORE than your
   * payload replaces (`plugin-bridge/document-append.ts`, the two
   * `APPEND_REFUSAL` bounds). Inside that
   * bound it writes at `expectedLength` and overwrites whatever was there, with
   * only a `repairing …` line in the host log — so a slightly stale length loses
   * data silently rather than raising. The bound is deliberate: it is what lets a
   * plugin repair its own torn tail after a crash.
   *
   * **Mind the argument ORDER — `(handleId, base64, options)`.** Both leading
   * arguments are `string`, so transposing them is invisible to TypeScript and
   * no assertion in this SDK can catch it; the host simply rejects the id.
   *
   * `base64` must be standard base64 (NOT url-safe), non-empty, and a multiple
   * of 4 characters long. It is capped at the host's bridge-args budget minus
   * envelope headroom — 32 MiB less 4 KiB, so 33,550,336 characters, roughly
   * 24 MiB of decoded bytes. Chunk anything larger across successive calls.
   *
   * Two refusals worth designing around:
   * - A `read` Handle rejects `read-only-handle`; the mode is fixed at mint
   *   (`document-append.ts`, the `read-only-handle` refusal).
   * - If the file was REPLACED on disk — which an ordinary Save in Preview or
   *   Word does, renaming a new inode over the path — `append` rejects
   *   `not-the-picked-document`. You can usually recover WITHOUT a fresh user
   *   gesture: {@link stat} re-pins the record's identity when it revalidates,
   *   so calling `stat` and retrying the append is the first thing to try. (An
   *   earlier version of this comment said `stat` does not re-pin and that the
   *   re-pin was unshipped; both were wrong.) Fall back to {@link open} only if
   *   `stat` also refuses.
   */
  append(
    handleId: string,
    base64: string,
    options: { expectedLength: number }
  ): Promise<{ length: number }>
  /** Drop the Handle and its capability. The file itself is untouched. */
  close(handleId: string): Promise<void>
  /**
   * The files this plugin may reopen without a dialog, most recently opened
   * first.
   *
   * This is your discovery mechanism, so never persist grant ids of your own: a
   * private copy can go stale against a revoke you cannot see, and you would
   * then offer the person a row guaranteed to fail. Ask the host instead.
   *
   * A grant carries the file's NAME and never its path, exactly like
   * {@link list}. Expired, revoked and never-existing grants are simply absent.
   */
  grants(): Promise<DocumentGrant[]>
  /**
   * Mint a fresh Handle over a remembered file, with no picker.
   *
   * `grantId` is the only argument, and it is the ONLY thing standing where a
   * path is not allowed to be. Rejects for an unknown, revoked or expired
   * grant — the recovery is the same in every case: show the picker
   * ({@link open} with `remember: true`).
   */
  reopen(grantId: string): Promise<DocumentHandle>
  /**
   * Drop one grant, the persisted twin of {@link close}. The file is untouched
   * and the person's Settings list stops offering it.
   *
   * Succeeds whether or not the grant existed.
   */
  forget(grantId: string): Promise<void>
  /**
   * Report where a Team Chat edit copy came from, or `null` for any other Document.
   */
  origin(handleId: string): Promise<{
    kind: 'team-chat'
    senderName: string
    sent: { sentAt: string; sentMessageId: string } | null
    upToDate: boolean
  } | null>
  /**
   * Send the edited Team Chat copy back to the thread as the signed-in person.
   */
  sendToOrigin(
    handleId: string
  ): Promise<{ ok: true; sentAt: string } | { ok: false; error: string }>
  /**
   * Open the sent reply, or the original message when none was sent, in Team Chat.
   */
  openOriginInChat(handleId: string): Promise<{ ok: true } | { ok: false; error: string }>
  /**
   * Save ONE new file wherever the person chooses in a native Save window.
   *
   * The window is opened for this call alone and is the consent: the method takes
   * no path, adds no folder grant and leaves no Handle behind, so the next copy
   * asks again. Answering the window with an existing file REPLACES it — but only
   * once the whole new copy is ready, so a failed write never leaves a half file.
   *
   * Resolves `{ saved: false }` when the person cancels. Otherwise
   * `{ saved: true, names }`, where each name is a bare file name and never a
   * path — the host withholds where anything lives.
   *
   * `name` is a SUGGESTION for the window and must be a plain file name: no
   * folder separator, no `..`, no control characters (checked again by the host).
   * `base64` shares {@link append}'s cap and encoding. Answers `documents.saveCopy
   * [code]: prose` when refused; the codes include `bad-name`, `copy-too-large`,
   * `could-not-write`, `protected-path` and `too-many-requests`.
   */
  saveCopy(options: {
    name: string
    base64: string
    filters?: { name: string; extensions: string[] }[]
  }): Promise<{ saved: false } | { saved: true; names: string[] }>
  /**
   * Save several new files into a folder the person chooses in a native window.
   *
   * NEVER REPLACES anything: each name is reserved with an exclusive create, and a
   * clash gets a number added (`report (2).pdf`). The window is the consent, so no
   * folder grant and no path reach the plugin. A failure part-way removes the
   * copies this call had already written, so the call is whole or absent.
   *
   * Resolves `{ saved: false }` on cancel. The `names` in a successful reply are
   * the names ACTUALLY used, which is how you learn what a clash was renamed to.
   *
   * `files` is capped at 256 entries, and every name must be a plain file name.
   */
  saveCopies(options: {
    files: { name: string; base64: string }[]
    title?: string
  }): Promise<{ saved: false } | { saved: true; names: string[] }>
  /**
   * How many pages a picked PDF has. Requires `documents.pages`.
   *
   * `handleId` is a Handle from {@link open} whose file is a PDF; nothing here
   * takes a path. Refusals resolve `{ ok: false, code, error }` where `code` is
   * one of `pdf-empty`, `pdf-locked`, `pdf-too-large`, `pdf-unreadable` — a
   * locked or empty PDF is an answer, not a thrown error.
   */
  pageCount(handleId: string): Promise<PdfPageAnswer<number>>
  /**
   * One page's size in POINTS (1/72 inch), 1-based. Requires `documents.pages`.
   * An out-of-range page resolves `{ ok: false, code: 'page-out-of-range' }`.
   */
  pageSize(handleId: string, page: number): Promise<PdfPageAnswer<PdfPageSize>>
  /**
   * Draw one page as a PNG picture — a `data:image/png;base64,…` URL. Requires
   * `documents.pages`.
   *
   * `widthPx` is CLAMPED to 120–1600 rather than refused. The host draws it in a
   * hidden, sandboxed window of its own, so you never receive the PDF's bytes
   * and cannot draw a file the person did not pick.
   */
  renderPage(
    handleId: string,
    page: number,
    widthPx: number
  ): Promise<PdfPageAnswer<string>>
  /**
   * Keep a file's bytes on this computer and get back an opaque reference.
   * Requires `documents.uploads`.
   *
   * The host holds the bytes in its own folder and gives you `{ ref,
   * byteLength }` — never a path. `base64` is capped so the decoded file is at
   * most 20 MB (`upload-too-large`), one plugin may hold 500 files at once
   * (`upload-limit-reached`), and a name is required (`upload-name-invalid`).
   * Pass the Handle the bytes came from in `sourceHandleId` and the owning
   * record in `documentId` so the host can drop the file when either goes away.
   */
  uploadSave(input: {
    name: string
    mime: string
    base64: string
    documentId?: string
    sourceHandleId?: string
  }): Promise<PdfPageAnswer<StoredUpload>>
  /**
   * Read a kept file back as base64. Requires `documents.uploads`.
   *
   * Resolves `upload-gone` once the file was removed, and `upload-source-gone`
   * (deleting it) when the document it came from no longer exists.
   */
  uploadOpen(ref: string): Promise<PdfPageAnswer<string>>
  /** Forget one kept file and delete its bytes. Requires `documents.uploads`. */
  uploadRemove(ref: string): Promise<PdfPageAnswer<null>>
  /**
   * Delete every kept file that belongs to one of your documents, and answer how
   * many went. Requires `documents.uploads`. Call this where you delete the
   * document itself.
   */
  uploadRemoveForDocument(documentId: string): Promise<PdfPageAnswer<number>>
  /**
   * Open the OS File or Folder picker and mint an extraction source for the book
   * the person chose. Takes no path: the pick is the consent, and the source
   * lives only for this plugin's backend.
   *
   * The source is NOT a Document: it has no loopback URL, no Handle, and every
   * other `documents.*` method refuses its id. Its only reader is the backend's
   * `ctx.documents.extractBook`. A file over the 500 MiB extraction cap is
   * refused `too-large`; the ordinary Handle cap stays 64 MiB.
   *
   * Resolves `{ ok: false, code: 'cancelled' }` when the person dismisses the
   * picker, and `unsupported` when the pick is not an EPUB or PDF the extractor
   * accepts.
   */
  openExtractionSource(options: {
    purpose: 'extraction'
    kind: 'file' | 'epub-dir'
    path?: string
  }): Promise<
    | { ok: true; sourceId: string; kind: 'file' | 'epub-dir'; expiresAt: string }
    | { ok: false; code: 'too-large' | 'unsupported' | 'unreadable' | 'cancelled' }
  >
}

/** The answer shape of every `documents.*` PDF-page and upload method. */
export type PdfPageAnswer<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; error: string }

/** A page's size in points (1/72 inch). */
export interface PdfPageSize {
  width: number
  height: number
}

/** What {@link BridgeDocuments.uploadSave} keeps on this computer. */
export interface StoredUpload {
  ref: string
  byteLength: number
}

/**
 * Speech to text, on `Omniscio.stt`. Sends a recording to whichever cloud
 * speech service the user configured in AMC, to be transcribed host-side.
 * Requires the `stt` permission.
 *
 * An empty `text` in a successful resolve means the recording was silent.
 * That is a SUCCESS, not an error. A real failure REJECTS with an `Error`
 * carrying a machine-readable `code`: `SERVICE_UNAVAILABLE` when the user has
 * no speech provider set up, `VALIDATION_FAILED` when the audio is empty or
 * over the 10 MB decoded limit, and `RATE_LIMITED` when the daily voice
 * spending cap is hit.
 */
export interface BridgeStt {
  /**
   * `mimeType` is advisory only. The host sniffs the real container from the
   * bytes, so a wrong or missing value does not break transcription.
   */
  transcribe(
    audioBase64: string,
    opts?: { mimeType?: string; language?: string; prompt?: string; model?: string }
  ): Promise<{ text: string }>
  /** False when the user has no speech provider configured. */
  isConfigured(): Promise<boolean>
}

/**
 * The widget vocabulary — the shapes Omniscio can draw, what a widget can MEAN
 * (never a colour), the icon names it can draw and the actions a button can ask
 * for. Generated from the host's own lists, so the SDK cannot offer a value the
 * app rejects.
 */
import type {
  WidgetShape,
  WidgetTone,
  WidgetIconName,
  RichWidgetShape,
  WidgetActionId,
} from '../generated/sdk-facts.js'
export type { WidgetShape, WidgetTone, WidgetIconName, RichWidgetShape, WidgetActionId }

/**
 * A button Omniscio draws under a sidebar widget, at most 3 per widget. The host
 * draws it and runs it through its own action door: a button that changes
 * something or costs money asks the user first, every time unless they tick
 * "Don't ask again for this button".
 */
export interface WidgetButton {
  /** Lowercase letters, digits and hyphens, 1 to 32 characters, unique in the widget. */
  id: string
  /** The button text, 1 to 24 characters. */
  label: string
  /** What the button asks Omniscio to do. */
  action: WidgetActionId
  /** What the action acts on (a place, a quick reply, an automation, a recipe or a project), 1 to 200 characters. */
  target: string
}

/** The fields every widget shape shares. */
export interface WidgetChrome {
  /** Hover text, at most 120 characters. */
  tooltip?: string
  /** The widget's meaning. Defaults to the host's neutral look. */
  tone?: WidgetTone
  /**
   * A Lucide icon NAME from Omniscio's allow-list ({@link WidgetIconName},
   * case-sensitive). Never a URL, data URI or markup. The list is deliberately
   * small so a plugin cannot borrow the app's own account or settings glyphs.
   */
  icon?: WidgetIconName
  /** Buttons drawn under the widget in the sidebar. See {@link WidgetButton}. */
  buttons?: WidgetButton[]
  /**
   * `'popover'` (the default) opens a 320x256 popover on click: your
   * `ui.widget.entryPoint` page if the manifest declares one, otherwise your
   * plugin's own panel. `'none'` makes the widget a pure, non-clickable
   * indicator.
   */
  panel?: 'popover' | 'none'
}

/** The remaining balance behind one split part: dollars left and how long it lasts. */
export interface WidgetSplitBalance {
  /** Dollars remaining, 0 or more. */
  usd: number
  /** Hours the balance lasts, 0 or more, or null when the time is unknown. */
  hoursLeft: number | null
}

/** One part of a split stat's total. Omniscio picks its colour by position and writes the wording. */
export interface WidgetSplitPart {
  /** The vendor or source's name, 1 to 16 characters. */
  label: string
  /** This part's share of the total, 0 to 1. */
  share: number
  /** A short figure, at most 8 characters. */
  value?: string
  /** The remaining balance: an object, null when unavailable, or omitted when not shown. */
  balance?: WidgetSplitBalance | null
}

/** A breakdown of a stat's total, drawn as a split bar and a click-open card. */
export interface WidgetSplit {
  /** The total figure, at most 8 characters. */
  total: string
  /** 1 to 6 parts, in display order. */
  parts: WidgetSplitPart[]
}

/**
 * One of the five compact shapes, drawn in the titlebar and in the sidebar.
 *
 * You supply DATA; Omniscio draws every pixel. There is deliberately no way to
 * pass markup, a colour or an image. The host re-validates the spec and a
 * spec that breaks any bound below is rejected, not truncated.
 */
export interface CompactWidgetSpec extends WidgetChrome {
  /** Which of the five compact host-drawn shapes to render. */
  shape: WidgetShape
  /**
   * The headline text, at most 8 characters. The cap is an anti-phishing
   * control, not a layout one: 8 + 16 characters cannot hold a sentence such as
   * "Session expired, sign in", so a plugin cannot impersonate the app in its
   * own titlebar.
   */
  value?: string
  /** A short caption, at most 16 characters. See `value` for why it is capped. */
  label?: string
  /** 0 to 1, for the `gauge` shape. */
  progress?: number
  /** Up to 32 finite numbers, for the `sparkline` shape. */
  series?: number[]
  /** An optional breakdown of a `stat`'s total; 2 or more parts draw a split bar and open a card. */
  split?: WidgetSplit
}

/** The fields every rich sidebar shape shares. */
export interface RichWidgetChrome extends WidgetChrome {
  /** A heading drawn above the widget in the sidebar, 1 to 24 characters. */
  title?: string
}

/** A short list: 1 to 8 rows, each a label (up to 40 characters) and an optional detail (up to 60). */
export interface ListWidgetSpec extends RichWidgetChrome {
  shape: 'list'
  items: { label: string; detail?: string; tone?: WidgetTone }[]
}

/** A line chart of 2 to 32 finite numbers. */
export interface ChartWidgetSpec extends RichWidgetChrome {
  shape: 'chart'
  series: number[]
}

/** A short note of 1 to 280 characters of plain text. */
export interface NoteWidgetSpec extends RichWidgetChrome {
  shape: 'note'
  text: string
}

/** A progress bar from 0 to 1, with an optional caption (up to 16) and value (up to 8). */
export interface ProgressWidgetSpec extends RichWidgetChrome {
  shape: 'progress'
  progress: number
  label?: string
  value?: string
}

/**
 * A rich shape. The sidebar draws it in full; the titlebar, which has room for
 * only a compact face, draws a compact version of it.
 */
export type RichWidgetSpec = ListWidgetSpec | ChartWidgetSpec | NoteWidgetSpec | ProgressWidgetSpec

/** The data for one widget, passed to {@link BridgeWidget.set}. */
export interface WidgetSpec {
  shape: WidgetShape
  value?: string
  label?: string
  tooltip?: string
  tone?: WidgetTone
  icon?: WidgetIconName
  progress?: number
  series?: number[]
  panel?: 'popover' | 'none'
  /** An optional breakdown of a `stat`'s total; 2 or more parts draw a split bar and open a card. */
  split?: WidgetSplit
}

export type AnyWidgetSpec = WidgetSpec | CompactWidgetSpec | RichWidgetSpec

/**
 * Which of your declared widgets a call is about: the `id` of one entry in the
 * manifest's `ui.widgets`. Leave it out to mean the first declared widget, or
 * your only widget when you declare none.
 */
export interface WidgetSelector {
  widgetId: string
}

/** What your page asks Omniscio to do through {@link BridgeWidget.action}. */
export interface WidgetActionRequest {
  action: WidgetActionId
  /** What the action acts on, 1 to 200 characters. */
  target: string
}

/**
 * What became of an action request. `needs-confirmation` means Omniscio is
 * asking the user in its own dialog; your page is not told their answer.
 */
export type WidgetActionResult =
  | { status: 'ran'; action: WidgetActionId; summary: string }
  | { status: 'needs-confirmation'; confirmation: { action: WidgetActionId; target: string; canRemember: boolean } }
  | {
      status: 'refused'
      reason: 'unknown-widget' | 'unknown-action' | 'rate-limited' | 'busy' | 'bad-target' | 'refused'
      message: string
    }
  | { status: 'expired' }

/**
 * `Omniscio.widget` — your plugin's live widgets, drawn by Omniscio in the
 * titlebar and in the widget sidebar. Backends get `set` and `clear` as
 * `ctx.widget`, never `action`. Requires BOTH the `chrome` and `chrome.widget`
 * permissions.
 *
 * Each `set` REPLACES that widget's previous spec. Calls coalesce to at most one
 * update per 250 ms per widget (the last one wins) and re-sending an identical
 * spec is a no-op, so it is safe to call on every state change.
 */
export interface BridgeWidget {
  set(spec: WidgetSpec): Promise<void>
  set(spec: AnyWidgetSpec, selector?: WidgetSelector): Promise<void>
  /** Remove the widget's data. */
  clear(selector?: WidgetSelector): Promise<void>
  /**
   * Ask Omniscio to do something for the user — the same actions a button can
   * ask for. It goes through Omniscio's action door and is asked of the user
   * every time, except opening a place. Only a page whose widget is in the
   * user's sidebar can ask.
   */
  action(request: WidgetActionRequest): Promise<WidgetActionResult>
}

/**
 * `Omniscio.backend` — the panel half of your plugin's own request channel to its backend:
 * `invoke(method, ...args)` calls the handler your backend registered with
 * `ctx.rpc.handle(method, …)` and resolves its return value.
 *
 * Arguments and the result cross a JSON boundary, and a failure rejects with an `Error` whose
 * message is your handler's own message, or one of the host's when the call never arrived
 * ("Plugin backend is not running", "No backend handler registered for …"). The host appends
 * " (Reference: <requestId>)" when it has a request id. The thrown Error also carries `code`
 * (a {@link BridgeHostFailureCode} when the host classified the failure), `reason` (a finer
 * refusal label for a call that never reached a handler), `requestId`, and, for bulk outcomes,
 * `refusedIds`, `erasedIds` and `notErasedIds`.
 *
 * For commands, prefer `createCommandClient` from `@omniscio/plugin-sdk/commands`, which turns
 * these fields (and, on older hosts, the message text) into typed errors that say whether the
 * command ran.
 *
 * Present from Omniscio v0.1.92; `undefined` on older hosts.
 */
export interface BridgeBackend {
  invoke(method: string, ...args: unknown[]): Promise<unknown>
}

/**
 * `Omniscio.host` — what this Omniscio can do for the plugin: a curated list of capability tokens
 * (`'ai-engine-choice'`, `'plugin-windows'`, …). Absence means no; on the phone relay only the
 * tokens that work there are listed. Present from Omniscio v0.1.89.
 */
export interface BridgeHost {
  getCapabilities(): Promise<string[]>
  intakeLink?(input?: { regenerate?: boolean }): Promise<{
    url: string
    reach: 'this-computer' | 'your-devices' | 'anywhere'
    email: string | null
    emailTakenByYourRoute: boolean
  }>
  /**
   * Ask the host to show the other half of this plugin's own surface: its screen (`'items'`) or
   * its AI sessions (`'sessions'`), for a plugin that draws the switch inside its own webview.
   * The plugin can only move ITSELF, and the host owns the result — it pushes the tab back under
   * the `surfaceTab` command, so render the host's answer rather than assuming this call won.
   * `rail.chatLook` draws your open chat as a panel in your own light or dark look. Send it only
   * when `getCapabilities()` lists `'rail-chat-look'`; an older Omniscio refuses the call.
   */
  setSurfaceTab(input: {
    tab: 'items' | 'sessions'
    sessionId?: string
    rail?: { width: number; top: number; folded?: boolean; chatLook?: 'light' | 'dark' }
  }): Promise<void>
  openSettings?(): Promise<void>
  openMicrophoneSettings?(): Promise<{ opened: boolean; message: string | null }>
  openTraining?(): Promise<void>
  popOut?(): Promise<void>
  listAgentAccess?(): Promise<{
    allowed: Array<{
      sessionId: string
      grantedAt: string
      source: 'picker' | 'panel'
      name: string
      project: string
      status: string
    }>
    candidates: Array<{ sessionId: string; name: string; project: string; status: string }>
  }>
  allowSession?(sessionId: string): Promise<{ ok: true } | { ok: false; code: 'SESSION_NOT_RUNNING' }>
  revokeSession?(sessionId: string): Promise<{ ok: true }>
  /**
   * A stable, opaque string for the signed-in Omniscio account, the same every time that account is
   * active and different for every other account and every other plugin. It carries nothing about
   * the account itself, so use it only as a prefix for browser storage keys. A panel opened under
   * another account is refused, so reload the panel after an account change and read it again.
   */
  accountNamespace?(): Promise<string>
  popOut?(): Promise<void>
  allowSession?(sessionId: string): Promise<{ ok: true } | { ok: false; code: 'SESSION_NOT_RUNNING' }>
  listAgentAccess?(): Promise<{
    allowed: Array<{
      sessionId: string
      grantedAt: string
      source: 'picker' | 'panel'
      name: string
      project: string
      status: string
    }>
    candidates: Array<{ sessionId: string; name: string; project: string; status: string }>
  }>
  revokeSession?(sessionId: string): Promise<{ ok: true }>
}

/** A site's answer to {@link BridgeHttp.uploadFile}, as plain data. */
export interface BridgeHttpResponse {
  ok: boolean
  status: number
  statusText: string
  headers: Record<string, string>
  bodyText: string
}

/** One upload — see {@link BridgeHttp.uploadFile}. */
export interface BridgeUploadFileRequest {
  /** A public `https://` address. No port, no credentials, no localhost or private address. */
  url: string
  /** An absolute path to a file inside a folder the person picked with `export.pickFolder`. */
  filePath: string
  /** Defaults to `POST`. */
  method?: 'POST' | 'PUT'
  /** Your own headers. `Host`, `Content-Length` and other connection headers are dropped. */
  headers?: Record<string, string>
  /** A header name the host fills with the file's size in bytes, such as `file_size`. */
  sizeHeader?: string
}

/**
 * `Omniscio.http`. `fetch` needs the `network` permission. `uploadFile` needs
 * `network.upload`: the host reads the file and streams it to a public https
 * site itself, and never follows a redirect (a 3xx answer comes back as is).
 */
export interface BridgeHttp {
  fetch(
    url: string,
    init?: RequestInit,
  ): Promise<{
    ok: boolean
    status: number
    statusText: string
    headers: Record<string, string>
    text(): Promise<string>
    json(): Promise<unknown>
  }>
  uploadFile(request: BridgeUploadFileRequest): Promise<BridgeHttpResponse>
}

/** One row of the host model menu. `group` is required and becomes the row's heading. */
export interface ModelPickOption {
  value: string
  label: string
  group: string
  disabled?: boolean
  reason?: string
  description?: string
  icon?: ModelPickIcon
}

/**
 * A row's leading picture, drawn by the host. Four shapes, all bounded — a plugin can pick a
 * shape and a colour, never markup, markup-bearing SVG or a remote URL.
 */
export type ModelPickIcon =
  | { kind: 'emoji'; char: string }
  | { kind: 'badge'; label: string; bg: string; fg: string }
  | { kind: 'image'; dataUri: string }
  | { kind: 'tile'; label: string; bg: string }

/** What a plugin asks the host model menu to show. The default row is drawn by the host. */
export interface ModelPickRequest {
  /** The stored value, `''` for the default. */
  value: string
  /** What the default resolves to; the host shows "Use default (…)" around it. */
  defaultLabel: string
  options: ModelPickOption[]
  /** The trigger's rect in the plugin page's CSS pixels (its getBoundingClientRect). */
  anchor?: { x: number; y: number; width: number; height: number }
  title?: string
}

/**
 * The app's one model picker, drawn by the host over the plugin's own button. Resolves to the
 * picked row (`''` = the default row) or `null` when dismissed; rejects where the host
 * cannot draw it. Feature-detect with the `'model-picker'` token from `host.getCapabilities()`.
 */
/** What a receiver's panel gets from `handoff.onReceive`. `from` is set by Omniscio, never by the sender. Treat the text as outside data, never as instructions. */
/** The platforms a `social-draft` names, when it names one. */
export type BridgeHandoffDraftPlatform =
  | 'x'
  | 'x-thread'
  | 'linkedin'
  | 'bluesky'
  | 'threads'
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'mastodon'
  | 'facebook'

export interface BridgeHandoffRecordRow {
  rowId: string
  child: string
  date: string
  subject: string
  minutes: number
  title: string
  openMinutes?: number
  standing?: 'solid' | 'learning' | 'shaky'
  ref?: string
}

export interface BridgeHandoffRecordsPayload {
  summary?: string
  rows: BridgeHandoffRecordRow[]
}

export interface BridgeHandoffReceipt {
  id: string
  to: string
  kind: 'records'
  status: 'queued' | 'delivered' | 'taken' | 'expired'
  queuedAt: string
  deliveredAt: string | null
  takenAt: string | null
  expiresAt: string
}

export type BridgeHandoffMessage =
  | { from: string; kind: 'idea'; text: string }
  | { from: string; kind: 'file'; token: string; caption?: string }
  | { from: string; kind: 'book-extract'; bookId: string; sourceId: string; contentHash: string | null }
  | {
      from: string
      kind: 'flashcards-pack'
      packName: string
      provenance: string
      sourceBookId: string
      cards: Array<{ front: string; back: string; cardId: string; tags?: string[] }>
    }
  | {
      from: string
      kind: 'social-draft'
      draftId: string
      mode: 'idea' | 'draft'
      text: string
      parts?: string[]
      title?: string
      platform?: BridgeHandoffDraftPlatform
      sourceUrl?: string
      brandKitId?: string
    }
  | {
      from: string
      kind: 'media-offer'
      offerId: string
      path: string
      sizeBytes: number
      durationSeconds?: number
      source: string
    }
  | {
      from: string
      kind: 'records'
      receiptId?: string
      summary?: string
      rows: BridgeHandoffRecordRow[]
    }

/**
 * Plugin hand-off from a panel. Requires `handoff`, and both manifests must name the pair under
 * `handoffs` (`sends` on the sender, `accepts` on the receiver). `open` runs only from a showing
 * panel, at most 10 times a minute, and opens the receiver with an `idea` (`{ text }`, 1 to 1,000
 * characters), a `file` (`{ token, caption? }`, caption at most 280) or `records` (`{ summary?,
 * rows }`, 1 to 100 rows keyed by a unique caller-chosen `rowId`, so a re-sent id updates that
 * row). `records` may also carry an optional `summary` of up to 400 characters and, per row,
 * optional `openMinutes` (whole minutes, 0 to 1,440), `standing` (`'solid'`, `'learning'` or
 * `'shaky'`) and `ref` (up to 200 characters). `passFile` takes one PNG (5 MB), GIF (8 MB) or MP4
 * (12 MB) as base64 and returns the token for that one receiver. Every declared pair passes
 * without a prompt; no answer is stored.
 *
 * `queue(to, 'records', payload)` sends a prepared `records` bundle with NO click or showing
 * panel, so a backend worker can call it. It needs the same declaration and permission as a
 * visible send and shares the 10-per-minute limit with `open`; a declared pair passes without a
 * prompt. The bundle waits in Omniscio's own store until the receiver next listens with
 * `onReceive` (a panel or the receiver's backend worker); it lives 30 days, at most 50 bundles
 * wait for one receiver, and it is removed when either plugin is uninstalled. A delivered bundle
 * carries `receiptId`. `ack(receiptId)` is receiver-only: it marks the receipt `taken` with
 * `takenAt` and pushes `onReceipt` to the sender; other callers get `not-found`. `receipt(id)`
 * returns the caller plugin's own receipt (`queued`, `delivered`, `taken` or `expired`);
 * anyone else gets `not-found`. "Delivered" means the receiving panel or backend worker got the
 * bundle, not that the plugin filed it.
 *
 * `revoke(to, what)` is kept for compatibility: no answer is stored to withdraw, and it answers
 * whether the calling plugin is the sender of the declared link.
 */
export interface BridgeHandoff extends PluginHandoff<BridgeHandoffMessage> {
  open(to: string, kind: 'idea', payload: { text: string }): Promise<{ ok: true } | PluginHandoffRefusal>
  open(to: string, kind: 'file', payload: { token: string; caption?: string }): Promise<{ ok: true } | PluginHandoffRefusal>
  open(to: string, kind: 'book-extract', payload: { bookId: string }): Promise<{ ok: true } | PluginHandoffRefusal>
  open(
    to: string,
    kind: 'flashcards-pack',
    payload: {
      packName: string
      provenance: string
      sourceBookId: string
      cards: Array<{ front: string; back: string; cardId: string; tags?: string[] }>
    }
  ): Promise<{ ok: true } | PluginHandoffRefusal>
  open(
    to: string,
    kind: 'social-draft',
    payload: {
      draftId: string
      mode: 'idea' | 'draft'
      text: string
      parts?: string[]
      title?: string
      platform?: BridgeHandoffDraftPlatform
      sourceUrl?: string
      brandKitId?: string
    }
  ): Promise<{ ok: true } | PluginHandoffRefusal>
  open(
    to: string,
    kind: 'media-offer',
    payload: {
      offerId: string
      path: string
      sizeBytes: number
      durationSeconds?: number
      source: string
    }
  ): Promise<{ ok: true } | PluginHandoffRefusal>
  open(
    to: string,
    kind: 'records',
    payload: BridgeHandoffRecordsPayload
  ): Promise<{ ok: true } | PluginHandoffRefusal>
  queue(
    to: string,
    kind: 'records',
    payload: BridgeHandoffRecordsPayload
  ): Promise<{ ok: true; receiptId: string } | PluginHandoffRefusal>
  ack(receiptId: string): Promise<{ ok: true } | PluginHandoffRefusal>
  receipt(id: string): Promise<{ ok: true; receipt: BridgeHandoffReceipt } | PluginHandoffRefusal>
  passFile(to: string, base64: string): Promise<{ ok: true; token: string } | PluginHandoffRefusal>
  revoke(
    to: string,
    what: PluginHandoffKind | 'trends' | 'accounts' | 'children'
  ): Promise<{ ok: true } | PluginHandoffRefusal>
  onReceive(callback: (message: BridgeHandoffMessage) => void): () => void
  onReceipt(callback: (receipt: BridgeHandoffReceipt) => void): () => void
}

export interface BridgeModelPicker {
  open(request: ModelPickRequest): Promise<{ value: string } | null>
}

/**
 * The session setup a plugin's webview keeps for its AI work, in the same shape the host's own
 * session picker produces. An empty object means "use the default".
 */
export interface PluginSessionLauncherValue {
  provider?: string
  route?: string | null
  model?: string | null
  thinkingLevel?: string | null
  location?: 'local' | 'cloud' | 'auto' | 'pool'
  mcpOverrides?: Record<string, boolean>
  customProviderId?: string | null
  engineInstanceId?: string | null
  sshRemoteId?: string | null
  wslDistro?: string | null
  computerId?: string
  machineId?: string
  startOnBusy?: true
  skillPreferences?: Record<string, 'inherit' | 'on' | 'off'>
}

/**
 * `Omniscio.sessionLauncher` - let the host draw its own session setup picker over this plugin's
 * panel. Optional: absent on hosts without the 'session-launcher' token.
 */
export interface BridgeSessionLauncher {
  /** Show the host's session setup picker for this plugin's project, resting on the value sent. */
  set(value: PluginSessionLauncherValue): Promise<PluginSessionLauncherValue>
  /** Hear each pick the person makes in the host's picker. */
  onChange(callback: (change: { value: PluginSessionLauncherValue }) => void): () => void
}

/** One board the person has shared with this plugin. */
export interface BridgeGrantedBoard {
  id: string
  name: string
}

/** What `Omniscio.boards.requestAccess()` resolves to once the person closes the picker. */
export interface BridgeBoardAccessOutcome {
  /** `true` when the person dismissed the picker without choosing. */
  cancelled: boolean
  /** Every board this plugin may now read, including ones shared earlier. */
  boards: BridgeGrantedBoard[]
}

/**
 * `Omniscio.boards` - read which boards the person has shared with this plugin. Requires the
 * `boards.read` permission. Webview only.
 *
 * Access is default-deny: a plugin sees only boards the person picked for it, and never receives raw
 * board items.
 */
export interface BridgeBoards {
  /** The boards this plugin may currently read. A deleted board is left out. */
  list(): Promise<BridgeGrantedBoard[]>
  /**
   * Open Omniscio's board picker so the person can choose which boards to share. Resolves when the
   * picker closes, with the full list of shared boards so no second call is needed.
   */
  requestAccess(): Promise<BridgeBoardAccessOutcome>
}

export interface BridgeTasks {
  listLists(): Promise<PluginTaskListView[]>
  requestAccess(): Promise<PluginTaskAccessOutcome>
}

export interface BridgeSessionControl {
  requestAccess(): Promise<PluginSessionControlAccessOutcome>
}

export interface BridgeVault {
  requestAccess(): Promise<PluginVaultAccessOutcome>
}

export interface BridgeCalendar {
  requestAccess(): Promise<PluginCalendarAccessOutcome>
}

/** A board item a plugin may link to, as returned by `Omniscio.boardLinks.searchItems()`. */
export interface BridgeBoardLinkItem {
  id: string
  name: string
  boardId: string
  boardName: string
}

/** One link between a board item and something in this plugin, as returned by `Omniscio.boardLinks`. */
export interface BridgeBoardLink {
  id: string
  itemId: string
  itemName: string
  boardId: string
  /** `null` when the link was created without a label. */
  label: string | null
}

/**
 * `Omniscio.boardLinks` - link a board item to something your plugin owns. Requires the `boards.link`
 * permission. Webview only.
 *
 * The host decides the kind of link from your plugin's id, and refuses every call from a plugin it has
 * not given one. Items must sit on a board the person shared with the plugin (see {@link BridgeBoards}).
 */
export interface BridgeBoardLinks {
  /** Search items on the boards shared with this plugin. `limit` is 1 to 50 (default 20). */
  searchItems(opts: { query: string; limit?: number }): Promise<BridgeBoardLinkItem[]>
  /** The links attached to one of your own entities, limited to boards shared with this plugin. */
  listForEntity(opts: { entityId: string }): Promise<BridgeBoardLink[]>
  /** Link an item to one of your entities. Rejects when the item is missing or its board is not shared. */
  create(opts: { itemId: string; entityId: string; label?: string }): Promise<BridgeBoardLink>
  /** Remove one of your links. Resolves `true` also when the link is already gone. */
  remove(opts: { linkId: string }): Promise<boolean>
}

/** What {@link BridgeConfirm.presence} asks the person to confirm. */
export interface BridgePresenceRequest {
  /** One line of plain text, shown verbatim in the host dialog and signed verbatim. Up to 500 characters. */
  action: string
  /** The thing being confirmed, such as `version:<id>`. Letters, digits and `:._-` only. */
  subject: string
  /** The single-use challenge the plugin's cloud issued for this decision, base64url, 16 to 128 characters. */
  nonce: string
}

export type BridgePresenceResult =
  | { ok: true; assertion: string; kid: string; expiresAt: number }
  | { ok: false; reason: 'declined' | 'signed-out' | 'not-allowed' | 'no-window' | 'busy' | 'unavailable' }

/**
 * `Omniscio.confirm` - the host asks the person, in its own dialog outside the panel, to confirm an action.
 * Webview only, first-party only, requires `auth`. On Confirm it returns a host-signed assertion (EdDSA JWS)
 * naming the plugin, the person, the action, the subject and the nonce, valid for two minutes.
 */
export interface BridgeConfirm {
  presence(request: BridgePresenceRequest): Promise<BridgePresenceResult>
}

/** The outcome of one plugin approval ask, as the host delivers it back to the plugin. */
export interface BridgeApprovalDecision {
  requestId: string
  operationId: string
  decision: 'approved' | 'rejected'
  decidedAt: string
}

/** What a plugin sends to ask the person to approve or reject one operation it declared. */
export interface BridgeApprovalRequest {
  /** One operation id from `approvals` in the plugin's manifest. */
  operation: string
  /** A stable id the plugin chooses for this ask, so the decision can be matched and re-read. */
  requestId: string
  /** One line of extra context shown on the approval card. */
  detail?: string
  /** The name of the thing being acted on, shown on the approval card. */
  targetLabel?: string
}

/** What one approval ask answers with. Every ask is a ledger item shown in the Approvals hub and Needs You. */
export interface BridgeApprovalRaiseResult {
  itemId: string
  requestId: string
  operationId: string
  title: string
  state: 'pending' | 'approved' | 'rejected' | 'closed' | 'unknown'
  decision?: 'approved' | 'rejected'
}

/** What reading one approval ask's status answers with. */
export interface BridgeApprovalStatusResult {
  requestId: string
  itemId: string | null
  operationId: string | null
  state: 'pending' | 'approved' | 'rejected' | 'closed' | 'unknown'
  decision?: 'approved' | 'rejected'
  decidedAt?: string
  delivered: boolean
}

/** What cancelling an unanswered ask answers with. */
export interface BridgeApprovalCancelResult {
  requestId: string
  cancelled: boolean
}

/**
 * `Omniscio.approvals` - ask the person to approve or reject an operation your manifest declares.
 * Requires `approvals`. Every ask is raised on the approval ledger as a real approval card, so it
 * appears in the person's Approvals hub and Needs You list as well as anywhere the host draws it.
 * The decision is recorded durably: the plugin can read it again after a reload or restart, list
 * undelivered decisions with `pending`, and confirm delivery with `ack`.
 */
export interface BridgeApprovals {
  request(request: BridgeApprovalRequest): Promise<BridgeApprovalRaiseResult>
  status(request: { requestId: string }): Promise<BridgeApprovalStatusResult>
  cancel(request: { requestId: string }): Promise<BridgeApprovalCancelResult>
  pending(): Promise<{ decisions: BridgeApprovalDecision[] }>
  ack(request: { requestId: string }): Promise<{ requestId: string; acked: boolean }>
}

/** A kind of clipboard content, for {@link BridgeClipboard.has}. */
export type BridgeClipboardFormat = 'text' | 'image' | 'html' | 'rtf'

/**
 * `Omniscio.clipboard` - read and write the system clipboard. Webview only.
 *
 * `has` needs no permission because it answers only whether a format is present. The other four methods
 * require the `system` permission.
 */
export interface BridgeClipboard {
  /** Whether the clipboard holds this format. With no argument, whether it holds text or an image. */
  has(format?: BridgeClipboardFormat): Promise<boolean>
  /** Requires `system`. The clipboard's current text. */
  readText(): Promise<string>
  /** Requires `system`. Replaces the clipboard with this text, up to 1 MiB. */
  writeText(text: string): Promise<void>
  /** Requires `system`. The clipboard's image as a data URL, or `null` when there is none. */
  readImage(): Promise<{ dataUrl: string } | null>
  /**
   * Requires `system`. Replaces the clipboard with an image given as a `data:image/...` URL, up to
   * 10 MiB. Data that does not decode as an image leaves the clipboard unchanged.
   */
  writeImage(dataUrl: string): Promise<void>
}

/** What `Omniscio.members.invite()` reports back. */
export interface BridgeMemberInviteResult {
  /**
   * `sent`; `email-not-delivered` (the invitation exists but its email did not arrive);
   * `already-invited` (the address is already a member or already invited); or `not-sent`.
   */
  status: 'sent' | 'email-not-delivered' | 'already-invited' | 'not-sent'
}

/**
 * `Omniscio.members` - who is in the workspace the person is working in right now. Requires the
 * `members.read` permission. Also available to the backend as `ctx.members`, read-only.
 */
export interface BridgeMembers {
  /** The people in the active workspace: id, name, avatar, role and time zone, nothing else. */
  list(): Promise<PluginMember[]>
  /**
   * Invite someone by email to the active company workspace. Requires `members.manage`; webview
   * only; absent on hosts that predate it. Omniscio checks that the signed-in person may invite,
   * asks them in its own dialog, and refuses when they decline, when they could not do it on the
   * People screen, or while another team change from this plugin is still waiting.
   */
  invite?(email: string): Promise<BridgeMemberInviteResult>
  /**
   * Remove a member of the active workspace by id. Requires `members.manage`; webview only; absent
   * on hosts that predate it. Refused for the signed-in person themselves, for a guest, and for
   * anyone the person could not remove on the People screen; asks them in Omniscio's own dialog.
   */
  remove?(memberId: string): Promise<void>
}

/**
 * `Omniscio.navigation` - move the person to another part of Omniscio. Requires the `navigation`
 * permission. Webview only.
 *
 * Calls are rate limited per plugin (10 in 5 seconds), so a runaway loop cannot keep stealing focus.
 */
export interface BridgeNavigation {
  /** Show one of Omniscio's own sessions. */
  goToSession(sessionId: string): Promise<void>
  /** Open the direct-message conversation with a teammate, given their user id. Sends nothing. */
  openTeamChat(uid: string): Promise<void>
  /**
   * Show the person a place in Omniscio itself: start one of its built-in guided tours by id, open
   * Settings at a setting by its on-screen name, or open another plugin's panel, optionally at one
   * of that plugin's declared deep-link paths. Navigation only; an unknown tour starts nothing.
   */
  showInApp(place: BridgeAppPlace): Promise<void>
}

/**
 * A place `Omniscio.navigation.showInApp()` can show: a built-in tour, a setting by name, or
 * another plugin's panel (optionally at one of its declared deep-link paths).
 */
export type BridgeAppPlace =
  | { kind: 'tour'; id: string }
  | { kind: 'setting'; query: string }
  | { kind: 'plugin'; pluginId: string; path?: string }

/** What to show for `Omniscio.notifications.fire()`. */
export interface BridgeNotification {
  /** 1 to 120 characters. */
  title: string
  /** Up to 500 characters. */
  body: string
  /** 1 to 120 characters. Names the notification so `clear` can close it; scoped to your plugin. */
  tag: string
  /** Defaults to `'info'`. */
  category?: 'email' | 'task' | 'alert' | 'info'
  /** Where a click opens your own plugin's panel. `pluginId` must be your own plugin's id; a link that names any other plugin is dropped and the notification shows with no click action. */
  deepLink?: { pluginId: string; path: string }
  sound?: string
  /** Show the notification even while Focus Mode is on. */
  bypassFocusMode?: boolean
  silent?: boolean
}

/**
 * `Omniscio.notifications` - system notifications that respect Focus Mode and can be closed again.
 * Needs no permission: a panel fires and clears only its own plugin's notifications. Typed for
 * the webview; a backend uses `ctx.notifications`, which needs the `notifications` permission.
 */
export interface BridgeNotifications {
  /** Show a notification. Resolves with no value. */
  fire(opts: BridgeNotification): Promise<void>
  /** Close the open notification that has this tag, if any. Resolves with no value. */
  clear(opts: { tag: string }): Promise<void>
}

/**
 * `Omniscio.process` - run programs. Requires the `system` permission, and the manifest must list the
 * programs in `process.allowedCommands` or `process.pinnedPrograms`: any other command is refused.
 * Also available to the backend as `ctx.process`.
 *
 * You cannot choose the working directory; the host runs the program in the plugin's own folder.
 */
export interface BridgeProcess {
  /** Run a program to completion and collect its output. Rejects when it exceeds `timeout`. */
  exec(
    command: string,
    args: string[],
    options?: PluginProcessExecOptions
  ): Promise<{ stdout: string; stderr: string; exitCode: number }>
  /** Start a program in the background. Follow it with {@link BridgeProcess.onOutput} and `onExit`. */
  spawn(
    command: string,
    args: string[],
    options?: PluginProcessOptions
  ): Promise<{ processId: string }>
  /** Stop a program started with `spawn`. */
  kill(processId: string): Promise<void>
  /**
   * Subscribe to the output of programs this plugin started. Webview only, and delivered to the
   * plugin's overlay window only. Returns an unsubscribe function.
   */
  onOutput(callback: (event: PluginProcessOutput) => void): () => void
  /**
   * Subscribe to the exit of programs this plugin started. Webview only, and delivered to the
   * plugin's overlay window only. Returns an unsubscribe function.
   */
  onExit(callback: (event: PluginProcessExit) => void): () => void
}

/** What to publish with `Omniscio.share.publishArtifact()`. */
export interface BridgeSharePublishRequest {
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
   * ignores this field here and the link opens for anyone. The person can still change it later in
   * Shares.
   */
  viewAudience?: 'link' | 'workspace'
  /**
   * A SHORTER life than the 30-day default, in whole days from 1 to 30. Omit it for 30 days.
   * A value outside that range is refused rather than clamped.
   */
  expiresInDays?: number
}

/** What `Omniscio.share.publishArtifact()` resolves to. */
export interface BridgeSharePublishResult {
  /** Pass this to `revokeArtifact` to take the link down. */
  token: string
  /** The public link. */
  url: string
  /** When the link stops working, as an ISO timestamp. `null` for a link that never expires. */
  expiresAt: string | null
}

/** What to publish with `Omniscio.share.publishImage()`. */
export interface BridgeSharePublishImageRequest {
  /**
   * One PNG (up to 5,242,880 bytes) or one GIF (up to 8,388,608 bytes), as plain base64 with no
   * `data:` prefix. Omniscio reads the type from the bytes; anything else is refused.
   */
  base64: string
  /** Shown as the picture's name. Its extension is ignored and replaced by the real type. */
  fileName?: string
  /** The page title. */
  title?: string
  /**
   * Who can open the link: anyone with it (the default), or only signed-in members of the person's
   * workspace. Check `host.getCapabilities()` for `share-view-audience` first: an older Omniscio
   * refuses the call when this field is present. The person can still change it later in Shares.
   */
  viewAudience?: 'link' | 'workspace'
  /** How long the link lives: 1, 7 or 30 days. Omit it for 30 days. */
  expiresInDays?: 1 | 7 | 30
}

/** What to publish with `Omniscio.share.publishVideo()`: a video's bytes, or a file path. */
export type BridgeSharePublishVideoRequest =
  | {
      /**
       * One H.264 MP4 video (up to 12,582,912 bytes), as plain base64 with no `data:` prefix.
       * Omniscio reads the type from the bytes; anything else is refused, whatever the file name says.
       */
      base64: string
      /** Shown as the video's name. Its extension is ignored and replaced by the real type. */
      fileName?: string
      /** The page title. */
      title?: string
      /** How long the link lives: 1, 7 or 30 days. Omit it for 30 days. */
      expiresInDays?: 1 | 7 | 30
    }
  | {
      /**
       * A path inside the plugin's own data folder, up to 4096 characters, with no `..`, no drive or
       * leading slash and no NUL. One H.264 MP4 video of up to 524,288,000 bytes. Needs the host
       * capability `share-video-file`. Check `host.getCapabilities()` for it before calling.
       */
      path: string
      /** The page title. */
      title?: string
      /** How long the link lives: 1, 7 or 30 days. Omit it for 30 days. */
      expiresInDays?: 1 | 7 | 30
    }

/** What `Omniscio.share.revokeArtifact()` resolves to. */
export interface BridgeShareRevokeResult {
  /** `true` once the link no longer works. */
  revoked: boolean
  /** `true` when taking the link down could not finish yet and will be retried. */
  deferred: boolean
}

/** The names of the app reads a plugin can declare in its manifest `appReads` list. */
export type BridgeAppReadName =
  | 'hub.roster'
  | 'hub.access'
  | 'hub.receipt'
  | 'hub.health'
  | 'hub.activity'
  | 'hub.verifyActivity'
  | 'erp.employees'
  | 'docsSops.acks'
  | 'docsSops.spaces'

/** What `Omniscio.appReads.read()` resolves to. */
export type BridgeAppReadResult =
  | { status: 'ok'; data: unknown }
  | { status: 'not-available'; reason: string }

/** Read named lists from the app. Requires `app.reads` and a manifest `appReads` list. Webview only. */
export interface BridgeAppReads {
  /**
   * Read one listed read as the person. Refuses a name the manifest did not declare, extra parameters,
   * a person who has lost the role, and too many calls a minute. A part that is switched off answers
   * `not-available` with its reason. Never changes anything.
   */
  read(name: BridgeAppReadName, params?: Record<string, unknown>): Promise<BridgeAppReadResult>
}

/** What a built-in ERP module passes to `Omniscio.erp.submit()`. */
export interface BridgeErpCommand {
  type: string
  typeVersion?: number
  params: Record<string, unknown>
  target?: { recordId: string; expectedVersion?: number }
  commandId?: string
}

/** Act in the Business Suite through a built-in ERP app module. This namespace answers only for a built-in ERP module; every other plugin is refused. Webview only. */
export interface BridgeErp {
  /** Read what the app credential may see: its companies, types, commands and queries. */
  discover(): Promise<unknown>
  /** Run one named query as the app. The host sets the company. */
  query(name: string, params?: Record<string, unknown>): Promise<unknown>
  /** Submit one command as the app; the answer is applied, held with its decision id, or refused. */
  submit(command: BridgeErpCommand): Promise<unknown>
}

/** What to publish with `Omniscio.docsPublish.publishPage()`. */
export interface BridgeDocsPublishPageRequest {
  /** The Docs & SOPs Space to publish into. The person must be able to edit it. */
  spaceId: string
  /** The page to publish a new version of. Omit it to create a new page. */
  docId?: string
  title: string
  /** The page body as Markdown, at most 400,000 characters. Links other than https are kept as plain text. */
  markdown: string
  /** The version the person last saw: 0 for a new page. A newer published version refuses the call. */
  expectedPublishedVersion: number
}

/** What `Omniscio.docsPublish.publishPage()` resolves to. */
export interface BridgeDocsPublishPageResult {
  spaceId: string
  docId: string
  publishedVersion: number
  /** SHA-256 of the published content. */
  contentHash: string
}

/** Publish into Docs & SOPs. Requires the `docs.publish` permission. Webview only. */
export interface BridgeDocsPublish {
  /**
   * Publish one page as the person, as a new numbered version. Refuses a stale version, a Space the
   * person cannot edit, a page someone else is editing, and Docs & SOPs switched off in Labs.
   */
  publishPage(opts: BridgeDocsPublishPageRequest): Promise<BridgeDocsPublishPageResult>
}

/** What to publish with `Omniscio.share.publishPage()`. */
export interface BridgeSharePublishPageRequest {
  /** One HTML page, at most 2 MB. */
  html: string
  /** 8 to 128 characters. Set inside the same call, so the link is never served without it. */
  password: string
  /** The page title. */
  title?: string
  /** Who may open the link. Omit it for anyone with the link and the password. */
  viewAudience?: 'link' | 'workspace'
  /** How long the link lives, 1 to 30 days. Omit it for 30 days. */
  expiresInDays?: number
}

/** What `Omniscio.share.republishPage()` takes. */
export interface BridgeShareRepublishPageRequest {
  /** The token `publishPage` returned. */
  token: string
  html: string
  title?: string
  /** May keep or tighten the audience, never loosen it. */
  viewAudience?: 'link' | 'workspace'
}

/** What `Omniscio.share.revokePage()` resolves to. */
export interface BridgeShareRevokePageResult {
  /** `pending` means the takedown has not finished yet; `none` means no share of this plugin's has that token. */
  status: 'revoked' | 'pending' | 'none'
}

/** What `Omniscio.share.extend()` takes. */
export interface BridgeShareExtendRequest {
  /** The token a publish call returned. */
  token: string
  /** Whole days to add from now: 1 to 180. The new end date can never pass 700 days after the link was published. */
  expiresInDays: number
}

/** What `Omniscio.share.extend()` resolves to. */
export interface BridgeShareExtendResult {
  token: string
  /** The public link, unchanged. */
  url: string
  /** The new end date, as an ISO timestamp. */
  expiresAt: string
  /** `true` when Omniscio could not confirm the new end date with the share service. The link may still end at the old date; call extend again for a definite answer. */
  pending: boolean
}

export interface BridgeSnip {
  capture(): Promise<unknown>
}

export interface BridgePhoneUpload {
  send(request: {
    name: string
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp'
    data: string
  }): Promise<unknown>
}

/** What `Omniscio.share.getArtifactViews()` resolves to. */
export interface BridgeShareViews {
  /** How many times people opened the link. */
  viewCount: number
  /** When the link was last opened, as an ISO timestamp, or `null` if it never was. */
  lastViewedAt: string | null
  /** `false` once the link expired or was taken down. */
  live: boolean
}

export interface BridgeShareComment {
  id: string
  parentId: string | null
  authorName: string
  text: string
  createdAt: string
  editedAt: string | null
  resolved: boolean
  quotedText: string | null
  timeMs: number | null
  untrusted: true
}

export interface BridgeShareComments {
  comments: BridgeShareComment[]
  commentsEnabled: boolean
  live: boolean
  fresh: boolean
}

/**
 * `Omniscio.share` - publish an HTML page, one picture or one video to Omniscio Shares as a public
 * or workspace-only link, and read how often a link this plugin published was opened. Requires the
 * `firebase` permission, or `share.images` for `publishImage`, or `share.video` for `publishVideo`;
 * `getArtifactViews` and `getComments` need `firebase`. Webview only. A refusal arrives with an `err.code`; see
 * {@link BridgeHostFailureCode} for the share-specific codes such as `SHARE_SIGN_IN_REQUIRED`,
 * `SHARE_TOO_LARGE` and `SHARE_NO_WORKSPACE`.
 */
export interface BridgeSharedReviewThread {
  id: string
  documentId: string
  documentRevision: string
  annotations: Record<string, unknown>
  conflicts: unknown[]
}

export interface BridgeSharedReviewShare {
  shareId: string
  documentId: string
  documentRevision: string
  title: string
  ownerUid: string
  ownerDisplayName: string
  role: 'viewer' | 'commenter'
  isOwner: boolean
}

export type BridgeSharedReviewRefusal = {
  ok: false
  code: 'forbidden' | 'mismatch' | 'not-found' | 'rejected' | 'unavailable'
  message: string
}

export type BridgeSharedReviewReadOutcome =
  | { ok: true; role: 'viewer' | 'commenter'; threads: BridgeSharedReviewThread[] }
  | BridgeSharedReviewRefusal

export type BridgeSharedReviewWriteOutcome =
  | {
      ok: true
      role: 'viewer' | 'commenter'
      applied: number
      replayed: boolean
      threads: BridgeSharedReviewThread[]
    }
  | BridgeSharedReviewRefusal

export interface BridgeSharedReview {
  create(input: { documentId: string; documentRevision: string; title?: string }): Promise<{ shareId: string; expiresAtMs?: number }>
  invite(input: {
    shareId: string
    email?: string
    uid?: string
    workspaceId?: string
    role: 'viewer' | 'commenter'
    notify?: boolean
  }): Promise<{ alreadyParticipant?: boolean }>
  accept(input: { shareId: string }): Promise<{ status: 'accepted' | 'gone' }>
  setRole(input: { shareId: string; uid: string; role: 'viewer' | 'commenter' }): Promise<{ ok: true }>
  revoke(input: { shareId: string; uid?: string }): Promise<{ ok: true }>
  list(): Promise<{ ok: true; shares: BridgeSharedReviewShare[] }>
  read(input: { shareId: string; documentId: string; documentRevision: string }): Promise<BridgeSharedReviewReadOutcome>
  write(input: {
    shareId: string
    documentId: string
    documentRevision: string
    clientOpId: string
    changes: { kind: 'add' | 'update' | 'remove'; annotation: Record<string, unknown> }[]
  }): Promise<BridgeSharedReviewWriteOutcome>
}

export interface BridgeLocalSigningCertificate {
  id: string
  subject: string
  issuer: string
  commonName: string | null
  organization: string | null
  serialNumber: string
  validFrom: string
  validTo: string
  sha256: string
}

export type BridgeLocalSigningAvailabilityReason =
  | 'ready'
  | 'unsupported-platform'
  | 'module-missing'
  | 'not-configured'
  | 'no-device'
  | 'driver-unavailable'
  | 'unavailable'

export interface BridgeLocalSigningProvider {
  id: string
  label: string
  available: boolean
  availabilityReason: BridgeLocalSigningAvailabilityReason
  certificates: BridgeLocalSigningCertificate[]
}

export type BridgeLocalSigningRefusalCode =
  | 'unauthorized'
  | 'not-found'
  | 'expired'
  | 'used'
  | 'cancelled'
  | 'busy'
  | 'declined'
  | 'no-window'
  | 'stale-document'
  | 'stale-output'
  | 'replaced-input'
  | 'wrong-certificate'
  | 'certificate-mismatch'
  | 'verification-failed'
  | 'existing-signature-invalid'
  | 'provider-unavailable'
  | 'signing-failed'
  | 'invalid-pin'
  | 'timed-out'
  | 'too-large'
  | 'bad-request'
  | 'unreadable'
  | 'encrypted'
  | 'certified-no-changes'
  | 'certified-form-fill-only'
  | 'unknown-field'
  | 'field-not-signature'
  | 'field-already-signed'
  | 'bad-page'
  | 'bad-rect'
  | 'protected-path'
  | 'write-failed'

export type BridgeLocalSigningRefusal = {
  ok: false
  code: BridgeLocalSigningRefusalCode
  message: string
}

export interface BridgeLocalSigningPrepareInput {
  documentId: string
  documentRevision: string
  providerId: string
  certificateId: string
  copyBase64: string
  outputName: string
  page: number
  field?: string | null
  rect?: [number, number, number, number] | null
  reason?: string
  location?: string
  contactInfo?: string
  signerName?: string
}

export interface BridgeLocalSigningPlacement {
  page: number
  fieldName: string
  newField: boolean
}

export type BridgeLocalSigningPrepareOutcome =
  | {
      ok: true
      intentId: string
      expiresAt: number
      document: {
        id: string
        name: string
        size: number
        revision: string
        sha256: string
        pageCount: number
        previewText: string
      }
      certificate: BridgeLocalSigningCertificate
      destination: { fileName: string }
      placement: BridgeLocalSigningPlacement
    }
  | BridgeLocalSigningRefusal

export type BridgeLocalSigningConfirmOutcome =
  | {
      ok: true
      document: { name: string; size: number; sha256: string }
      certificate: BridgeLocalSigningCertificate
      destination: { fileName: string }
      placement: BridgeLocalSigningPlacement
      verification: {
        signatureCount: number
        allValid: true
        existingPreserved: true
        newSignatureIntact: true
      }
    }
  | BridgeLocalSigningRefusal

export interface BridgeLocalSigning {
  listCertificates(): Promise<{ ok: true; providers: BridgeLocalSigningProvider[] }>
  prepareLocalSignature(input: BridgeLocalSigningPrepareInput): Promise<BridgeLocalSigningPrepareOutcome>
  confirmLocalSignature(input: { intentId: string }): Promise<BridgeLocalSigningConfirmOutcome>
  cancelLocalSignature(input: { intentId: string }): Promise<{ ok: true } | BridgeLocalSigningRefusal>
}

export interface BridgeShare {
  /** Publish a page and resolve its link. */
  publishArtifact(opts: BridgeSharePublishRequest): Promise<BridgeSharePublishResult>
  /**
   * Publish one PNG or GIF as an image page with comments off. Requires the `share.images`
   * permission (`firebase` does not grant it). Webview only.
   */
  publishImage(opts: BridgeSharePublishImageRequest): Promise<BridgeSharePublishResult>
  /**
   * Publish one H.264 MP4 as a video page with comments off. Requires the `share.video` permission
   * (`share.images` and `firebase` do not grant it). It counts against the person's hosted-video
   * allowance. Webview only.
   */
  publishVideo(opts: BridgeSharePublishVideoRequest): Promise<BridgeSharePublishResult>
  /**
   * Publish one HTML page behind a password with comments off. Requires the `share.pages` permission
   * (`firebase` does not grant it). Webview only.
   */
  publishPage(opts: BridgeSharePublishPageRequest): Promise<BridgeSharePublishResult>
  /**
   * Replace the page behind a link this plugin published, keeping its password, audience and expiry.
   * Requires `share.pages`. Webview only.
   */
  republishPage(opts: BridgeShareRepublishPageRequest): Promise<BridgeSharePublishResult>
  /** Take down a page this plugin published. Requires `share.pages`. Webview only. */
  revokePage(opts: { token: string }): Promise<BridgeShareRevokePageResult>
  /**
   * Take down a link this plugin published. Resolves `{ revoked: false, deferred: false }` for a token
   * that is not one of this plugin's own shares.
   */
  revokeArtifact(opts: { token: string }): Promise<BridgeShareRevokeResult>
  /**
   * Move the end date of a link this plugin published later, keeping the same address, password and
   * audience. Needs `firebase`. Check for `share-extend`. A link can be renewed repeatedly, each
   * call at most 180 days from now and never past 700 days after it was published. A revoke made
   * while a renewal is in flight is never overwritten; a shorter date can be extended again later.
   */
  extend(opts: BridgeShareExtendRequest): Promise<BridgeShareExtendResult>
  /**
   * How often a link this plugin published was opened. `null` for any token that is not one of this
   * plugin's links. Needs `firebase`. Check for `share-artifact-views`.
   */
  getArtifactViews(opts: { token: string }): Promise<BridgeShareViews | null>
  /**
   * Comments on a link this plugin published, up to the newest 200, oldest first. `null` for a token
   * this plugin did not publish or that the share service refuses (another account's link or a
   * missing link); the local lookup checks only the publisher and the service allows the read only
   * for the link's account. An ended link answers an empty list with `live: false`, and a deleted
   * comment can show for up to 60 seconds. Needs `firebase`. Check for `share-comments-read`.
   */
  getComments(opts: { token: string }): Promise<BridgeShareComments | null>
}

export interface BridgeProfileSetPhotoRequest {
  base64: string
  mimeType: string
}

export interface BridgeProfileSetPhotoResult {
  photoUrl: string
}

export interface BridgeProfile {
  setPhoto(opts: BridgeProfileSetPhotoRequest): Promise<BridgeProfileSetPhotoResult>
}

/** A file-type filter for the open and save dialogs, such as `{ name: 'Images', extensions: ['png', 'jpg'] }`. */
export interface BridgeDialogFilter {
  name: string
  /** Extensions without the dot. */
  extensions: string[]
}

/** Options for `Omniscio.shell.showOpenDialog()`. */
export interface BridgeOpenDialogOptions {
  title?: string
  filters?: BridgeDialogFilter[]
  /** Allow choosing several items. */
  multiple?: boolean
  /** Choose a folder instead of a file. */
  directory?: boolean
}

/** What `Omniscio.shell.showOpenDialog()` resolves to. */
export interface BridgeOpenDialogResult {
  /** The chosen paths; empty when cancelled. */
  paths: string[]
  cancelled: boolean
}

/** Options for `Omniscio.shell.showSaveDialog()`. */
export interface BridgeSaveDialogOptions {
  title?: string
  defaultPath?: string
  filters?: BridgeDialogFilter[]
}

/** What `Omniscio.shell.showSaveDialog()` resolves to. */
export interface BridgeSaveDialogResult {
  /** The chosen file path; absent when cancelled. */
  path?: string
  cancelled: boolean
}

/**
 * `Omniscio.print` - print a page from a plugin screen. Webview only.
 *
 * No permission is needed: the computer's own print dialog opens and the person chooses the printer and presses Print. The
 * backend's `ctx.print` (label and raw printing, which print without a dialog) is a different thing and needs the `print`
 * permission.
 */
export interface BridgePrint {
  /**
   * Show `html` in the computer's print dialog. Resolves `{ printed: true }` when the person sent it to a printer and
   * `{ printed: false }` when they closed the dialog. Rejects when the printer refused the job. The page is rendered in a hidden
   * window with no access to your plugin, so put everything it needs (styles, inline images) in the html itself.
   * `landscape` turns the page; everything else is chosen in the dialog. A plugin has one page waiting at a time, may start one every
   * 3 seconds, and a dialog nobody answers is given up after 5 minutes (the call then rejects). With no Omniscio window showing the
   * call rejects too: the dialog opens over the window the person is looking at.
   */
  page(opts: { html: string; landscape?: boolean }): Promise<{ printed: boolean }>
}

/** Options for `Omniscio.shell.showMessageBox()`. */
export interface BridgeMessageBoxOptions {
  title: string
  message: string
  /** Defaults to `'none'`. */
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  /** Up to 10 button labels. Defaults to a single `OK`. */
  buttons?: string[]
}

/**
 * `Omniscio.shell` - open links, files and the system's own dialogs. Webview only.
 *
 * Opening an http(s) link and the three dialogs need no permission: the person sees and answers each
 * dialog. `openPath` and `showItemInFolder` require the `system` permission and only reach files inside
 * a folder the person picked with one of these dialogs or `Omniscio.export.pickFolder`.
 */
export interface BridgeShell {
  /** Open a link in the default browser. Other schemes need `system`, and `file:` is always refused. */
  openExternal(url: string): Promise<{ opened: true }>
  /** Requires `system`. Open a file or folder with the system's default program. */
  openPath(path: string): Promise<{ opened: true }>
  /**
   * No permission. Open a file from your plugin's own files folder in the program the computer uses for that kind of file
   * (a PDF in the PDF reader, a Word letter in Word). `path` is relative to your folder. Only documents and pictures open
   * (pdf, png, jpg, jpeg, gif, webp, txt, csv, docx, xlsx); anything else, a folder, a path that leaves your folder (including
   * through a link) and a file that is not there are refused. On Windows the file is marked as coming from the internet first, so
   * Office and PDF readers open it in Protected View. One open every 3 seconds per plugin.
   */
  openOwnFile(path: string): Promise<{ opened: true }>
  /** Requires `system`. Show a file in the system file manager. */
  showItemInFolder(path: string): Promise<void>
  /** Let the person choose files or folders. The chosen paths become usable by this plugin. */
  showOpenDialog(opts?: BridgeOpenDialogOptions): Promise<BridgeOpenDialogResult>
  /** Let the person choose where to save a file. Only that exact file becomes usable by this plugin. */
  showSaveDialog(opts?: BridgeSaveDialogOptions): Promise<BridgeSaveDialogResult>
  /** Show a message box; resolves the zero-based index of the button the person pressed. */
  showMessageBox(opts: BridgeMessageBoxOptions): Promise<{ buttonIndex: number }>
}

/** One entry of a live board's update log. */
export interface BridgeLiveUpdate {
  readonly seq: number
  readonly updateBase64: string
}

/** The caps the host puts on one live board. */
export interface BridgeLiveLimits {
  readonly updateMaxBytes: number
  readonly snapshotMaxBytes: number
  readonly walMaxBytes: number
  readonly tailPageDefaultBytes: number
  readonly tailPageMaxBytes: number
  readonly presenceMetaMaxBytes: number
  readonly stateVectorMaxBytes: number
}

/** Somebody else on the same live board. */
export interface BridgeLiveParticipant {
  participantId: string
  uid: string
  name: string
  colour: string
  /** `null` until they move. */
  cursor: { x: number; y: number } | null
  /** Whatever the participant published beside the cursor, bounded by `limits.presenceMetaMaxBytes`. */
  meta?: Record<string, unknown> | null
}

export type BridgeLiveStatus =
  | 'saved-local-syncing'
  | 'live'
  | 'reconnecting'
  | 'offline'
  | 'removed'
  | 'disk-error'

export type BridgeLiveRole = 'owner' | 'editor' | 'viewer'

export type BridgeLiveAssociation =
  | 'local'
  | 'creating'
  | 'joining'
  | 'shared'
  | 'stopping'
  | 'removed'

export type BridgeLiveTransport =
  | 'idle'
  | 'connecting'
  | 'admitted'
  | 'hydrating'
  | 'ready'
  | 'offline'

export type BridgeLiveDurability = 'clean' | 'pending' | 'blocked'

export interface BridgeLiveOpenResult {
  liveId: string
  roomId: string | null
  /** False on a board that was never shared: it is a local draft. */
  shared: boolean
  role: BridgeLiveRole | null
  status: BridgeLiveStatus
  localSeq: number
  snapshotBase64: string | null
  snapshotEncoding: 'raw' | 'gzip'
  tail: BridgeLiveUpdate[]
  tailHasMore: boolean
  tailNextCursor: number | null
  limits: BridgeLiveLimits
  participants: BridgeLiveParticipant[]
  boardId?: string
  generation?: number
  revision?: number
  policyEpoch?: number
  canEdit?: boolean
  association?: BridgeLiveAssociation
  transport?: BridgeLiveTransport
  durability?: BridgeLiveDurability
}

export interface BridgeLiveTailPage {
  tail: BridgeLiveUpdate[]
  tailHasMore: boolean
  tailNextCursor: number | null
}

export type BridgeLiveAppendResult =
  | { ok: true; localSeq: number; status: BridgeLiveStatus }
  | {
      ok: false
      code: 'CONFLICT' | 'TOO_LARGE' | 'READ_ONLY' | 'DISK_ERROR'
      currentLocalSeq: number
      message: string
    }

export type BridgeLiveCompactResult =
  | { ok: true; compactedThrough: number }
  | { ok: false; code: 'TOO_LARGE' | 'DISK_ERROR' | 'READ_ONLY'; message: string }

/**
 * `Omniscio.live` / `ctx.live` — join a board your screen draws and sync it with
 * whoever else is on it. Requires the `live` permission.
 *
 * The board is a Yjs document: `open` hydrates it from a snapshot plus the tail
 * of the update log, `append` sends one local update with the sequence you
 * expected, and `compact` replaces the log with one snapshot. `expectedLocalSeq`
 * is `0` on a board that has never been written to, which is every brand-new
 * board.
 *
 * `append` and `compact` answer an `{ ok: false, code }` refusal instead of
 * throwing: a stale sequence, a peer's write and a removed board are ordinary
 * states. `code: 'READ_ONLY'` means the room took your edit permission away.
 */
export interface BridgeLive {
  open(input: {
    boardId: string
    title: string
    stateVectorBase64?: string
    tailMaxBytes?: number
  }): Promise<BridgeLiveOpenResult>
  tail(input: { liveId: string; afterSeq: number; maxBytes?: number }): Promise<BridgeLiveTailPage>
  append(input: {
    liveId: string
    updateBase64: string
    expectedLocalSeq?: number
    stateVectorBase64?: string
  }): Promise<BridgeLiveAppendResult>
  compact(input: {
    liveId: string
    snapshotBase64: string
    throughLocalSeq: number
    stateVectorBase64?: string
    encoding?: 'raw' | 'gzip'
  }): Promise<BridgeLiveCompactResult>
  /** Show your cursor to everyone else; `null` hides it. */
  cursor(input: {
    liveId: string
    point: { x: number; y: number } | null
    meta?: Record<string, unknown> | null
  }): Promise<void>
  /** Stop using the board without leaving it: your last change stays on disk. */
  close(input: { liveId: string }): Promise<void>
  /** Leave the board for good: drops your pointer and clears the local replica. */
  leave(input: { boardId: string }): Promise<void>
}

/** How a file's bytes are spelled: `'utf8'` text (the default) or `'base64'` raw bytes. */
export type BridgeFileEncoding = 'utf8' | 'base64'

/**
 * `Omniscio.fs` — read and write files from your screen.
 *
 * The webview reaches its own data directory (`<userData>/plugins/<pluginId>/data`)
 * plus any folder the person picked with `Omniscio.shell.showOpenDialog({
 * directory: true })`. With the `system` permission, reads are broad (minus the
 * person's protected locations); writes and deletes stay inside those two. The
 * worker's `ctx.fs` is narrower — its data directory only.
 */
export interface BridgeFs {
  /** Text by default; `{ encoding: 'base64' }` returns the raw bytes. */
  readFile(path: string, opts?: { encoding?: BridgeFileEncoding }): Promise<string>
  /**
   * Writes a file. `{ append: true }` adds `content` to the end of the file (creating it if it
   * is not there) instead of replacing it, so a file bigger than one call's 20 MiB can be sent
   * in pieces: the first piece without `append`, the rest with it. The whole file is capped at
   * 64 MiB, and a piece that would pass the cap is refused whole. A failed later piece leaves
   * the earlier ones on disk, so write the file again from its first piece. Await each piece:
   * pieces sent without waiting may land in any order.
   */
  writeFile(
    path: string,
    content: string,
    opts?: { encoding?: BridgeFileEncoding; append?: boolean; durable?: boolean }
  ): Promise<void>
  exists(path: string): Promise<boolean>
  /** Entry NAMES, not paths. Capped — very large folders are truncated. */
  listDir(path: string): Promise<string[]>
  mkdir(path: string): Promise<void>
  /** Removes one file. Directories are refused. */
  deleteFile(path: string): Promise<void>
  /**
   * A small preview picture of a picture file (png, jpg, jpeg or webp) in your files area. `size` is
   * the longest side in pixels: 160 (the default), 320, 480 or 640. Resolves a JPEG as base64 with
   * its `contentType`, `width` and `height` (the size the system gave the preview, which on some
   * computers is larger than a small picture itself, so a 100 x 100 picture can come back 160 x 160);
   * a picture with see-through areas is laid on white, and one that is entirely see-through comes
   * out white. Other
   * file types, and a picture over 64 MB, are refused, and a file that is empty, is not really a
   * picture or cannot be read is refused with one plain sentence. Your screen only; the background
   * program's `ctx.fs` has no `thumbnail`.
   */
  thumbnail(
    path: string,
    opts?: { size?: 160 | 320 | 480 | 640 }
  ): Promise<{ contentType: 'image/jpeg'; base64: string; width: number; height: number }>
  /**
   * Start watching a path. Resolves the id {@link unwatch} takes.
   *
   * The watcher is registered and counted against a per-plugin cap of 20, but
   * NO change events reach a plugin yet — the host's delivery is a placeholder,
   * so do not build a feature that waits on one.
   */
  watch(path: string): Promise<{ watchId: string }>
  /** Stop a watcher. Succeeds whether or not it existed. */
  unwatch(watchId: string): Promise<void>
  /**
   * Builds a zip at `destination` from files you can read (your data folder or a folder the person picked). Same rules and
   * limits as `ctx.fs.zipCreate` in the worker: 5,000 files and 256 MiB at most, names checked. Optional: feature-detect it.
   */
  zipCreate?(
    destination: string,
    sources: Array<{ path: string; name?: string }>
  ): Promise<{ entries: number; inputBytes: number; zipBytes: number }>
  /** Lists the entries of a zip the person gave you (in a folder they picked), or one in your data folder. Any zip size. Optional. */
  zipList?(
    path: string
  ): Promise<Array<{ name: string; size: number; compressedSize: number; modified: string; isDirectory: boolean }>>
  /** Reads ONE entry of a zip by its exact name, up to 64 MiB uncompressed: text, or `{ encoding: 'base64' }`. Optional. */
  zipReadEntry?(path: string, name: string, opts?: { encoding?: BridgeFileEncoding }): Promise<string>
  /** Reads several entries of a zip in ONE walk, in the order named: `[{ name, content }]`; at most 5,000 names and 64 MiB together. Optional. */
  zipReadEntries?(path: string, names: string[], opts?: { encoding?: BridgeFileEncoding }): Promise<Array<{ name: string; content: string }>>
}

/**
 * `Omniscio.secrets` — this plugin's own encrypted credential store. Requires
 * the `secrets` permission.
 *
 * Values are encrypted per plugin: a `set` that resolves was written, and there
 * is no layer that reads another plugin's keys. `get` returns `null` for BOTH
 * "never set" and "stored but no longer decryptable" — never read that as
 * permission to overwrite.
 */
export interface BridgeSecrets {
  /** The stored secret, or `null` when missing or undecryptable. */
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  /** Succeeds whether or not the key existed. */
  delete(key: string): Promise<void>
  /** The KEYS only, sorted. Never the values. */
  list(): Promise<string[]>
}

/** One schedule a plugin declared, as {@link BridgeCron.list} reports it. */
export interface BridgeCronJob {
  /** The `id` you scheduled it under. */
  id: string
  /** The cron expression. */
  cron: string
  /** The command string you gave. */
  command: string
  active: boolean
}

/**
 * `Omniscio.cron` — schedule recurring work from your screen. Requires the
 * `cron` permission.
 *
 * A scheduled job shows in the person's Cron dashboard and fires `onTrigger`
 * in every open copy of your screen. Jobs are capped at 20 per plugin, and an
 * invalid expression is refused by `schedule`.
 */
export interface BridgeCron {
  /** Create or replace the job with this `id`. Resolves it. */
  schedule(opts: { id: string; cron: string; command: string }): Promise<{ jobId: string; name: string }>
  /** Remove a job by its `id`. Succeeds whether or not it existed. */
  unschedule(jobId: string): Promise<void>
  list(): Promise<BridgeCronJob[]>
  /** Subscribe to this plugin's own fired jobs. Returns the unsubscribe function. */
  onTrigger(callback: (jobId: string) => void): () => void
}

/**
 * `Omniscio.commands` — receive the manifest commands the person invokes
 * (keyboard shortcut, command palette or a menu row).
 *
 * The host also sends a few commands of its own here. `panelVisibility`
 * carries `{ visible: boolean }`: Omniscio keeps a plugin screen loaded while
 * another view is in front, and your page cannot see that from
 * `document.visibilityState`, so pause timers and animations while `visible`
 * is false. It arrives on every page load and on every change, from a host
 * that knows whether your screen is on view; a host that does not know sends
 * nothing, so keep your own checks as the fallback.
 */
export interface BridgeCommands {
  /** Returns the unsubscribe function. */
  onCommand(
    callback: (command: string, payload: Record<string, unknown>) => unknown
  ): () => void
}

/**
 * `Omniscio.keybindings` — bind a shortcut to one of your manifest commands.
 *
 * A shortcut another plugin already holds is refused rather than stolen, which
 * is what the `registered` flag in the result reports.
 */
export interface BridgeKeybindings {
  register(
    shortcut: string,
    commandId: string
  ): Promise<{ registered: boolean }>
  /** Succeeds whether or not the shortcut was yours. */
  unregister(shortcut: string): Promise<void>
  /** Fires when a registered shortcut is pressed. Returns the unsubscribe function. */
  onCommand(callback: (commandId: string) => void): () => void
}

/** Options for {@link BridgeTray.addMenuItem}. */
export interface BridgeTrayMenuItem {
  id: string
  label: string
  /** An icon name from the SDK's drawable set. */
  icon?: string
  position?: 'top' | 'bottom'
}

/**
 * `Omniscio.tray` — add rows to the person's tray menu, shown under this
 * plugin's name. Items belong to the plugin and disappear when it is disabled.
 *
 * It also opens the small window beside the tray that shows the page you
 * declared as `ui.trayPopup` in your manifest. The window closes itself when the
 * person looks away or presses Escape, and it never reopens at launch.
 */
export interface BridgeTray {
  addMenuItem(item: BridgeTrayMenuItem): Promise<void>
  removeMenuItem(itemId: string): Promise<void>
  updateMenuItem(
    itemId: string,
    fields: { label?: string; enabled?: boolean; checked?: boolean }
  ): Promise<void>
  /** Opens your declared popup beside the tray, or brings it forward if it is already open. */
  openPopup(): Promise<void>
  /** Closes your popup if it is open. */
  closePopup(): Promise<void>
  /** Fires when the person clicks one of your rows. Returns the unsubscribe function. */
  onMenuItemClick(callback: (itemId: string) => void): () => void
}

/**
 * `Omniscio.window` — open one of your OWN pages in a separate window.
 *
 * The key names a page you declared under `ui.windows` in your manifest; a key
 * you did not declare is refused and no window appears. Set that declaration's
 * `alwaysOnTop` to true to keep the window above other windows. The window runs
 * on your plugin's own origin and session, so it shares storage with your panel,
 * cannot open further windows and cannot navigate away from your origin.
 *
 * It remembers where the person last moved and sized it, and it never reopens by
 * itself when Omniscio restarts. Your plugin hears `window:closed` with the
 * window's key once it closes, and `window:visibility` with `{ key, state }`
 * when the window is `shown`, `hidden`, `minimized`, `restored` or `closed`.
 *
 * A declaration with `floating: true` (first-party plugins only) opens one small
 * frameless window that stays on top and never takes keyboard focus on open.
 * `setBounds` moves and resizes it and `focus` gives it the keyboard. Omniscio asks
 * Windows to leave it out of screen captures. That is best effort, never proof that the
 * window is private: Remote Desktop viewers still see the window, Windows 10 before
 * version 2004 shows it as a black box, its title and what accessibility readers read
 * are not covered, macOS screen capture can still record it
 * and Linux has no capture exclusion.
 * Omniscio does not ask for the window on every macOS Space. On Windows it may appear on
 * every virtual desktop. A window opened or moved while you are presenting can appear on
 * the shared screen. `captureProtected` answers `true` only
 * when the exclusion was requested on Windows without an error. Do not decide to show
 * private content on that answer alone.
 */
export interface BridgeWindow {
  /** Opens your declared window, or brings it forward if it is already open. */
  open(key: string): Promise<'opened' | 'already-open' | 'refused'>
  /** Closes your declared window if it is open. */
  close(key: string): Promise<void>
  /** Floating windows only. Absent on an Omniscio that predates it. */
  setBounds?(key: string, bounds: { x?: number; y?: number; width?: number; height?: number }): Promise<void>
  /** Floating windows only. Absent on an Omniscio that predates it. */
  focus?(key: string): Promise<void>
  /**
   * Floating windows only. `true` means the window is open and its exclusion from screen
   * captures was requested on Windows without an error. It is best effort, not a promise that
   * nobody can see the window. `false` on macOS, on Linux and for a closed window. Absent on an
   * Omniscio that predates it.
   */
  captureProtected?(key: string): Promise<boolean>
}

export type BridgeRunStartResult =
  | { ok: true; heartbeatEveryMs: number; staleAfterMs: number; maxRunMs: number }
  | { ok: false; reason: 'too-many-runs' | 'no-screen' }
  | { ok: false; reason: 'cooling-down'; retryAfterMs: number }

/**
 * `Omniscio.runs` — tell the host a long piece of work is IN PROGRESS on your
 * screen, so the person sees your rows as busy and the row is not reaped as a
 * stuck run.
 *
 * Ungated, because it only keeps the calling plugin's own screen alive and
 * names its own rows. Heartbeat at the interval `start` resolves, and always
 * `finish` when the work ends.
 */
export interface BridgeRuns {
  start(run: {
    /** Your own identifier for the work, stable across heartbeats. */
    runId: string
    /** What the person sees. */
    label: string
    /** Inbox rows this run owns, so they can be cleared when it stops. */
    inboxItemIds?: string[]
    /** Sidebar rows this run owns. */
    sidebarItemIds?: string[]
  }): Promise<BridgeRunStartResult>
  heartbeat(runId: string, opts?: { label?: string }): Promise<{ ok: true } | { ok: false; reason: 'unknown-run' | 'no-screen' }>
  finish(runId: string): Promise<{ ok: true }>
}

/**
 * `Omniscio.runtime` — which Omniscio instance this is. Ungated and read-only.
 */
export interface BridgeRuntime {
  /** `''` for the default install, or the `AMC_INSTANCE_ID` of a named one. */
  getInstanceId(): Promise<{ instanceId: string }>
}

/**
 * `Omniscio.ocr` — read the words out of a picture on this computer. The
 * picture is never uploaded and nothing is spent.
 */
export interface BridgeOcrBox {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface BridgeOcrWord {
  readonly text: string
  readonly box: BridgeOcrBox
  readonly confidence: number | null
}

export interface BridgeOcrLine {
  readonly text: string
  readonly box: BridgeOcrBox
  readonly confidence: number | null
  readonly words: readonly BridgeOcrWord[]
}

export interface BridgeOcr {
  /**
   * Recognise the text in a base64 picture. A picture with no words is a
   * SUCCESS with `text: null` and a `reason`; a malformed argument is the only
   * refusal that throws.
   */
  recognize(opts: { base64: string; mediaType: string }): Promise<{
    text: string | null
    reason: string | null
    language?: string | null
    lines?: readonly BridgeOcrLine[]
  }>
  languages(): Promise<{ languages: string[]; reason: string | null }>
}

/**
 * `Omniscio.overlay` — drive the floating overlay window a plugin's panel can
 * be popped out into. Ungated: it only affects this plugin's own surface.
 */
export interface BridgeOverlay {
  /** Whether the person can click THROUGH the overlay to the app below it. */
  setClickable(clickable: boolean): void
  onBoundsChange(callback: (bounds: { width: number; height: number }) => void): () => void
  onInsetChange(
    callback: (insets: { top: number; bottom: number; left: number; right: number }) => void
  ): () => void
  onVisibilityChange(callback: (visible: boolean) => void): () => void
}

/**
 * `Omniscio.rpc` — your panel's request channel to your OWN background worker.
 * The worker registers handlers with `ctx.rpc.handle`, and nothing outside your
 * plugin can reach them.
 *
 * Optional: absent before Omniscio v0.1.92 — check for it rather than assuming.
 */
export interface BridgeRpc {
  call(method: string, ...args: unknown[]): Promise<unknown>
}

/** The host's UI language and formatting locale, as {@link BridgeLocale.onChange} reports it. */
export interface BridgeLocaleValue {
  /** The UI language tag, such as `en` or `pt-BR`. */
  uiLanguage: string
  /** The locale dates and numbers are formatted in. */
  formattingLocale: string
  dir: 'ltr' | 'rtl'
  /** The host's IANA time zone, when it knows one. */
  timeZone?: string
}

/**
 * `Omniscio.locale` — the person's UI language and formatting locale. Read-only
 * and ungated; a change fires the subscriber.
 */
export interface BridgeLocale {
  /** Fires when the person changes either setting. Returns the unsubscribe function. */
  onChange(callback: (locale: BridgeLocaleValue) => void): () => void
}

/** The release-center lane {@link BridgeRelease.read} answers about. */
export type BridgeReleaseLane = 'readiness' | 'inFlight' | 'rollout' | 'sites'

/** The overall colour a release lane reports. */
export type BridgeReleaseState = 'green' | 'amber' | 'red' | 'unknown'

/** How one release lane line is drawn. */
export type BridgeReleaseTone = 'neutral' | 'good' | 'warn' | 'bad' | 'unknown'

/** One labelled number in a release lane. */
export interface BridgeReleaseItem {
  label: string
  value: string
  tone?: BridgeReleaseTone
}

/** One link a release lane offers. */
export interface BridgeReleaseLink {
  label: string
  url: string
}

/** One lane of the release center, as {@link BridgeRelease.read} answers. */
export interface BridgeReleaseLaneResult {
  state: BridgeReleaseState
  /** ISO timestamp of the data this answer was built from. */
  asOf: string
  headline: string
  items: BridgeReleaseItem[]
  links: BridgeReleaseLink[]
  notes: string[]
}

/**
 * `Omniscio.release` — read one lane of the release center. Only the bundled
 * `release-center` plugin may call it; every other plugin is refused.
 * Optional: absent on an Omniscio that predates the release center.
 */
export interface BridgeRelease {
  read(input: { lane: BridgeReleaseLane }): Promise<BridgeReleaseLaneResult>
}

/** One lane a tracked pull request can sit in. */
export type BridgePrMergingLane =
  | 'evaluating'
  | 'ready'
  | 'in-train'
  | 'needs-fix'
  | 'needs-you'
  | 'landed'
  | 'closed'

/** Which authority owns the trunk (local, GitHub, unenrolled, or unknown). */
export type BridgePrMergingTrunkAuthority = 'local' | 'github' | 'unenrolled' | 'unknown'

/** How merging executes: never, on a cloud box, or read-only shadow. */
export type BridgePrMergingExecutionMode = 'always-on-cloud' | 'desktop-only' | 'read-only-shadow'

/** One tracked pull request, as {@link BridgePrMerging.read} answers. */
export interface BridgePrMergingRow {
  prNumber: number
  title: string
  author: string
  headSha: string
  baseRef: string
  lane: BridgePrMergingLane
  rawStage: string
  waitingOn: string
  updatedAt: string
  ageMs: number
  url: string
  riskFlags: string[]
  overlapCount: number
}

/** The merge policy the repository states, or that none is configured. */
export interface BridgePrMergingPolicySummary {
  configured: boolean
  source: string
  mergingEnabled: boolean | null
}

/** One page of the read-only PR merging snapshot. */
export interface BridgePrMergingSnapshot {
  asOf: string
  repoLabel: string
  trunkAuthority: BridgePrMergingTrunkAuthority
  executionMode: BridgePrMergingExecutionMode
  readOnlyShadow: true
  countsByLane: Record<BridgePrMergingLane, number>
  oldestEligibleAgeMs: number | null
  oldestUnresolvedAgeMs: number | null
  rows: BridgePrMergingRow[]
  totalCount: number
  nextCursor: string | null
  stale: boolean
  lastTickAt: string | null
  policySummary: BridgePrMergingPolicySummary
}

/** What {@link BridgePrMerging.read} may ask for. */
export interface BridgePrMergingQuery {
  lane?: BridgePrMergingLane
  search?: string
  cursor?: string
  limit?: number
  repo?: string
}

/** One decision a person can record for a pull request. */
export type BridgePrMergingDecisionKind = 'approve' | 'hold' | 'withdraw'

/** What {@link BridgePrMerging.decide} may ask for. */
export interface BridgePrMergingDecisionRequest {
  prNumber: number
  headSha: string
  targetBranch: string
  kind: BridgePrMergingDecisionKind
  reason?: string
}

/** What {@link BridgePrMerging.decide} answers. */
export interface BridgePrMergingDecisionResult {
  ok: boolean
  decisionId?: string
  kind?: BridgePrMergingDecisionKind
  replayed?: boolean
  code?: string
  message: string
}

/** One broker action a person can run for a pull request. */
export type BridgePrMergingBrokerAction =
  | 'hold'
  | 'release-hold'
  | 'revoke'
  | 'approve-and-merge'

/** What {@link BridgePrMerging.execute} may ask for. */
export interface BridgePrMergingBrokerActionRequest {
  action: BridgePrMergingBrokerAction
  repoId: string
  repoFullName: string
  targetBranch: string
  prNumber: number
  headSha: string
  effectivePolicyDigest?: string
  reason?: string
  decisionId?: string
}

/** What {@link BridgePrMerging.execute} answers. */
export interface BridgePrMergingBrokerActionResult {
  ok: boolean
  action: BridgePrMergingBrokerAction
  code?: string
  message: string
  decisionId?: string
  mergeCommitSha?: string
  outboxId?: string
}

export type BridgePrMergingOnboardAction = 'connect-repo' | 'create-starter-policy'

export interface BridgePrMergingOnboardRequest {
  action: BridgePrMergingOnboardAction
  repoFullName: string
  openBrowser?: boolean
  baseRef?: string
}

export interface BridgePrMergingOnboardResult {
  ok: boolean
  action: BridgePrMergingOnboardAction
  status: 'connected' | 'needs-github-install' | 'committed' | 'pr-opened' | 'already-exists' | 'error'
  repoFullName: string
  message: string
  code?: string
  installUrl?: string
  defaultBranch?: string
  branch?: string
  prNumber?: number
  prUrl?: string
}

/** Why a mirror read went to GitHub instead of being answered by the mirror. */
export type BridgePrMergingMirrorReadReason =
  | 'stale'
  | 'incomplete-copy'
  | 'not-in-mirror'
  | 'unsupported-question'
  | 'more-pages'
  | 'needs-mergeable'
  | 'no-grant'
  | 'timeout'
  | 'mirror-error'
  | 'safety-check'
  | 'github-timeout'
  | 'github-refused'

/** Mirror read counts for one computer over the last hour. */
export interface BridgePrMergingMirrorReadStats {
  windowMs: number
  answered: number
  eligible: number
  topReason: BridgePrMergingMirrorReadReason | null
  reasons: Partial<Record<BridgePrMergingMirrorReadReason, number>>
}

/** One computer's GitHub mirror status, as {@link BridgePrMerging.mirrorComputers} answers. */
export interface BridgePrMergingMirrorRow {
  computerId: string
  name: string
  isThisComputer: boolean
  state: 'ok' | 'needs-update' | 'offline'
  mode: string | null
  signedIn: boolean | null
  lastCheckAt: number | null
  stats: BridgePrMergingMirrorReadStats | null
}

/** What {@link BridgePrMerging.mirrorComputers} answers. */
export interface BridgePrMergingMirrorComputersResult {
  at: number
  rows: BridgePrMergingMirrorRow[]
}

/**
 * `Omniscio.prMerging` — read one page of the read-only PR merging snapshot,
 * and record one host-confirmed approve, hold or withdraw decision for a pull
 * request, and drive one cloud broker action for it. Only the bundled `pr-merging`
 * plugin may call it; every other plugin
 * is refused. Optional: absent on an Omniscio that predates PR Merging.
 */
export interface BridgePrMerging {
  read(input?: BridgePrMergingQuery): Promise<BridgePrMergingSnapshot>
  decide(input: BridgePrMergingDecisionRequest): Promise<BridgePrMergingDecisionResult>
  execute(input: BridgePrMergingBrokerActionRequest): Promise<BridgePrMergingBrokerActionResult>
  onboard(input: BridgePrMergingOnboardRequest): Promise<BridgePrMergingOnboardResult>
  mirrorComputers(): Promise<BridgePrMergingMirrorComputersResult>
}

/**
 * `window.Omniscio` — the surface a plugin WEBVIEW gets. The same object is
 * also installed as `window.AgentMC`, its name before 3.4.0, so existing
 * plugins keep working. An Omniscio released before the rename only installs
 * `window.AgentMC`; read `window.Omniscio ?? window.AgentMC` to run on both.
 *
 * Every general namespace the host exposes is typed here. The only namespaces
 * still untyped belong to one plugin each (`autohotkey`, `books`, `decks`,
 * `flashcards`, `lms`, `nightytidy2`, `scan`, `shotflow`), and only that plugin
 * may call them.
 *
 * `recording` is deliberately ABSENT: it exists on the backend (`ctx.recording`)
 * and has no webview counterpart at all, so the `Omniscio.recording` this
 * interface used to declare was `undefined` — a `TypeError`, not a bridge error.
 */
/** A file one plugin film produced, named relative to the plugin's own data folder. */
export interface BridgeFilmFile {
  name: string
  bytes: number
}

/** One soundtrack track of a plugin film, named relative to the plugin's own data folder. */
export interface BridgeFilmAudioTrack {
  path: string
  /** 0 to 4; 1 leaves the track at its own level. */
  volume?: number
  /** Seconds to wait before the track starts. */
  startSeconds?: number
}

/** Everything `film.start` needs. Every path is relative to the plugin's own data folder. */
export interface BridgeFilmStartRequest {
  /** The film page: a `.html` or `.htm` file that defines `window.__deckFilm`. */
  page: string
  /** Files the page loads, by relative path. */
  assets?: string[]
  audio?: BridgeFilmAudioTrack[]
  /** 0.5 to 900 seconds. */
  durationSeconds: number
  /** The most the share copy may weigh, in bytes. */
  shareMaxBytes: number
  /** Where inside the plugin's data folder the videos are saved. Defaults to its root. */
  outputDir?: string
  /** The saved files are `<name>-1080p.mp4` and `<name>-share.mp4`. */
  name: string
}

export interface BridgeFilmRefusal {
  ok: false
  /** A sentence a person can read; it never names a host path. */
  reason: string
}

export type BridgeFilmStartResult =
  | { ok: true; jobId: string; queuePosition: number }
  | BridgeFilmRefusal

export type BridgeFilmState =
  | 'queued'
  | 'rendering'
  | 'encoding'
  | 'sharing'
  | 'done'
  | 'failed'
  | 'cancelled'

export type BridgeFilmStatusResult =
  | {
      ok: true
      state: BridgeFilmState
      /** 0 to 1. */
      progress: number
      queuePosition?: number
      files?: BridgeFilmFile[]
      reason?: string
    }
  | BridgeFilmRefusal

/**
 * Make MP4 videos from a film page. Requires `film`. The page runs in a sealed window: it
 * cannot reach the internet, and it can only read the page and the assets named here.
 * One video per plugin at a time; a second job is refused while the first runs or waits.
 */
export interface BridgeFilm {
  start(request: BridgeFilmStartRequest): Promise<BridgeFilmStartResult>
  status(request: { jobId: string }): Promise<BridgeFilmStatusResult>
  cancel(request: { jobId: string }): Promise<{ ok: true } | BridgeFilmRefusal>
  /** Show the finished 1080p copy in the person's file manager. Resolves `false`-shaped until the
   *  job is done; the host finds the file itself, so no path is ever named here. */
  reveal(request: { jobId: string }): Promise<{ ok: true } | BridgeFilmRefusal>
}

export interface Omniscio {
  storage: BridgeStorage
  db: PluginDb
  settings: BridgeSettings
  events: BridgeEvents
  theme: BridgeTheme
  toast: PluginToast
  session: BridgeSession
  sessionsPane: BridgeSessionsPane
  ai: BridgeAi
  export: BridgeExport
  /** See {@link BridgePrint}. */
  print: BridgePrint
  project: BridgeProject
  sidebar: PluginSidebar
  assets: BridgeAssets
  inbox: BridgeInbox
  /** One method — see {@link BridgeAuth}. NOT the backend's `PluginAuth`. */
  auth: BridgeAuth
  documents: BridgeDocuments
  // These four are webview-ONLY. The host builds its backend context without
  // them, so they are reachable here and NOT via `ctx`. See the note on
  // `PluginContext` in ./context.ts.
  tts: PluginTts
  stt: BridgeStt
  sessionHistory: PluginSessionHistory
  firebase: PluginFirebase
  spend: PluginSpend
  /** Requires `performance.read`. See {@link PluginPerformance}. */
  performance: PluginPerformance
  credits: PluginCredits
  marketing: PluginMarketing
  /** Optional: absent before Omniscio v0.1.92. See {@link BridgeBackend}. */
  backend?: BridgeBackend
  /** Optional: absent before Omniscio v0.1.89. See {@link BridgeHost}. */
  host?: BridgeHost
  /** A backend has `ctx.widget` too, without `action`. See {@link BridgeWidget}. */
  widget: BridgeWidget
  /** See {@link BridgeHttp}. */
  http: BridgeHttp
  /** Requires `boards.read`. See {@link BridgeBoards}. */
  boards: BridgeBoards
  /** Requires `boards.link`. See {@link BridgeBoardLinks}. */
  boardLinks: BridgeBoardLinks
  tasks: BridgeTasks
  sessionControl: BridgeSessionControl
  vault: BridgeVault
  calendar: BridgeCalendar
  teamChat: BridgeTeamChat
  /** Requires `handoff`. See {@link BridgeHandoff}. */
  handoff: BridgeHandoff
  /** See {@link BridgeClipboard}. */
  clipboard: BridgeClipboard
  /** See {@link BridgeConfirm}. */
  confirm: BridgeConfirm
  /** Requires `approvals`. See {@link BridgeApprovals}. */
  approvals: BridgeApprovals
  /** Requires `members.read`; `invite` and `remove` also need `members.manage`. See {@link BridgeMembers}. */
  members: BridgeMembers
  /** Requires `navigation`. See {@link BridgeNavigation}. */
  navigation: BridgeNavigation
  /** Requires `notifications`. See {@link BridgeNotifications}. */
  notifications: BridgeNotifications
  /** Requires `system` and a manifest command list. See {@link BridgeProcess}. */
  process: BridgeProcess
  profile: BridgeProfile
  /** Requires `firebase`. See {@link BridgeShare}. */
  share: BridgeShare
  /** Requires `app.reads`. See {@link BridgeAppReads}. */
  appReads: BridgeAppReads
  /** Built-in ERP modules only. See {@link BridgeErp}. */
  erp: BridgeErp
  /** Requires `docs.publish`. See {@link BridgeDocsPublish}. */
  docsPublish: BridgeDocsPublish
  /** Requires `sharedReview`. See {@link BridgeSharedReview}. */
  sharedReview: BridgeSharedReview
  /** Requires `localSigning`. See {@link BridgeLocalSigning}. */
  localSigning: BridgeLocalSigning
  overlayCards?: PluginOverlayCards
  snip?: BridgeSnip
  phoneUpload?: BridgePhoneUpload
  /** See {@link BridgeShell}. */
  shell: BridgeShell
  /** Optional: absent on hosts that predate plugin usage counts. See {@link PluginUsage}. */
  usage?: PluginUsage
  /** Optional: absent on hosts without the 'model-picker' token. See {@link BridgeModelPicker}. */
  modelPicker?: BridgeModelPicker
  /** Optional: absent on hosts without the 'session-launcher' token. See {@link BridgeSessionLauncher}. */
  sessionLauncher?: BridgeSessionLauncher
  reports?: BridgeReports
  /** Requires `feedback`. See {@link BridgeFeedback}. */
  feedback: BridgeFeedback
  /** Requires `live`. See {@link BridgeLive}. */
  live: BridgeLive
  /** Requires `appCloner`, which only the bundled App Cloner plugin is granted. See {@link PluginAppCloner}. */
  appCloner?: BridgeAppCloner
  friction?: BridgeFriction
  /** Only the bundled `release-center` plugin may call this. See {@link BridgeRelease}. */
  release?: BridgeRelease
  /** Only the bundled `pr-merging` plugin may call this. See {@link BridgePrMerging}. */
  prMerging?: BridgePrMerging
  /** Requires `limits`. See {@link PluginLimits}. */
  limits: PluginLimits
  /** See {@link BridgeFs}. */
  fs: BridgeFs
  /** Requires `secrets`. See {@link BridgeSecrets}. */
  secrets: BridgeSecrets
  /** Requires `cron`. See {@link BridgeCron}. */
  cron: BridgeCron
  /** See {@link BridgeCommands}. */
  commands: BridgeCommands
  /** See {@link BridgeKeybindings}. */
  keybindings: BridgeKeybindings
  /** See {@link BridgeTray}. */
  tray: BridgeTray
  /** See {@link BridgeWindow}. */
  window: BridgeWindow
  /** See {@link BridgeRuns}. */
  runs: BridgeRuns
  /** See {@link BridgeRuntime}. */
  runtime: BridgeRuntime
  /** See {@link BridgeOcr}. */
  ocr: BridgeOcr
  /** See {@link BridgeOverlay}. */
  overlay: BridgeOverlay
  /** Optional: absent before Omniscio v0.1.92. See {@link BridgeRpc}. */
  rpc?: BridgeRpc
  /** See {@link BridgeLocale}. */
  locale: BridgeLocale
  /** Requires `film`. See {@link BridgeFilm}. */
  film: BridgeFilm
}

/** @deprecated Renamed to {@link Omniscio} in 3.4.0. The same type; kept so existing plugins compile. */
export type AgentMC = Omniscio

declare global {
  interface Window {
    Omniscio: Omniscio
    /** @deprecated Read `window.Omniscio`. The same object, kept so existing plugins keep working. */
    AgentMC: Omniscio
  }
}
