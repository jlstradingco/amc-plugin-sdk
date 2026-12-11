import { describe, it, expect } from 'vitest'
import { createWatchRunner } from '../commands/install.js'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate: () => boolean, timeoutMs = 1_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for the condition')
    await sleep(2)
  }
}

describe('createWatchRunner', () => {
  it('debounces a burst of edits into one run', async () => {
    let runs = 0
    const runner = createWatchRunner(async () => {
      runs += 1
    }, 5)

    runner.request()
    runner.request()
    runner.request()

    await waitFor(() => runs === 1)
    await sleep(20)
    expect(runs).toBe(1)
    runner.stop()
  })

  it('never drops an edit that lands while a build is in flight', async () => {
    let runs = 0
    let release = (): void => undefined
    const inFlight = new Promise<void>((resolve) => {
      release = resolve
    })
    const runner = createWatchRunner(async () => {
      runs += 1
      if (runs === 1) await inFlight
    }, 1)

    runner.request()
    await waitFor(() => runs === 1)

    runner.request()
    await sleep(10)
    expect(runs).toBe(1)

    release()
    await waitFor(() => runs === 2)
    await sleep(20)
    expect(runs).toBe(2)
    runner.stop()
  })

  it('cancels a pending run when the watcher stops', async () => {
    let runs = 0
    const runner = createWatchRunner(async () => {
      runs += 1
    }, 20)

    runner.request()
    runner.stop()
    await sleep(40)
    expect(runs).toBe(0)
  })
})
