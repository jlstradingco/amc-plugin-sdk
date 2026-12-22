import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

interface DevShellManifest {
  version: string
  dependencies: { electron: string }
}

function manifest(): DevShellManifest {
  return JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'))
}

describe('dev-shell package compatibility', () => {
  it('ships at the same version as the SDK', () => {
    const sdk: { version: string } = JSON.parse(
      readFileSync(join(__dirname, '..', '..', '..', 'sdk', 'package.json'), 'utf8')
    )
    expect(manifest().version).toBe(sdk.version)
  })

  it('accepts Electron 39 and the current Electron 44 major without downgrading the app', () => {
    const range = String(manifest().dependencies.electron)
    expect(range).toBe('^39.0.0 || ^44.9.1')
    expect(range.split('||').map((part: string) => part.trim())).toEqual(['^39.0.0', '^44.9.1'])
  })
})
