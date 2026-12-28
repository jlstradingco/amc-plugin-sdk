import { describe, it, expect } from 'vitest'
import { validateManifest } from '../validators/manifest'
import type { PluginBusinessCommand } from '../types/manifest'

const BASE_MANIFEST = {
  plugin: {
    id: 'biz-reads',
    name: 'Reads',
    version: '1.0.0',
    author: 'Test Author',
    description: 'A business module for business command field checks',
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

const COMMAND_PATH = 'business.commands.reads.build'

function manifestWithCommand(fields: Record<string, unknown> = {}) {
  return {
    ...BASE_MANIFEST,
    business: {
      schema: 1,
      namespace: 'reads',
      commands: {
        'reads.build': { version: '1', risk: 'reversible', ...fields },
      },
    },
  }
}

function manifestWithParams(params: unknown, fields: Record<string, unknown> = {}) {
  return manifestWithCommand({ params, ...fields })
}

function param(overrides: Record<string, unknown> = {}) {
  return {
    name: 'amount',
    kind: 'integer',
    required: true,
    note: 'Gross amount',
    ...overrides,
  }
}

const errorsText = (manifest: unknown): string => validateManifest(manifest).errors.join('\n')

describe('SDK business command summary and params match the host', () => {
  it('accepts a manifest that omits summary and params', () => {
    const result = validateManifest(manifestWithCommand())
    expect(result.errors).toEqual([])
    expect(result.manifest?.business?.commands?.['reads.build']).toEqual({
      version: '1',
      risk: 'reversible',
    })
  })

  it('accepts every modern param kind', () => {
    const modern = [
      'text',
      'long_text',
      'integer',
      'decimal',
      'money',
      'quantity',
      'date',
      'datetime',
      'boolean',
      'enum',
      'reference',
      'text_list',
      'reference_list',
      'url',
      'email',
      'phone',
      'rating',
      'progress',
      'date_range',
      'checklist',
      'location',
      'person',
      'person_list',
      'files',
      'list',
      'object',
    ].map((kind, index) => ({
      name: `p${index}`,
      kind,
      required: index % 2 === 0,
      ...(index === 0 ? { note: 'First parameter' } : {}),
    }))
    const modernResult = validateManifest(
      manifestWithCommand({ summary: 'Builds the reads', params: modern })
    )
    expect(modernResult.errors).toEqual([])
    expect(modernResult.manifest?.business?.commands?.['reads.build']?.params).toEqual(modern)
  })

  it('refuses legacy key and legacy kind names', () => {
    const legacyKey = errorsText(manifestWithParams([{ key: 'amount', kind: 'text', required: true }]))
    expect(legacyKey).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0\\.name: `, 'm'))
    expect(legacyKey).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0: `, 'm'))
    for (const kind of ['number', 'id']) {
      const legacyKind = errorsText(manifestWithParams([{ name: 'amount', kind, required: true }]))
      expect(legacyKind).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0\\.kind: `, 'm'))
    }
  })

  it.each([
    ['one character', 'A', true],
    ['140 characters', 'A'.repeat(140), true],
    ['empty', '', false],
    ['141 characters', 'A'.repeat(141), false],
    ['non-string', 42, false],
  ])('summary %s is %s', (_name, summary, valid) => {
    const manifest = manifestWithCommand({ summary })
    const result = validateManifest(manifest)
    expect(result.valid, errorsText(manifest)).toBe(valid)
    if (!valid) expect(errorsText(manifest)).toMatch(new RegExp(`^${COMMAND_PATH}\\.summary: `, 'm'))
  })

  it.each([
    ['empty list', [], true],
    ['50 entries', Array.from({ length: 50 }, (_, index) => param({ name: `p${index}` })), true],
    ['51 entries', Array.from({ length: 51 }, (_, index) => param({ name: `p${index}` })), false],
    ['non-array', {}, false],
  ])('params %s is %s', (_name, params, valid) => {
    const manifest = manifestWithParams(params)
    const result = validateManifest(manifest)
    expect(result.valid, errorsText(manifest)).toBe(valid)
    if (!valid) expect(errorsText(manifest)).toMatch(new RegExp(`^${COMMAND_PATH}\\.params: `, 'm'))
  })

  it.each([
    ['one character', 'a', true],
    ['120 characters', 'a'.repeat(120), true],
    ['empty', '', false],
    ['121 characters', 'a'.repeat(121), false],
  ])('param name %s is %s', (_name, name, valid) => {
    const manifest = manifestWithParams([{ name, kind: 'integer', required: true }])
    const result = validateManifest(manifest)
    expect(result.valid, errorsText(manifest)).toBe(valid)
    if (!valid) {
      expect(errorsText(manifest)).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0\\.name: `, 'm'))
    }
  })

  it.each(['integer', 'reference', 'long_text', 'decimal', 'money', 'quantity', 'datetime', 'enum', 'url', 'person'])(
    'accepts modern param kind %s',
    (kind) => {
      expect(validateManifest(manifestWithParams([{ name: 'amount', kind, required: true }])).errors).toEqual([])
    }
  )
  it('rejects an unknown param kind at the nested path', () => {
    const text = errorsText(manifestWithParams([param({ kind: 'blob' })]))
    expect(text).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0\\.kind: `, 'm'))
  })

  it.each([
    ['true', true, true],
    ['false', false, true],
    ['missing', undefined, false],
    ['non-boolean', 'yes', false],
  ])('param required %s is %s', (_name, required, valid) => {
    const spec =
      required === undefined ? { name: 'amount', kind: 'integer' } : param({ required })
    const manifest = manifestWithParams([spec])
    const result = validateManifest(manifest)
    expect(result.valid, errorsText(manifest)).toBe(valid)
    if (!valid) {
      expect(errorsText(manifest)).toMatch(
        new RegExp(`^${COMMAND_PATH}\\.params\\.0\\.required: `, 'm')
      )
    }
  })

  it.each([
    ['omitted', undefined, true],
    ['one character', 'A', true],
    ['500 characters', 'A'.repeat(500), true],
    ['empty', '', false],
    ['501 characters', 'A'.repeat(501), false],
    ['non-string', 7, false],
  ])('param note %s is %s', (_name, note, valid) => {
    const spec = note === undefined ? { name: 'amount', kind: 'integer', required: true } : param({ note })
    const manifest = manifestWithParams([spec])
    const result = validateManifest(manifest)
    expect(result.valid, errorsText(manifest)).toBe(valid)
    if (!valid) {
      expect(errorsText(manifest)).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0\\.note: `, 'm'))
    }
  })

  it('rejects an extra key inside a param spec and on the command', () => {
    const paramText = errorsText(manifestWithParams([param({ extra: true })]))
    expect(paramText).toMatch(new RegExp(`^${COMMAND_PATH}\\.params\\.0: `, 'm'))
    expect(paramText).toContain('Unrecognized key')

    const commandText = errorsText(manifestWithCommand({ extra: true }))
    expect(commandText).toMatch(new RegExp(`^${COMMAND_PATH}: `, 'm'))
    expect(commandText).toContain('Unrecognized key')
  })

  it('keeps host-loose cases accepted', () => {
    const loose = [
      manifestWithParams([]),
      manifestWithParams([param({ name: 'dup' }), param({ name: 'dup', kind: 'text', required: false })]),
      manifestWithCommand({ summary: ' ' }),
      manifestWithCommand({ summary: '1' }),
      manifestWithParams([param({ name: ' ' })]),
      manifestWithParams([param({ note: ' ' })]),
      manifestWithCommand({ target: { param: 'party' }, params: [param({ name: 'other' })] }),
    ]
    for (const manifest of loose) expect(validateManifest(manifest).errors).toEqual([])
  })

  it('types summary and params on PluginBusinessCommand', () => {
    const command: PluginBusinessCommand = {
      version: '1',
      risk: 'reversible',
      summary: 'Builds the reads',
      params: [{ name: 'amount', kind: 'integer', required: true, note: 'Gross amount' }],
    }
    expect(command.params?.[0]?.kind).toBe('integer')
  })
})
