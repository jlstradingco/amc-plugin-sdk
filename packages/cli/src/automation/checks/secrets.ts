import { POSSIBLE_SECRET_CODE, type Finding } from '../lib/findings.js'
import { collectAllSteps } from '../lib/recipe-steps.js'
import { SHAREABLE_FIELDS } from '../lib/envelope.js'
import { pickPortableStep } from '../lib/portable-step.js'

/**
 * Key/path shapes worth a second look. Mirrors the spirit of Omniscio's own
 * SECRET_PATTERNS. WARNINGS only — a published automation is world-readable, so
 * flagging is worth a little noise, but a false positive must never block a
 * publish. The author is the only one who can tell.
 */
const SECRET_PATTERNS: ReadonlyArray<{
  re: RegExp
  hint: string
  skip?: (match: RegExpExecArray) => boolean
}> = [
  { re: /sk-ant-[A-Za-z0-9-]{8,}/, hint: 'looks like an Anthropic API key' },
  { re: /\bsk-proj-[A-Za-z0-9_-]{20,}/, hint: 'looks like an OpenAI project key' },
  { re: /sk-[A-Za-z0-9]{20,}/, hint: 'looks like an API key' },
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/, hint: 'looks like a GitHub token' },
  { re: /github_pat_[A-Za-z0-9_]{20,}/, hint: 'looks like a GitHub token' },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/, hint: 'looks like a JSON Web Token' },
  { re: /\bAIza[A-Za-z0-9_-]{20,}\b/, hint: 'looks like a Google API key' },
  { re: /(?<![A-Za-z0-9_-])1\/\/[A-Za-z0-9_-]{20,}/, hint: 'looks like a Google refresh token' },
  { re: /\b\d{6,12}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/, hint: 'looks like a Telegram bot token' },
  { re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/, hint: 'contains a private key' },
  {
    re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:([^\s/@]+)@[^\s/]+/gi,
    hint: 'contains a password in a connection string',
    skip: (match) => isPlaceholder(match[1] ?? '')
  },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/, hint: 'looks like a Slack token' },
  { re: /\bAKIA[A-Z0-9]{16}\b/, hint: 'looks like an AWS access key' },
  { re: /Bearer\s+[A-Za-z0-9._-]{16,}/, hint: 'looks like a bearer token' },
  { re: /[A-Za-z]:\\Users\\[^\\/\n]+/, hint: 'contains an absolute Windows user path' },
  { re: /\/(?:Users|home)\/[^/\n]+/, hint: 'contains an absolute user path' }
]

const SECRET_NAME_WORDS = new Set([
  'token',
  'secret',
  'password',
  'passwd',
  'pwd',
  'credential',
  'credentials',
  'apikey'
])

const SECRET_KEY_PREFIXES = new Set([
  'api',
  'access',
  'private',
  'secret',
  'auth',
  'signing',
  'encryption',
  'client'
])

const ASSIGNMENT_RE =
  /(?<![A-Za-z0-9_$.])(['"]?)([A-Za-z_$][A-Za-z0-9_$.-]{0,63})\1\s*[:=]\s*(?:'([^'\n]{12,4096})'|"([^"\n]{12,4096})"|['"]([A-Za-z0-9._\-/+=]{12,4096})|([A-Za-z0-9._\-/+=]{12,4096}))/g

function isPlaceholder(value: string): boolean {
  if (/\{\{[^{}]*\}\}/.test(value)) return true
  if (/\$\{[^{}]*\}/.test(value)) return true
  if (/^<[^<>]*>$/.test(value)) return true
  if (/^(?:process\.env|env|os\.environ|import\.meta\.env)(?:\.|\[)/i.test(value)) return true
  if (/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(value)) return true
  if (/^%[A-Za-z_][A-Za-z0-9_]*%$/.test(value)) return true
  return false
}

function isSecretName(name: string): boolean {
  const words = name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  if (words.length === 0) return false
  const last = words[words.length - 1]
  if (SECRET_NAME_WORDS.has(last)) return true
  return (
    last === 'key' &&
    words.length > 1 &&
    SECRET_KEY_PREFIXES.has(words[words.length - 2])
  )
}

function looksLikeSecretValue(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length < 12 || trimmed.length > 4096) return false
  if (/\s/.test(trimmed)) return false
  if (!/[A-Za-z]/.test(trimmed)) return false
  return !isPlaceholder(trimmed)
}

function scanAssignment(text: string): string | null {
  ASSIGNMENT_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ASSIGNMENT_RE.exec(text)) !== null) {
    const name = match[2] ?? ''
    const value = match[3] ?? match[4] ?? match[5] ?? match[6] ?? ''
    if (isSecretName(name) && looksLikeSecretValue(value)) {
      return 'looks like a secret assignment'
    }
    ASSIGNMENT_RE.lastIndex = match.index + (match[1]?.length ?? 0) + name.length
  }
  return null
}

/**
 * Walked separately, by `collectAllSteps`, so their findings can name the step rather
 * than a bare index. Everything else on the envelope is swept generically below.
 */
const STEP_BEARING_FIELDS = new Set<string>(['steps', 'pipelines'])

/**
 * How deep the generic sweep descends. `parameters` and `supervisors` are
 * author-shaped with no fixed schema, so there is no natural stopping point — this
 * guards against a pathologically nested file (a runaway recursion / DoS), it is not
 * a structural limit on the author.
 *
 * It was 8, which is shallower than realistic author data reaches: a secret pasted
 * into a config object a dozen levels down inside `parameters` travelled unscanned
 * (F075). Raised to a bound generous enough to cover any hand-authored nesting while
 * still capping recursion far below the engine's own stack limit. JSON from a file is
 * acyclic, so this only ever fires on genuinely, deliberately deep input.
 */
const MAX_SCAN_DEPTH = 64

function scan(text: string): string | null {
  for (const { re, hint, skip } of SECRET_PATTERNS) {
    if (!skip) {
      if (re.test(text)) return hint
      continue
    }
    re.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      if (!skip(match)) return hint
    }
  }
  return scanAssignment(text)
}

function inspect(
  findings: Finding[],
  path: string,
  value: unknown,
  stepName?: string,
  keyName?: string
): void {
  if (typeof value !== 'string' || value.length === 0) return
  const hint =
    scan(value) ??
    (keyName && isSecretName(keyName) && looksLikeSecretValue(value)
      ? 'looks like a secret value'
      : null)
  if (!hint) return
  findings.push({
    severity: 'warning',
    code: POSSIBLE_SECRET_CODE,
    message: `${path} ${hint}.`,
    ...(stepName ? { stepName } : {}),
    fix: 'Remove it before publishing — a published automation is public.'
  })
}

/**
 * Recurse into arrays and plain objects, scanning every string underneath.
 *
 * `stepName` rides along so a finding raised deep inside a step still names the step
 * the author has to go and edit, rather than only a field path.
 */
function inspectDeep(
  findings: Finding[],
  path: string,
  value: unknown,
  depth = 0,
  stepName?: string,
  keyName?: string
): void {
  if (typeof value === 'string') {
    inspect(findings, path, value, stepName, keyName)
    return
  }
  if (depth >= MAX_SCAN_DEPTH || value === null || typeof value !== 'object') return

  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      inspectDeep(findings, `${path}[${index}]`, entry, depth + 1, stepName)
    )
    return
  }
  const record = value as Record<string, unknown>
  const parameterName = typeof record.name === 'string' ? record.name : null
  for (const [key, entry] of Object.entries(record)) {
    const keyName =
      key === 'default' && parameterName !== null && isSecretName(parameterName)
        ? parameterName
        : key
    inspectDeep(findings, `${path}.${key}`, entry, depth + 1, stepName, keyName)
  }
}

/**
 * Scan a STANDALONE text field that ships alongside the recipe but is not part of it.
 *
 * The `--changelog` flag is the case this exists for (F065): it is supplied on the
 * command line, never merged into the recipe, and so never passes through
 * `checkSecrets` — yet it travels to the marketplace inside the publish envelope and
 * is shown to reviewers and installers, so a key pasted into it leaks exactly as one
 * pasted into a prompt would. Runs the same `SECRET_PATTERNS` the recipe scan uses.
 */
export function checkTextSecrets(path: string, text: string | null | undefined): Finding[] {
  const findings: Finding[] = []
  if (typeof text === 'string') inspect(findings, path, text)
  return findings
}

export function checkSecrets(recipe: Record<string, unknown>): Finding[] {
  const findings: Finding[] = []

  // Driven off the publish envelope's allow-list, so the scan covers exactly what a
  // publish SHIPS. Naming the fields by hand reached `description` and `runLabel` only,
  // which left `parameters`, `onComplete` and `supervisors` — all shareable, all able to
  // carry an author's string — travelling unscanned. Deriving the list means a field
  // added to the envelope is swept on the day it is added.
  for (const field of SHAREABLE_FIELDS) {
    if (STEP_BEARING_FIELDS.has(field)) continue
    inspectDeep(findings, field, recipe[field])
  }

  // Steps are swept the same way, through the step-level allow-list, so the scan
  // covers exactly the fields a step PUBLISHES rather than a hand-picked pair.
  //
  // Naming `prompt` and `exitMessage` by hand missed `approvalGate.message` and
  // `supervisor.systemPrompt` — both free text, both shareable, and both scanned by
  // Omniscio's own share-time scanner, so a key pasted into either was flagged in the app
  // and waved through by the CLI. Filtering through `pickPortableStep` first also
  // means a local-only field is not scanned at all, which is correct: it never
  // travels, so a "secret" in it is not a publication risk and the warning would be
  // noise the author cannot act on.
  //
  // Pipeline steps go through the same loop. `pipelines` rides the publish envelope's
  // allow-list, so a key pasted into a pipeline prompt was published unflagged.
  for (const { step: s, path, declaredName } of collectAllSteps(recipe)) {
    inspectDeep(findings, path, pickPortableStep(s), 0, declaredName)
  }

  return findings
}
