# Ads Ledger

Call the shared spend ledger from a plugin backend through the host's narrow first-party bridge.

<ApiGate namespace="adsLedger" />

`ctx.adsLedger` is available in the background worker only and is reserved to the bundled Search
Ads plugin (`ownerPlugin: 'search-ads'`). Its gate requires no permission. The worker refuses a
call from any other plugin before any network request, and that rejection carries no error code.
After that, the host also checks that the caller is the first-party `search-ads` plugin before it
sends anything. Declaring permissions does not open it to a third-party plugin. The bridge is
optional on the type (`PluginContext.adsLedger?: PluginAdsLedger`); check it before calling.

The host adds the signed-in person's Firebase ID token in main and sends the request to the
Omniscio-owned first-party functions host; the plugin never receives a bearer token or an arbitrary
URL. Each call has a 15-second timeout and refuses redirects.

## Types

```typescript
interface PluginAdsLedger {
  call(
    callName:
      | 'adsLedgerReserve'
      | 'adsLedgerRelease'
      | 'adsLedgerSettle'
      | 'adsLedgerCreateBrand'
      | 'adsLedgerSetLimits'
      | 'adsLedgerSetStop'
      | 'adsLedgerClearStop'
      | 'adsLedgerRecordSpend'
      | 'adsLedgerReadLimits'
      | 'adsLedgerCheckCeiling'
      | 'adsLedgerClearHolds'
      | 'adsLedgerSetChannelDisconnected',
    data: Record<string, unknown>
  ): Promise<unknown>
}
```

## Methods

### `call(callName, data): Promise<unknown>`

Sends one call to the named shared spend ledger cloud function and resolves with its `result` value.
`callName` must be one of the twelve names in the type above; `data` must be a plain object and is
forwarded as the callable's `data` field. Any other name or non-object `data` is refused with
`VALIDATION_FAILED` before a request is sent.

The twelve callable names are `adsLedgerReserve`, `adsLedgerRelease`, `adsLedgerSettle`,
`adsLedgerCreateBrand`, `adsLedgerSetLimits`, `adsLedgerSetStop`, `adsLedgerClearStop`,
`adsLedgerRecordSpend`, `adsLedgerReadLimits`, `adsLedgerCheckCeiling`, `adsLedgerClearHolds` and
`adsLedgerSetChannelDisconnected`.

Failures reject with a host error carrying a stable `code`:

| Code | When |
|---|---|
| `AUTH_REQUIRED` | The person is not signed in, the token is rejected, or the callable answers `UNAUTHENTICATED` or `PERMISSION_DENIED`. |
| `VALIDATION_FAILED` | The call name or data shape is refused, or the callable answers `INVALID_ARGUMENT`. |
| `NOT_FOUND` | The callable answers `NOT_FOUND` or the host answers 404. |
| `RATE_LIMITED` | The callable answers `RESOURCE_EXHAUSTED` or the host answers 429. |
| `SERVICE_UNAVAILABLE` | The ledger could not be reached, timed out, answered an unexpected shape, or failed another way. |

## Test harness

`createTestContext({ adsLedger })` accepts a `PluginAdsLedger` double and answers
`ctx.adsLedger.call(name, data)` with it. Without `adsLedger`, `ctx.adsLedger` is absent from the
test context.

```typescript
import { createTestContext } from '@omniscio/plugin-sdk/testing'

async function readLimits() {
  const h = createTestContext({
    adsLedger: {
      call: async (name, data) => ({ call: name, data })
    }
  })
  return h.ctx.adsLedger?.call('adsLedgerReadLimits', { personId: 'p1', brandId: 'b1' })
}
```

## Example

```typescript
import type { PluginContext } from '@omniscio/plugin-sdk'

async function fetchLimits(ctx: PluginContext, personId: string, brandId: string) {
  const ledger = ctx.adsLedger
  if (!ledger) return null
  return ledger.call('adsLedgerReadLimits', { personId, brandId })
}
```
