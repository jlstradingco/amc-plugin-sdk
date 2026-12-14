import { describe, it, expect } from 'vitest'
import { validateManifest } from '../validators/manifest.js'
import type { PluginManifest } from '../types/manifest.js'

const baseManifest = {
  plugin: {
    id: 'my-plugin',
    name: 'My Plugin',
    version: '1.0.0',
    author: 'Test Author',
    description: 'A test plugin',
    icon: 'zap',
    category: 'productivity',
    license: { type: 'free' },
  },
  settings: [],
  storage: { collections: {} },
  sdkVersion: '2.0.0',
} satisfies PluginManifest

const errorsOf = (aiCostLabels: unknown): string =>
  validateManifest({ ...baseManifest, aiCostLabels }).errors.join('\n')

describe('aiCostLabels (host: up to 16 labels of 1-32 a-z, 0-9 or -)', () => {
  it('accepts and keeps a label list, and is a published type field', () => {
    const manifest = { ...baseManifest, aiCostLabels: ['rows', 'cell-fill'] } satisfies PluginManifest
    const result = validateManifest(manifest)

    expect(result.errors).toEqual([])
    expect(result.manifest?.aiCostLabels).toEqual(['rows', 'cell-fill'])
  })

  it.each([
    ['an upper-case label', ['Rows']],
    ['a label past 32 characters', ['x'.repeat(33)]],
    ['an empty label', ['']],
    ['17 labels', Array.from({ length: 17 }, (_, i) => `l${i}`)],
  ])('refuses %s', (_label, labels) => {
    expect(errorsOf(labels)).toMatch(/^aiCostLabels/m)
  })
})
