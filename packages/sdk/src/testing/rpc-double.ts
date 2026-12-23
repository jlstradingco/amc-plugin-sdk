/**
 * An in-memory stand-in for Omniscio's panel-to-backend channel (`Omniscio.backend.invoke` →
 * `ctx.rpc.handle`), faithful in the ways that change what a plugin sees:
 *
 * - arguments and results make the host's JSON round trip (a `Date` arrives as a string,
 *   `undefined` in an array as `null`, a `BigInt` or cyclic result fails the call);
 * - a handler's error reaches the panel as its message only;
 * - a missing handler, a stopped backend and a backend stopped mid-call fail with the host's own
 *   texts (host master 8d41f0cdf6 — see `__tests__/fixtures/host-mirror.ts`).
 *
 * What it does NOT model: the 240-second host timeout and the 100-calls-in-flight cap.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { PluginCallOrigin, PluginRpc } from '../types/context.js'
import type { BridgeBackend } from '../types/bridge.js'
import { HOST_NON_SERIALIZABLE_TEXT, jsonImage, messageOf } from '../commands/protocol.js'

export interface RpcDouble {
  /** The backend half: `createTestContext({ rpc: double.rpc })` installs it as `ctx.rpc`. */
  readonly rpc: PluginRpc
  /** The panel half: `createCommandClient(name, { backend: double.backend })`. */
  readonly backend: BridgeBackend
  /** Every invoke the panel made, in order, as the backend received it. */
  readonly calls: Array<{ method: string; args: unknown[] }>
  /** Run one backend call as coming from `origin`, as a phone or an older host would. */
  invokeFrom(origin: PluginCallOrigin | null, method: string, ...args: unknown[]): Promise<unknown>
  /** Stop the backend (calls in flight fail as the host fails them), or start it again. */
  setStopped(stopped: boolean): void
}

const NOT_RUNNING = 'Plugin backend is not running'
const STOPPED_MID_CALL = 'Plugin was stopped'
const ARGS_NOT_SERIALISABLE = 'Bridge args not serialisable for backend.invoke'
const DESKTOP_ORIGIN: PluginCallOrigin = Object.freeze({ where: 'desktop' })

/** What the fake host holds between calls. */
interface HostState {
  readonly handlers: Map<string, (...args: unknown[]) => unknown>
  readonly calls: RpcDouble['calls']
  readonly stopListeners: Set<() => void>
  readonly origin: AsyncLocalStorage<PluginCallOrigin | null>
  stopped: boolean
}

export function createRpcDouble(): RpcDouble {
  const origin = new AsyncLocalStorage<PluginCallOrigin | null>()
  const state: HostState = {
    handlers: new Map(),
    calls: [],
    stopListeners: new Set(),
    origin,
    stopped: false,
  }
  return {
    rpc: {
      handle: (method, handler) => {
        state.handlers.set(method, handler)
      },
      removeHandler: (method) => {
        state.handlers.delete(method)
      },
      emit: () => Promise.resolve(),
      callOrigin: () => origin.getStore() ?? null,
    },
    backend: { invoke: (method, ...args) => invokeLikeHost(state, DESKTOP_ORIGIN, method, args) },
    calls: state.calls,
    invokeFrom: (callOrigin, method, ...args) =>
      invokeLikeHost(state, callOrigin, method, args),
    setStopped: (value) => {
      state.stopped = value
      if (value) for (const stop of [...state.stopListeners]) stop()
    },
  }
}

/** One `backend.invoke`, failing and transforming data the way the host does. */
async function invokeLikeHost(
  state: HostState,
  callOrigin: PluginCallOrigin | null,
  method: string,
  args: unknown[]
): Promise<unknown> {
  if (state.stopped) throw new Error(NOT_RUNNING)
  const delivered = deliver(args)
  state.calls.push({ method, args: delivered })
  const handler = state.handlers.get(method)
  if (!handler) throw new Error(`No backend handler registered for '${method}'`)
  const result = await runUntilStopped(
    () => state.origin.run(callOrigin, () => handler(...delivered)),
    state.stopListeners
  )
  try {
    return jsonImage(result)
  } catch {
    throw new Error(HOST_NON_SERIALIZABLE_TEXT)
  }
}

function deliver(args: unknown[]): unknown[] {
  try {
    return jsonImage(args) as unknown[]
  } catch {
    throw new Error(ARGS_NOT_SERIALISABLE)
  }
}

/** The handler's value, its error flattened to a message, or the host's "stopped" failure. */
async function runUntilStopped(call: () => unknown, stopListeners: Set<() => void>): Promise<unknown> {
  let onStop = (): void => {}
  const stoppedMidCall = new Promise<never>((_resolve, reject) => {
    onStop = () => reject(new Error(STOPPED_MID_CALL))
  })
  stopListeners.add(onStop)
  try {
    return await Promise.race([Promise.resolve().then(call), stoppedMidCall])
  } catch (err) {
    throw new Error(messageOf(err))
  } finally {
    stopListeners.delete(onStop)
  }
}
