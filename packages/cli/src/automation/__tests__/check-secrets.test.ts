import { describe, it, expect } from 'vitest'
import { checkSecrets, checkTextSecrets } from '../checks/secrets.js'

const withPrompt = (prompt: string): Record<string, unknown> => ({
  name: 'r',
  steps: [{ name: 'a', prompt }]
})
const codes = (r: Record<string, unknown>): string[] => checkSecrets(r).map((f) => f.code)

describe('checkSecrets', () => {
  it('accepts clean prose', () => {
    expect(checkSecrets(withPrompt('Summarize yesterday and post it to the channel.'))).toEqual([])
  })

  const fakeJwt = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiJ1c2VyLTEyMyJ9', 'FakeSignatureValue1234567890'].join('.')
  const secretInputs = [
    ['an Anthropic-shaped key', 'use sk-ant-api03-AAAAAAAABBBBBBBB'],
    ['a GitHub token', 'token ghp_AAAAAAAAAAAAAAAAAAAAAAAA'],
    ['a GitHub refresh token', ['token gh', 'r_', 'A'.repeat(24)].join('')],
    ['a GitHub fine-grained token', 'github_pat_AAAAAAAAAAAAAAAAAAAAAA'],
    ['a JSON Web Token', fakeJwt],
    ['a Google API key', 'key AIzaSyAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['a Google refresh token', ['refresh 1/', '/', '0gFakeFakeFakeFakeFakeFakeFakeFakeFakeFake'].join('')],
    ['a Telegram bot token', ['bot 123456789:AA', 'Fake'.repeat(8), 'X'].join('')],
    ['a private key header', ['-----BEGIN ', 'RSA PRIVATE KEY-----'].join('')],
    ['a password in a connection string', ['postgres://app:FakePassw0rd', '@db.example.com/app'].join('')],
    ['a Slack token', 'xoxb-AAAAAAAAAAAA-BBBB'],
    ['an AWS access key', 'AKIAIOSFODNN7EXAMPLE'],
    ['a bearer token', 'Bearer abcdefghij0123456789'],
    ['a key: value secret assignment', 'api_key = "abcdefghijkl1234"'],
    ['a password: value assignment', 'password: hunter2hunter2hunter2'],
    ['an absolute Windows user path', 'read C:\\Users\\sampleuser\\notes.md'],
    ['an absolute POSIX user path under /home', 'read /home/sampleuser/notes.md'],
    ['an absolute POSIX user path under /Users', 'read /Users/sampleuser/notes.md']
  ]

  it.each(secretInputs)('flags %s', (_label, input) => {
    expect(codes(withPrompt(input))).toContain('possible-secret')
  })

  it('does not flag a placeholder in a connection string', () => {
    for (const password of ['{{DB_PASSWORD}}', '${DB_PASSWORD}', '<password>']) {
      const url = ['postgres://app:', password, '@db.example.com/x'].join('')
      expect(codes(withPrompt(url))).toEqual([])
    }
  })

  it('does not flag a timestamp followed by a UUID', () => {
    const text = 'event 1700000000:3f2b8c1e-9d4a-4f6b-8e21-0a1b2c3d4e5f logged'
    expect(codes(withPrompt(text))).toEqual([])
  })

  it('still flags a real connection string after a placeholder one', () => {
    const text = [
      ['postgres://app:', '{{DB_PASSWORD}}', '@db.example.com/x '].join(''),
      ['postgres://app:', 'FakePassw0rd', '@db.example.com/x'].join('')
    ].join('')
    expect(codes(withPrompt(text))).toContain('possible-secret')
  })

  it('does not flag ordinary words such as task-responsibilities', () => {
    expect(checkSecrets(withPrompt('Update the task-responsibilities notes before publishing.'))).toEqual([])
  })

  it('scans the description as well as step prompts', () => {
    expect(
      codes({ name: 'r', description: 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA', steps: [] })
    ).toContain('possible-secret')
  })

  it('scans runLabel and exitMessage', () => {
    expect(codes({ name: 'r', runLabel: 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA', steps: [] })).toContain(
      'possible-secret'
    )
    expect(
      codes({
        name: 'r',
        steps: [{ name: 'a', prompt: 'ok', exitMessage: 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA' }]
      })
    ).toContain('possible-secret')
  })

  it('reports WARNINGS, never errors — a false positive must not block a publish', () => {
    const found = checkSecrets(withPrompt('ghp_AAAAAAAAAAAAAAAAAAAAAAAA'))
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((f) => f.severity === 'warning')).toBe(true)
  })

  it('names where it found the match', () => {
    const found = checkSecrets(withPrompt('ghp_AAAAAAAAAAAAAAAAAAAAAAAA'))
    expect(found[0]?.message).toContain('steps[0].prompt')
    expect(found[0]?.stepName).toBe('a')
  })

  // Omniscio's own share-time scanner has always walked pipelines; the CLI did not, so a
  // key pasted into a pipeline prompt was published with no warning.
  describe('pipelines', () => {
    it('flags a secret in a pipeline prompt', () => {
      const found = checkSecrets({
        pipelines: { review: [{ name: 'check', prompt: 'use ghp_AAAAAAAAAAAAAAAAAAAAAAAA' }] }
      })
      expect(found.map((f) => f.code)).toContain('possible-secret')
    })

    it('flags a secret in a pipeline exitMessage', () => {
      const found = checkSecrets({
        pipelines: { review: [{ name: 'check', exitMessage: 'token ghp_AAAAAAAAAAAAAAAAAAAAAAAA' }] }
      })
      expect(found.map((f) => f.code)).toContain('possible-secret')
    })

    it('paths the match inside the pipeline', () => {
      const found = checkSecrets({
        pipelines: { review: [{ prompt: 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA' }] }
      })
      expect(found[0]?.message).toContain('pipelines.review[0].prompt')
    })

    it('stays advisory — a pipeline secret warns, it never blocks', () => {
      const found = checkSecrets({
        pipelines: { review: [{ prompt: 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA' }] }
      })
      expect(found.every((f) => f.severity === 'warning')).toBe(true)
    })

    it('does not throw on malformed pipelines', () => {
      expect(() => checkSecrets({ pipelines: 'nope' })).not.toThrow()
      expect(() => checkSecrets({ pipelines: { a: [null, 3] } })).not.toThrow()
    })
  })

  // The scan is driven off the publish envelope's allow-list, so it covers exactly what a
  // publish ships. Naming fields by hand reached description and runLabel only.
  describe('the rest of the shareable envelope', () => {
    const KEY = 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA'

    it('flags a secret in a parameter default', () => {
      const found = checkSecrets({ parameters: [{ name: 'token', default: KEY }] })
      expect(found.map((f) => f.code)).toContain('possible-secret')
      expect(found[0]?.message).toContain('parameters[0].default')
    })

    it('flags a secret in onComplete', () => {
      const found = checkSecrets({ onComplete: { notify: `Bearer ${KEY}` } })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('onComplete.notify')
    })

    it('flags a secret in a supervisor prompt', () => {
      const found = checkSecrets({ supervisors: [{ prompt: `use ${KEY}` }] })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('supervisors[0].prompt')
    })

    it('flags an absolute user path in the name', () => {
      const found = checkSecrets({ name: 'Digest for C:\\Users\\jordan' })
      expect(found[0]?.message).toContain('name')
      expect(found[0]?.message).toContain('Windows user path')
    })

    it('descends through nested objects and arrays', () => {
      const found = checkSecrets({ parameters: { outer: { inner: [{ deep: KEY }] } } })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('parameters.outer.inner[0].deep')
    })

    it('reaches a secret 12 levels deep (F075) yet still terminates', () => {
      // 12 levels used to sit past the old depth-8 cutoff and travelled unscanned.
      // The cap now covers realistic author nesting; the walk still terminates.
      let nested: Record<string, unknown> = { leaf: KEY }
      for (let i = 0; i < 12; i++) nested = { down: nested }
      expect(() => checkSecrets({ parameters: nested })).not.toThrow()
      expect(checkSecrets({ parameters: nested }).map((f) => f.code)).toContain('possible-secret')
    })

    it('ignores non-string leaves', () => {
      expect(checkSecrets({ maxRetries: 3, resumable: true, totalBudget: null })).toEqual([])
    })

    it('never reads a field the envelope would not ship', () => {
      // `scope` is local-only and deliberately absent from SHAREABLE_FIELDS, so a path
      // sitting in it is not the author's problem — it never travels.
      expect(checkSecrets({ scope: 'C:\\Users\\jordan\\projects' })).toEqual([])
    })

    it('stays advisory for every one of them', () => {
      const found = checkSecrets({
        parameters: [{ default: KEY }],
        onComplete: { notify: KEY },
        supervisors: [{ prompt: KEY }]
      })
      expect(found.length).toBeGreaterThan(0)
      expect(found.every((f) => f.severity === 'warning')).toBe(true)
    })

    it('does not double-report a step, which is walked with its own label', () => {
      const found = checkSecrets({ steps: [{ name: 'a', prompt: KEY }] })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('steps[0].prompt')
    })
  })

  // A step is swept through the step-level allow-list too, so the scan covers every
  // field a step publishes. Naming `prompt` and `exitMessage` by hand missed the two
  // fields below, which Omniscio's own share-time scanner has always checked.
  describe('the rest of the shareable step', () => {
    const KEY = 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA'

    it('flags a secret in an approval gate message', () => {
      const found = checkSecrets({ steps: [{ name: 'ship', approvalGate: { message: KEY } }] })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('steps[0].approvalGate.message')
      expect(found[0]?.stepName).toBe('ship')
    })

    it('flags a secret in a per-step supervisor prompt', () => {
      const found = checkSecrets({
        steps: [{ name: 'watch', supervisor: { systemPrompt: `auth with ${KEY}` } }]
      })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('steps[0].supervisor.systemPrompt')
      expect(found[0]?.stepName).toBe('watch')
    })

    it('flags a secret in a step exit message, as before', () => {
      const found = checkSecrets({ steps: [{ name: 'a', exitMessage: KEY }] })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('steps[0].exitMessage')
    })

    it('flags the same fields inside a pipeline step', () => {
      const found = checkSecrets({
        pipelines: { review: [{ name: 'r', approvalGate: { message: KEY } }] }
      })
      expect(found).toHaveLength(1)
      expect(found[0]?.message).toContain('pipelines.review[0].approvalGate.message')
      expect(found[0]?.stepName).toBe('r')
    })

    it('never scans a step field the envelope would strip', () => {
      // `script` does not travel, so a key sitting in it is not a publication risk —
      // and `checkPortability` already blocks the step outright for a better reason.
      const found = checkSecrets({ steps: [{ name: 'a', prompt: 'clean', script: KEY }] })
      expect(found).toEqual([])
    })

    it('does not scan an unknown local step field', () => {
      const found = checkSecrets({ steps: [{ name: 'a', prompt: 'clean', localNote: KEY }] })
      expect(found).toEqual([])
    })

    it('reports each offending field separately', () => {
      const found = checkSecrets({
        steps: [{ name: 'a', prompt: KEY, exitMessage: KEY, approvalGate: { message: KEY } }]
      })
      expect(found).toHaveLength(3)
      expect(found.every((f) => f.severity === 'warning')).toBe(true)
      expect(found.every((f) => f.stepName === 'a')).toBe(true)
    })

    it('labels an unnamed step positionally rather than dropping the location', () => {
      const found = checkSecrets({ steps: [{ approvalGate: { message: KEY } }] })
      expect(found).toHaveLength(1)
      // No declared name, so no stepName rides along — the path still pinpoints it.
      expect(found[0]?.stepName).toBeUndefined()
      expect(found[0]?.message).toContain('steps[0].approvalGate.message')
    })
  })

  it('does not throw on malformed input', () => {
    expect(() => checkSecrets({})).not.toThrow()
    expect(() => checkSecrets({ steps: [null, 3], description: 42 })).not.toThrow()
    expect(() => checkSecrets({ steps: 'nope' })).not.toThrow()
  })

  // F075: `parameters` and `supervisors` are author-shaped with no fixed schema, so a
  // secret can sit well below the old depth-8 cutoff. Nest one deep and confirm the
  // sweep still reaches it, while a pathologically deep file does not blow the stack.
  describe('deeply-nested secrets', () => {
    const nest = (depth: number, leaf: unknown): Record<string, unknown> => {
      let node: unknown = leaf
      for (let i = 0; i < depth; i++) node = { level: node }
      return node as Record<string, unknown>
    }

    it('flags a secret nested a dozen levels deep in parameters', () => {
      const recipe = { name: 'r', parameters: nest(12, 'ghp_AAAAAAAAAAAAAAAAAAAAAAAA'), steps: [] }
      expect(codes(recipe)).toContain('possible-secret')
    })

    it('flags a secret nested deep inside supervisors', () => {
      const recipe = {
        name: 'r',
        supervisors: [nest(20, { note: 'AKIAIOSFODNN7EXAMPLE' })],
        steps: []
      }
      expect(codes(recipe)).toContain('possible-secret')
    })

    it('does not throw or hang on a pathologically deep structure', () => {
      const recipe = { name: 'r', parameters: nest(5000, 'deep'), steps: [] }
      expect(() => checkSecrets(recipe)).not.toThrow()
    })
  })
})

describe('widened secret shapes', () => {
  const secret = ['v4lue', '9f8K7j6H5g4F3d2S1a0Z'].join('_')

  const assignmentCases = [
    ['an uppercase OpenAI env var', ['OPENAI_API_KEY', secret].join('=')],
    ['an uppercase GitHub env var', ['GITHUB_TOKEN', secret].join('=')],
    ['an uppercase DB password env var', ['DB_PASSWORD', secret].join('=')],
    ['a quoted JSON key', ['{"api_key": "', secret, '"}'].join('')],
    ['a single-quoted JSON key', ["{'api_key': '", secret, "'}"].join('')],
    ['a hyphenated header name', ['x-api-key: ', secret].join('')],
    ['a camelCase apiKey', ['apiKey = "', secret, '"'].join('')],
    ['a camelCase clientSecret', ['clientSecret: "', secret, '"'].join('')],
    ['a kebab-case client-secret', ['client-secret = "', secret, '"'].join('')],
    ['a no-separator apikey name', ['apikey = "', secret, '"'].join('')],
    ['a public API key in capitals', ['PUBLIC_API_KEY: ', secret].join('')]
  ]

  it.each(assignmentCases)('flags %s', (_label, input) => {
    expect(codes(withPrompt(input))).toContain('possible-secret')
  })

  it('flags an OpenAI project key with dashes', () => {
    const key = ['sk', 'proj', 'A'.repeat(12), 'B'.repeat(12)].join('-')
    expect(codes(withPrompt(`use ${key}`))).toContain('possible-secret')
  })

  it.each([
    ['a --token flag', ['run tool --', 'token=', secret].join('')],
    ['a --password flag', ['run tool --', 'password=', secret].join('')]
  ])('flags %s', (_label, input) => {
    expect(codes(withPrompt(input))).toContain('possible-secret')
  })

  it.each([
    ['a quoted value longer than 512 characters', ['token: "', 'aB3dE5fG7hJ9'.repeat(50), '"']],
    ['a long unclosed quoted value', ['token: "', 'aB3dE5fG7hJ9'.repeat(50)]],
    [
      'a long unclosed quoted value followed by prose',
      ['token: "', 'aB3dE5fG7hJ9'.repeat(50), ' and more']
    ]
  ])('flags %s', (_label, parts) => {
    const input = parts.join('')
    expect(input.length).toBeGreaterThan(600)
    expect(codes(withPrompt(input))).toContain('possible-secret')
  })

  it.each([
    [
      'a secret assignment inside quoted command words',
      ['command: "tool ', 'token=', secret, '"'].join('')
    ],
    [
      'an export assignment inside quoted words',
      ['command: "export ', 'API_TOKEN=', secret, '"'].join('')
    ]
  ])('flags %s', (_label, input) => {
    expect(codes(withPrompt(input))).toContain('possible-secret')
  })

  it.each([
    ['api_key = "abcdefghijkl1234"'],
    ['password: hunter2hunter2hunter2']
  ])('still flags %s caught by the previous pattern', (input) => {
    expect(codes(withPrompt(input))).toContain('possible-secret')
  })

  it.each([
    ['apiKey', { apiKey: secret }],
    ['clientSecret', { clientSecret: secret }],
    ['API_KEY', { API_KEY: secret }],
    ['DB_PASSWORD', { DB_PASSWORD: secret }],
    ['x-api-key', { 'x-api-key': secret }],
    ['password', { password: secret }],
    ['secret', { secret: secret }]
  ])('flags a value stored under the secret-looking key %s', (_key, parameters) => {
    const found = checkSecrets({ name: 'r', parameters, steps: [] })
    expect(found.map((f) => f.code)).toContain('possible-secret')
    expect(found.every((f) => f.severity === 'warning')).toBe(true)
  })

  it('names the key path of a secret-named parameter field', () => {
    const found = checkSecrets({
      name: 'r',
      parameters: [{ name: 'k', default: { apiKey: secret } }],
      steps: []
    })
    expect(found[0]?.message).toContain('parameters[0].default.apiKey')
  })

  it('flags a parameter default beside a secret-looking parameter name', () => {
    const found = checkSecrets({
      name: 'r',
      parameters: [
        { name: 'OPENAI_API_KEY', label: 'OpenAI key', type: 'text', default: secret }
      ],
      steps: []
    })
    expect(found.map((f) => f.code)).toContain('possible-secret')
    expect(found[0]?.severity).toBe('warning')
    expect(found[0]?.message).toContain('parameters[0].default')
  })

  it('does not flag a parameter default beside a non-secret name or placeholder', () => {
    expect(
      checkSecrets({
        name: 'r',
        parameters: [
          { name: 'max_tokens', label: 'Max tokens', type: 'number', default: '4096' },
          { name: 'OPENAI_API_KEY', label: 'Key', type: 'text', default: '{{token}}' }
        ],
        steps: []
      })
    ).toEqual([])
  })

  it('never prints the value in the warning', () => {
    const found = checkSecrets({
      name: 'r',
      description: ['OPENAI_API_KEY=', secret].join(''),
      parameters: { apiKey: secret },
      steps: [{ name: 'a', prompt: ['clientSecret: "', secret, '"'].join('') }]
    })
    expect(found.length).toBeGreaterThanOrEqual(3)
    for (const finding of found) {
      expect(finding.message).not.toContain(secret)
      expect(finding.fix ?? '').not.toContain(secret)
    }
  })

  const quietCases = [
    ['a template placeholder', 'Use {{token}} to continue.'],
    ['an env var placeholder', ['OPENAI_API_KEY=', '${API_KEY}'].join('')],
    ['a process.env reference', ['OPENAI_API_KEY=', 'process.env.OPENAI_API_KEY'].join('')],
    [
      'a quoted process.env reference',
      ['{"api_key": "', 'process.env.OPENAI_API_KEY', '"}'].join('')
    ],
    ['an angle-bracket placeholder', ['apiKey = <', 'your key', '>'].join('')],
    ['a quoted angle-bracket placeholder', ['apiKey: "<', 'your api key here', '>"'].join('')],
    ['a quoted template placeholder', ['{"apiKey": "', '{{your_api_key_here}}', '"}'].join('')],
    ['a quoted env placeholder', ['apiKey: "', '${OPENAI_API_KEY}', '"'].join('')],
    ['ordinary prose mentioning token', 'The token is rotated every morning.'],
    ['ordinary prose mentioning password', 'Ask the user to reset their password.'],
    ['prose after a secret-style label', ['password: "', 'please choose something stronger', '"'].join('')],
    ['numeric token settings', 'max_tokens: 4096 and tokenCount: 12345'],
    ['a long numeric token setting', ['tokenCount: ', '1'.repeat(20)].join('')],
    ['a long numeric max tokens setting', ['max_tokens: ', '1'.repeat(20)].join('')]
  ]

  it.each(quietCases)('does not flag %s', (_label, input) => {
    expect(checkSecrets(withPrompt(input))).toEqual([])
  })

  it('does not flag a secret-named field with no value', () => {
    expect(checkSecrets({ name: 'r', parameters: { apiKey: '' }, steps: [] })).toEqual([])
    expect(checkSecrets({ name: 'r', parameters: { apiKey: null }, steps: [] })).toEqual([])
    expect(
      checkSecrets({ name: 'r', parameters: [{ name: 'k', default: 'api_key: ""' }], steps: [] })
    ).toEqual([])
    expect(checkSecrets(withPrompt(['OPENAI_API_KEY=', ''].join('')))).toEqual([])
    expect(checkSecrets(withPrompt('{"apiKey": ""}'))).toEqual([])
  })

  it('does not flag a placeholder stored under a secret-looking key', () => {
    const parameters = {
      apiKey: '{{token}}',
      clientSecret: '${API_KEY}',
      password: '<your key>',
      token: 'process.env.X'
    }
    expect(checkSecrets({ name: 'r', parameters, steps: [] })).toEqual([])
  })

  it('does not flag number settings under secret-looking keys', () => {
    expect(
      checkSecrets({ name: 'r', parameters: { tokenCount: 42, max_tokens: 4096 }, steps: [] })
    ).toEqual([])
    expect(
      checkSecrets({
        name: 'r',
        parameters: { tokenCount: '4096', max_tokens: '4096' },
        steps: []
      })
    ).toEqual([])
  })

  it('stays quick on a long hostile text', () => {
    const hostile = [
      'a'.repeat(100_000),
      'api_key:'.repeat(10_000),
      '"'.repeat(20_000),
      'a='.repeat(20_000),
      '{{'.repeat(10_000)
    ].join(' ')
    const started = Date.now()
    expect(() => checkTextSecrets('changelog', hostile)).not.toThrow()
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('stays quick on repeated quoted phrases', () => {
    const text = 'name="words with spaces" '.repeat(20_000)
    const started = Date.now()
    expect(() => checkTextSecrets('changelog', text)).not.toThrow()
    expect(Date.now() - started).toBeLessThan(2000)
  })
})

// F065: a standalone text field (the --changelog flag) publishes alongside the recipe
// but is never merged into it, so it is scanned on its own with the same patterns.
describe('checkTextSecrets', () => {
  it('flags a secret in a standalone text field, labelled by the given path', () => {
    const found = checkTextSecrets('changelog', 'rotated ghp_AAAAAAAAAAAAAAAAAAAAAAAA today')
    expect(found).toHaveLength(1)
    expect(found[0]?.code).toBe('possible-secret')
    expect(found[0]?.severity).toBe('warning')
    expect(found[0]?.message).toContain('changelog')
  })

  it('accepts clean changelog prose', () => {
    expect(checkTextSecrets('changelog', 'Fixed the retry loop and tidied the output.')).toEqual([])
  })

  it('returns nothing for an absent or empty field', () => {
    expect(checkTextSecrets('changelog', undefined)).toEqual([])
    expect(checkTextSecrets('changelog', null)).toEqual([])
    expect(checkTextSecrets('changelog', '')).toEqual([])
  })
})
