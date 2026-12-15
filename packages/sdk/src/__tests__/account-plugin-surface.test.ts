import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const CONTEXT = fs.readFileSync(path.join(here, '..', 'types', 'context.ts'), 'utf8')
const GENERATED = path.join(here, '..', 'generated', 'sdk-types.d.ts')

const MEMBERS = [
  'notifyStatusChanged',
  'onEvent',
  'onReconcile',
  'onRelease',
  'onSwitch',
  'provideCredential',
  'provideReadiness',
  'provideStatus'
]

function interfaceBody(source: string, name: string): string | null {
  const at = source.indexOf(`export interface ${name} {`)
  if (at < 0) return null
  const from = source.slice(at)
  const end = from.indexOf('\n}')
  return end > 0 ? from.slice(0, end) : null
}

describe('account add-on surface is typed for authors', () => {
  it('PluginContext offers an optional accounts namespace', () => {
    const ctx = interfaceBody(CONTEXT, 'PluginContext')
    expect(ctx, 'PluginContext must be declared in types/context.ts').not.toBeNull()
    expect(ctx as string).toMatch(/^ {2}accounts\?: PluginAccounts$/m)
  })

  it('PluginAccounts declares exactly the seven handlers plus the change notifier', () => {
    const body = interfaceBody(CONTEXT, 'PluginAccounts')
    expect(body, 'PluginAccounts must be declared in types/context.ts').not.toBeNull()
    const members = [...(body as string).matchAll(/^ {2}([A-Za-z][A-Za-z0-9_]*)\s*\(/gm)].map(
      (match) => match[1] as string
    )
    expect(members.sort()).toEqual([...MEMBERS].sort())
  })

  it('the generated mirror carries accounts as optional beside the base surface', () => {
    expect(
      fs.existsSync(GENERATED),
      'the generated mirror must exist for this guard to bite'
    ).toBe(true)
    const body = interfaceBody(fs.readFileSync(GENERATED, 'utf8'), 'PluginContext')
    expect(body, 'the generated mirror must declare PluginContext').not.toBeNull()
    expect(body).toMatch(/^ {2}"accounts"\?: \{$/m)
  })
})
