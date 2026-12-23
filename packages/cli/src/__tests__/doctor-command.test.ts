import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { readInstalledSdk } from '../commands/doctor.js'
import { requestAmcControl } from '../lib/amc-host.js'

const roots: string[] = []

function workspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-doctor-'))
  roots.push(root)
  return root
}

function writePackage(root: string, name: string, version: string): void {
  const dir = path.join(root, 'node_modules', ...name.split('/'))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }))
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('readInstalledSdk', () => {
  it('finds an SDK installed in a parent workspace folder', () => {
    const root = workspace()
    writePackage(root, '@omniscio/plugin-sdk', '4.2.1')
    const plugin = path.join(root, 'packages', 'my-plugin')
    fs.mkdirSync(plugin, { recursive: true })
    expect(readInstalledSdk(plugin)).toEqual({ name: '@omniscio/plugin-sdk', version: '4.2.1' })
  })

  it('prefers the plugin-local install over the parent one', () => {
    const root = workspace()
    writePackage(root, '@omniscio/plugin-sdk', '4.2.1')
    const plugin = path.join(root, 'plugins', 'my-plugin')
    writePackage(plugin, '@omniscio/plugin-sdk', '4.3.0')
    expect(readInstalledSdk(plugin)).toEqual({ name: '@omniscio/plugin-sdk', version: '4.3.0' })
  })

  it('returns null when no SDK is installed anywhere above the folder', () => {
    const root = workspace()
    expect(readInstalledSdk(root)).toBeNull()
  })
})

describe('requestAmcControl', () => {
  it('marks a reply that timed out so the caller can say so', async () => {
    const reply = await requestAmcControl({
      route: '/projects',
      timeoutMs: 10,
      fetchImpl: (async () => {
        const err = new Error('The operation was aborted due to timeout')
        err.name = 'TimeoutError'
        throw err
      }) as unknown as typeof fetch
    })
    expect(reply.ok).toBe(false)
    expect(reply.status).toBe(0)
    expect(reply.timedOut).toBe(true)
  })

  it('does not mark a refused connection as a timeout', async () => {
    const reply = await requestAmcControl({
      route: '/projects',
      timeoutMs: 10,
      fetchImpl: (async () => {
        throw new TypeError('fetch failed')
      }) as unknown as typeof fetch
    })
    expect(reply.ok).toBe(false)
    expect(reply.timedOut).toBeUndefined()
  })
})
