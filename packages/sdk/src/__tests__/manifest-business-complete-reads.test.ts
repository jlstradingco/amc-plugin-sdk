import { describe, it, expect } from 'vitest'
import { validateManifest } from '../validators/manifest'

const BASE_MANIFEST = {
  plugin: {
    id: 'biz-reads',
    name: 'Reads',
    version: '1.0.0',
    author: 'Test Author',
    description: 'A business module for completeReads checks',
    icon: 'zap',
    category: 'productivity',
    license: { type: 'free' },
  },
  settings: [],
  storage: { collections: {} },
  migrations: [],
  ui: { entryPoint: 'ui/index.html', sidebar: { title: 'Reads', icon: 'zap' } },
  sdkVersion: '^4.0.0',
}

interface BusinessDraft {
  schema: number
  namespace: string
  requires: Record<string, string>
  requests: Record<string, string[]>
  types: Record<string, Record<string, unknown>>
  commands: Record<string, Record<string, unknown>>
}

function businessWith(change: (business: BusinessDraft) => void = () => undefined): BusinessDraft {
  const business: BusinessDraft = {
    schema: 1,
    namespace: 'reads',
    requires: { item: '1' },
    requests: { read: ['purchase.order'] },
    types: {
      source: { kind: 'master', version: '1' },
      derived: {
        kind: 'document',
        version: '1',
        commitment: ['draft', 'issued'],
        completeReads: { command: 'reads.build', types: ['source'] },
      },
    },
    commands: { 'reads.build': { version: '1', risk: 'reversible' } },
  }
  change(business)
  return business
}

function manifestWith(change?: (business: BusinessDraft) => void) {
  return { ...BASE_MANIFEST, business: businessWith(change) }
}

function setCompleteReads(completeReads: unknown) {
  return manifestWith((business) => {
    business.types.derived = { ...business.types.derived, completeReads }
  })
}

const errorsOf = (manifest: unknown): string => validateManifest(manifest).errors.join('\n')

describe('SDK business completeReads validation matches the host', () => {
  it('accepts omitted and valid completeReads declarations and keeps the declaration', () => {
    const omitted = manifestWith((business) => {
      delete business.types.derived.completeReads
    })
    const omittedResult = validateManifest(omitted)
    expect(omittedResult.errors).toEqual([])
    expect(omittedResult.manifest?.business?.types?.derived?.completeReads).toBeUndefined()

    const valid = validateManifest(manifestWith())
    expect(valid.errors).toEqual([])
    expect(valid.manifest?.business?.types?.derived?.completeReads).toEqual({
      command: 'reads.build',
      types: ['source'],
    })
  })

  it.each(['source', 'reads.source', 'purchase.order', 'item.thing'])(
    'accepts a completeReads type reference that is declared, requested or under a required root: %s',
    (reference) => {
      const result = validateManifest(setCompleteReads({ command: 'reads.build', types: [reference] }))
      expect(result.errors).toEqual([])
    }
  )

  it.each(['reads.other', 'other.verb'])(
    'rejects an undeclared completeReads command %s with the host message',
    (command) => {
      expect(errorsOf(setCompleteReads({ command, types: ['source'] }))).toContain(
        `business: type "reads.derived" completeReads names command "${command}", which the manifest does not declare`
      )
    }
  )

  it('rejects an unrelated completeReads type reference with the host message', () => {
    expect(errorsOf(setCompleteReads({ command: 'reads.build', types: ['other.thing'] }))).toContain(
      'business: type "reads.derived" completeReads names "other.thing", which is neither a declared type, a requested type nor a required contract'
    )
  })

  it('reports both an undeclared command and an unrelated type together', () => {
    const errors = errorsOf(setCompleteReads({ command: 'reads.other', types: ['other.thing'] }))
    expect(errors).toContain('type "reads.derived" completeReads names command "reads.other"')
    expect(errors).toContain('type "reads.derived" completeReads names "other.thing"')
  })

  it('accepts 1 and 64 references and rejects 0 and 65 references', () => {
    expect(
      validateManifest(setCompleteReads({ command: 'reads.build', types: ['source'] })).errors
    ).toEqual([])
    expect(
      validateManifest(
        setCompleteReads({ command: 'reads.build', types: Array.from({ length: 64 }, () => 'source') })
      ).errors
    ).toEqual([])
    expect(
      validateManifest(setCompleteReads({ command: 'reads.build', types: [] })).valid
    ).toBe(false)
    expect(
      validateManifest(
        setCompleteReads({ command: 'reads.build', types: Array.from({ length: 65 }, () => 'source') })
      ).valid
    ).toBe(false)
  })

  it('rejects unknown keys on the completeReads object', () => {
    expect(
      validateManifest(
        setCompleteReads({ command: 'reads.build', types: ['source'], extra: true })
      ).valid
    ).toBe(false)
  })

  it.each(['reads.Bad', 'reads.bad!', 'a'.repeat(66)])(
    'rejects malformed completeReads type id %s',
    (typeId) => {
      expect(
        validateManifest(setCompleteReads({ command: 'reads.build', types: [typeId] })).valid
      ).toBe(false)
    }
  )

  it.each(['reads', 'Reads.build', 'reads.Build'])('rejects malformed command %s', (command) => {
    expect(validateManifest(setCompleteReads({ command, types: ['source'] })).valid).toBe(false)
  })

  it('keeps reserved-prefix references that are requested accepted', () => {
    const manifest = manifestWith((business) => {
      business.requests = {
        read: ['purchase.order', 'custom.thing', 'biz.other', 'fin.account'],
      }
      business.types.derived = {
        ...business.types.derived,
        completeReads: {
          command: 'reads.build',
          types: ['custom.thing', 'biz.other', 'fin.account'],
        },
      }
    })
    expect(validateManifest(manifest).errors).toEqual([])
  })

  it('keeps a declared three-segment command accepted and an undeclared one rejected', () => {
    const declared = businessWith((business) => {
      business.commands = {
        'reads.build': { version: '1', risk: 'reversible' },
        'reads.build.extra': { version: '1', risk: 'reversible' },
      }
      business.types.derived = {
        ...business.types.derived,
        completeReads: { command: 'reads.build.extra', types: ['source'] },
      }
    })
    expect(validateManifest({ ...BASE_MANIFEST, business: declared }).errors).toEqual([])

    const undeclared = setCompleteReads({ command: 'reads.build.extra', types: ['source'] })
    expect(errorsOf(undeclared)).toContain(
      'type "reads.derived" completeReads names command "reads.build.extra", which the manifest does not declare'
    )
  })
})
