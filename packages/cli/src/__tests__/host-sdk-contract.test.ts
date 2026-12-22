import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { PLUGIN_PERMISSIONS, validateManifest } from '@omniscio/plugin-sdk'
import { buildManifest } from '../commands/create.js'
import {
  PUBLISHED_BASELINE_PERMISSIONS,
  PUBLISHED_BASELINE_SDK_VERSION,
  PUBLISHED_PERMISSIONS,
  PUBLISHED_SDK_VERSION
} from './fixtures/published-sdk-surface.js'

const HOST_PLUGIN_SDK_VERSION = '4.0.0'
const BARE_VERSION = /^\d+\.\d+\.\d+$/

function hostAcceptsBare(declared: string, hostVersion: string = HOST_PLUGIN_SDK_VERSION): boolean {
  const want = declared.split('.').map(Number)
  const have = hostVersion.split('.').map(Number)
  const firstDiff = have.findIndex((part, i) => part !== want[i])
  return firstDiff === -1 || have[firstDiff] > want[firstDiff]
}

function expectAcceptedByHost(sdkVersion: unknown, hostVersion: string = HOST_PLUGIN_SDK_VERSION): void {
  expect(
    sdkVersion,
    'sdkVersion must be a bare x.y.z - a caret range is "same major only" and breaks on the next host-contract major',
  ).toMatch(BARE_VERSION)
  if (typeof sdkVersion !== 'string') return
  expect(
    hostAcceptsBare(sdkVersion, hostVersion),
    `sdkVersion ${sdkVersion} is newer than the host contract ${hostVersion}`,
  ).toBe(true)
}

function makeManifest(template: 'basic' | 'with-backend' | 'full' | 'webview' | 'widget') {
  return buildManifest({
    id: 'my-plugin',
    displayName: 'My Plugin',
    author: 'Ada Lovelace',
    description: 'Does a useful thing.',
    icon: 'puzzle',
    category: 'productivity',
    tags: ['productivity'],
    template,
  })
}

const TEMPLATES = ['basic', 'with-backend', 'full', 'webview', 'widget'] as const

describe('target host SDK contract', () => {
  it('matches the SDK package version this release stamps', () => {
    const sdkPackagePath = path.resolve(__dirname, '../../../sdk/package.json')
    const sdkVersion: string = JSON.parse(fs.readFileSync(sdkPackagePath, 'utf-8')).version
    expect(sdkVersion).toBe(HOST_PLUGIN_SDK_VERSION)
    expect(PUBLISHED_SDK_VERSION).toBe(HOST_PLUGIN_SDK_VERSION)
  })

  it('still accepts a plugin built against the last published kit, 3.5.0', () => {
    expect(PUBLISHED_BASELINE_SDK_VERSION).toBe('3.5.0')
    expect(PUBLISHED_BASELINE_SDK_VERSION).not.toBe(HOST_PLUGIN_SDK_VERSION)
    expectAcceptedByHost(PUBLISHED_BASELINE_SDK_VERSION)
    expect(hostAcceptsBare(HOST_PLUGIN_SDK_VERSION, PUBLISHED_BASELINE_SDK_VERSION)).toBe(false)
  })

  it('keeps every 3.5.0 permission and matches the published 4.0.0 surface', () => {
    expect(PUBLISHED_PERMISSIONS).toEqual([...PLUGIN_PERMISSIONS])
    for (const permission of PUBLISHED_BASELINE_PERMISSIONS) {
      expect(PLUGIN_PERMISSIONS).toContain(permission)
    }
    const result = validateManifest({
      ...makeManifest('basic'),
      sdkVersion: PUBLISHED_BASELINE_SDK_VERSION,
      permissions: ['auth', 'auth.session', 'inbox'],
    })
    expect(result.errors).toEqual([])
    expect(result.valid).toBe(true)
  })
})

describe('scaffolded manifest sdkVersion', () => {
  it.each(TEMPLATES)('%s template declares a contract the host accepts', (template) => {
    const manifest = makeManifest(template)
    expectAcceptedByHost(manifest.sdkVersion)
  })
})

const examplesDir = path.resolve(__dirname, '../../../../examples')
const exampleDirs = fs
  .readdirSync(examplesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(examplesDir, entry.name, 'manifest.json')))
  .map((entry) => entry.name)

describe('example manifest sdkVersion', () => {
  it.each(exampleDirs)('%s declares a contract the host accepts', (name) => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(examplesDir, name, 'manifest.json'), 'utf-8'),
    )
    expectAcceptedByHost(manifest.sdkVersion)
  })
})
