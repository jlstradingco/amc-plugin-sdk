import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { checkReadmeIsStoreText, summarizePreflight } from '../lib/publish-preflight.js'
import { runPreflight } from '../commands/preflight.js'

const DEVELOPER_README = [
  '<p align="center">',
  '  <h1 align="center">GitHub Integration for Omniscio</h1>',
  '</p>',
  '',
  '![Version](https://img.shields.io/badge/version-1.14.1-blue)'
].join('\n')

const MANIFEST = {
  plugin: {
    id: 'readme-preflight-fixture',
    name: 'Readme Preflight Fixture',
    version: '1.0.0',
    author: 'Fixture Author',
    description: 'A plugin whose README is checked by publish preflight',
    icon: 'puzzle',
    category: 'other',
    license: { type: 'free' }
  },
  sdkVersion: '4.0.0',
  ui: {},
  permissions: ['storage'],
  settings: [],
  storage: { collections: {} },
  migrations: []
}

describe('checkReadmeIsStoreText', () => {
  it('passes a plain customer README', () => {
    const result = checkReadmeIsStoreText('# Smrzz\n\nPaste a link. Get the gist.')
    expect(result.status).toBe('pass')
    expect(summarizePreflight([result]).hasFailure).toBe(false)
  })

  it('passes when there is no README (the Listing check owns that warning)', () => {
    expect(checkReadmeIsStoreText(null).status).toBe('pass')
    expect(checkReadmeIsStoreText(undefined).status).toBe('pass')
  })

  it('fails a developer README, naming the offending lines and where developer content goes', () => {
    const result = checkReadmeIsStoreText(DEVELOPER_README)
    expect(result.status).toBe('fail')
    expect(result.message).toContain('README.md line 1: raw HTML (<p align="center">)')
    expect(result.message).toContain('README.md line 2: raw HTML')
    expect(result.message).toContain('README.md line 5: a badge image')
    expect(result.suggestion).toContain('docs/DEVELOPMENT.md')
    expect(summarizePreflight([result]).hasFailure).toBe(true)
  })

  it('fails a README over the length limit and says so', () => {
    const result = checkReadmeIsStoreText('word '.repeat(700))
    expect(result.status).toBe('fail')
    expect(result.message).toContain('more than 3000 characters')
  })

  it('fails a Developer notes section but not the one-line pointer', () => {
    expect(checkReadmeIsStoreText('Intro\n\n## Developer notes\n\nBuild with npm.').status).toBe('fail')
    expect(checkReadmeIsStoreText('Intro\n\nDeveloper notes: `docs/DEVELOPMENT.md`.').status).toBe('pass')
  })
})

describe('runPreflight (the shipped README wiring)', () => {
  let tmp: string

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-readme-preflight-'))
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(MANIFEST))
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ plugins: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
      )
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  async function readmeResult() {
    const run = await runPreflight(tmp)
    const results = run.results.filter((r) => r.name === 'README')
    expect(results, 'preflight reports one README result').toHaveLength(1)
    return { result: results[0], hasFailure: run.hasFailure }
  }

  it('blocks publish when the root README.md is a developer README', async () => {
    fs.writeFileSync(path.join(tmp, 'README.md'), DEVELOPER_README)
    const { result, hasFailure } = await readmeResult()
    expect(result.status).toBe('fail')
    expect(hasFailure).toBe(true)
  })

  it('finds the README under a different casing, as the packager does', async () => {
    fs.writeFileSync(path.join(tmp, 'Readme.MD'), DEVELOPER_README)
    expect((await readmeResult()).result.status).toBe('fail')
  })

  it('lets a clean root README through', async () => {
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Plugin\n\nDoes one useful thing.')
    const { result, hasFailure } = await readmeResult()
    expect(result.status).toBe('pass')
    expect(hasFailure).toBe(false)
  })

  it('does not read a README that is not at the root', async () => {
    fs.mkdirSync(path.join(tmp, 'docs'))
    fs.writeFileSync(path.join(tmp, 'docs', 'README.md'), DEVELOPER_README)
    expect((await readmeResult()).result.status).toBe('pass')
  })

  it('passes a plugin with no README at all', async () => {
    expect((await readmeResult()).result.status).toBe('pass')
  })
})
