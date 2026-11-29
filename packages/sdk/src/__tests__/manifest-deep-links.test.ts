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
    license: { type: 'free' }
  },
  settings: [],
  storage: { collections: {} },
  sdkVersion: '2.0.0'
} satisfies PluginManifest

const home = {
  id: 'home',
  label: 'Home',
  description: 'Open the home view.',
  path: 'home',
  example: 'omniscio://plugin/my-plugin/home'
}

const person = {
  id: 'person',
  label: 'A person',
  description: 'Open one person.',
  path: 'person/:personId',
  params: [{ name: 'personId', description: 'The person id.', required: true }],
  mobile: true
}

const withDeepLinks = (deepLinks: unknown) => ({ ...baseManifest, deepLinks })
const errorsOf = (manifest: unknown): string => validateManifest(manifest).errors.join('\n')

describe('deepLinks (host: up to 64 declared plugin routes)', () => {
  it('accepts and keeps a route and a parameterized route', () => {
    const result = validateManifest(withDeepLinks([home, person]))

    expect(result.errors).toEqual([])
    expect(result.manifest?.deepLinks).toEqual([home, person])
  })

  it('is a published type field', () => {
    const manifest = { ...baseManifest, deepLinks: [home] } satisfies PluginManifest

    expect(manifest.deepLinks).toHaveLength(1)
  })

  it('accepts an empty list and an omitted list', () => {
    expect(validateManifest(withDeepLinks([])).errors).toEqual([])
    expect(validateManifest(baseManifest).errors).toEqual([])
  })

  it('accepts an optional mobile flag and an optional example per route', () => {
    const minimal = { id: 'people', label: 'People', description: 'Open people.', path: 'people' }
    const result = validateManifest(withDeepLinks([minimal]))

    expect(result.errors).toEqual([])
    expect(result.manifest?.deepLinks?.[0]).toEqual(minimal)
  })

  it.each([
    ['an upper-case id', { ...home, id: 'Home' }],
    ['an id with a colon', { ...home, id: 'home:view' }],
    ['a path with a space', { ...home, path: 'per son' }],
    ['a path that climbs out', { ...home, path: 'a/../b' }],
    ['a label with a newline', { ...home, label: 'Home\nview' }],
    ['a description past 300 characters', { ...home, description: 'x'.repeat(301) }],
    ['an extra key', { ...home, kind: 'view' }],
    ['a param name starting with a digit', { ...person, params: [{ name: '1x', description: 'd' }] }]
  ])('refuses %s', (_label, entry) => {
    expect(errorsOf(withDeepLinks([entry]))).toMatch(/^deepLinks\./m)
  })

  it('refuses the same id twice', () => {
    expect(errorsOf(withDeepLinks([home, home]))).toMatch(/deepLinks may not list the same id twice/)
  })

  it('refuses more than 64 routes', () => {
    const many = Array.from({ length: 65 }, (_, index) => ({
      ...home,
      id: `route-${index}`,
      path: `route-${index}`
    }))
    expect(errorsOf(withDeepLinks(many))).toMatch(/deepLinks/)
  })

  it('refuses a declared parameter that does not appear in the path', () => {
    const stray = { ...home, params: [{ name: 'personId', description: 'The person id.' }] }
    expect(errorsOf(withDeepLinks([stray]))).toMatch(/^deepLinks\.0\.params/m)
  })

  it('refuses a :param in the path that params does not declare', () => {
    const undeclared = { ...home, path: 'person/:personId' }
    expect(errorsOf(withDeepLinks([undeclared]))).toMatch(/^deepLinks\.0\.path/m)
  })

  it('refuses a deepLinks value that is not a list', () => {
    expect(errorsOf(withDeepLinks({ id: 'home' }))).toMatch(/^deepLinks/m)
  })
})
