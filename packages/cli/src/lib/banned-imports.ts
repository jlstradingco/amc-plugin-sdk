import * as fs from 'node:fs'
import * as path from 'node:path'

const BANNED_MODULES = [
  'electron',
  'better-sqlite3',
  'worker_threads',
  'node:worker_threads',
  'child_process',
  'node:child_process',
]

const BANNED_MODULE_SET = new Set(BANNED_MODULES)
const REGEX_PREFIX_KEYWORDS = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'else',
  'do',
  'yield',
  'await',
  'instanceof',
])
const MAX_FROM_SCAN = 200
const MINIFIED_CALLEE = /^[A-Za-z_$][\w$]?$/

interface Token {
  readonly type: 'id' | 'string' | 'punct' | 'number'
  readonly value: string
}

interface TokenRead {
  readonly token: Token
  readonly next: number
}

interface ScanRead {
  readonly token: Token | null
  readonly next: number
}

interface TokensRead {
  readonly tokens: Token[]
  readonly next: number
}

interface BannedModuleMatcher {
  module: string
  patterns: RegExp[]
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export const BANNED_MODULE_MATCHERS: BannedModuleMatcher[] = BANNED_MODULES.map((module) => {
  const mod = escapeRegExp(module)
  return {
    module,
    patterns: [
      new RegExp(`\\b(?:require|__require)\\s*\\(\\s*['"]${mod}['"]\\s*\\)`),
      new RegExp(`\\bfrom\\s*['"]${mod}['"]`),
      new RegExp(`\\bimport\\s*['"]${mod}['"]`),
      new RegExp(`\\bimport\\s*\\(\\s*['"]${mod}['"]\\s*\\)`),
    ],
  }
})

function isIdStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch) || ch.charCodeAt(0) > 0x7f
}

function isIdPart(ch: string): boolean {
  return /[\w$]/.test(ch) || ch.charCodeAt(0) > 0x7f
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v'
}

function readStringToken(content: string, start: number): TokenRead {
  const quote = content[start]
  let i = start + 1
  let value = ''
  while (i < content.length) {
    const ch = content[i]
    if (ch === '\\') {
      const escaped = content[i + 1]
      if (escaped !== undefined) value += escaped
      i += 2
      continue
    }
    if (ch === quote) return { token: { type: 'string', value }, next: i + 1 }
    value += ch
    i += 1
  }
  return { token: { type: 'string', value }, next: i }
}

function skipLineComment(content: string, start: number): number {
  let i = start + 2
  while (i < content.length && content[i] !== '\n') i += 1
  return i
}

function skipBlockComment(content: string, start: number): number {
  const end = content.indexOf('*/', start + 2)
  return end === -1 ? content.length : end + 2
}

function skipRegexLiteral(content: string, start: number): number {
  let i = start + 1
  let inClass = false
  while (i < content.length) {
    const ch = content[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '\n') return i
    if (ch === '[') inClass = true
    else if (ch === ']') inClass = false
    else if (ch === '/' && !inClass) {
      i += 1
      while (i < content.length && /[A-Za-z]/.test(content[i])) i += 1
      return i
    }
    i += 1
  }
  return i
}

function skipBracedExpression(content: string, openIndex: number): number {
  let depth = 1
  let i = openIndex + 1
  while (i < content.length && depth > 0) {
    const ch = content[i]
    if (ch === '"' || ch === "'") {
      i = readStringToken(content, i).next
      continue
    }
    if (ch === '`') {
      i = skipTemplateRaw(content, i)
      continue
    }
    if (ch === '/' && content[i + 1] === '/') {
      i = skipLineComment(content, i)
      continue
    }
    if (ch === '/' && content[i + 1] === '*') {
      i = skipBlockComment(content, i)
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') depth -= 1
    i += 1
  }
  return i
}

function skipTemplateRaw(content: string, start: number): number {
  let i = start + 1
  while (i < content.length) {
    const ch = content[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '`') return i + 1
    if (ch === '$' && content[i + 1] === '{') {
      i = skipBracedExpression(content, i + 1)
      continue
    }
    i += 1
  }
  return i
}

function readTemplateTokens(content: string, start: number): TokensRead {
  const tokens: Token[] = []
  let i = start + 1
  while (i < content.length) {
    const ch = content[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '`') return { tokens, next: i + 1 }
    if (ch === '$' && content[i + 1] === '{') {
      const end = skipBracedExpression(content, i + 1)
      tokens.push(...tokenize(content.slice(i + 2, end - 1)))
      i = end
      continue
    }
    i += 1
  }
  return { tokens, next: i }
}

function regexAllowed(prev: Token | undefined): boolean {
  if (prev === undefined) return true
  if (prev.type === 'id') return REGEX_PREFIX_KEYWORDS.has(prev.value)
  if (prev.type === 'punct') {
    return prev.value !== ')' && prev.value !== ']' && prev.value !== '}' && prev.value !== '++'
  }
  return false
}

function readIdentifier(content: string, start: number): TokenRead {
  let i = start + 1
  while (i < content.length && isIdPart(content[i])) i += 1
  return { token: { type: 'id', value: content.slice(start, i) }, next: i }
}

function readNumber(content: string, start: number): TokenRead {
  let i = start + 1
  while (i < content.length && /[0-9a-fA-FxXoObBn._]/.test(content[i])) i += 1
  return { token: { type: 'number', value: content.slice(start, i) }, next: i }
}

function readTokenAt(content: string, start: number, prev: Token | undefined): ScanRead {
  const ch = content[start]
  const next = content[start + 1]
  if (isSpace(ch)) return { token: null, next: start + 1 }
  if (ch === '/' && next === '/') return { token: null, next: skipLineComment(content, start) }
  if (ch === '/' && next === '*') return { token: null, next: skipBlockComment(content, start) }
  if (ch === '"' || ch === "'") return readStringToken(content, start)
  if (ch === '/' && regexAllowed(prev)) return { token: null, next: skipRegexLiteral(content, start) }
  if (isIdStart(ch)) return readIdentifier(content, start)
  if (isDigit(ch)) return readNumber(content, start)
  return { token: { type: 'punct', value: ch }, next: start + 1 }
}

function tokenize(content: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < content.length) {
    if (content[i] === '`') {
      const read = readTemplateTokens(content, i)
      tokens.push(...read.tokens)
      i = read.next
      continue
    }
    const read = readTokenAt(content, i, tokens[tokens.length - 1])
    if (read.token !== null) tokens.push(read.token)
    i = read.next
  }
  return tokens
}

function bannedStringAt(tokens: readonly Token[], index: number): string | null {
  const token = tokens[index]
  if (token?.type !== 'string' || !BANNED_MODULE_SET.has(token.value)) return null
  return token.value
}

function stringCallAfter(tokens: readonly Token[], openIndex: number): string | null {
  const open = tokens[openIndex]
  if (open?.type !== 'punct' || open.value !== '(') return null
  const spec = bannedStringAt(tokens, openIndex + 1)
  if (spec === null) return null
  const close = tokens[openIndex + 2]
  return close?.type === 'punct' && close.value === ')' ? spec : null
}

function moduleAfterFrom(tokens: readonly Token[], start: number): string | null {
  const limit = Math.min(tokens.length, start + MAX_FROM_SCAN)
  for (let i = start; i < limit; i += 1) {
    const token = tokens[i]
    if (token === undefined) continue
    if (token.type === 'punct' && token.value === ';') return null
    if (token.type === 'id' && (token.value === 'import' || token.value === 'export')) return null
    if (token.type === 'id' && token.value === 'from') return bannedStringAt(tokens, i + 1)
  }
  return null
}

function addBannedStringAt(tokens: readonly Token[], index: number, hits: Set<string>): void {
  const spec = bannedStringAt(tokens, index)
  if (spec !== null) hits.add(spec)
}

function addCallStringAt(tokens: readonly Token[], openIndex: number, hits: Set<string>): void {
  const spec = stringCallAfter(tokens, openIndex)
  if (spec !== null) hits.add(spec)
}

function scanImportOrExport(tokens: readonly Token[], index: number, keyword: string, hits: Set<string>): void {
  const next = tokens[index + 1]
  if (keyword === 'import' && next?.type === 'punct' && next.value === '.') return
  if (keyword === 'import' && next?.type === 'string') {
    addBannedStringAt(tokens, index + 1, hits)
    return
  }
  if (keyword === 'import' && next?.type === 'punct' && next.value === '(') {
    addCallStringAt(tokens, index + 1, hits)
    return
  }
  const spec = moduleAfterFrom(tokens, index + 1)
  if (spec !== null) hits.add(spec)
}

function callSpecAt(tokens: readonly Token[], index: number): string | null {
  const token = tokens[index]
  if (token === undefined || token.type !== 'id') return null
  const knownLoader = token.value === 'require' || token.value === '__require'
  const minifiedCallee = MINIFIED_CALLEE.test(token.value)
  if (!knownLoader && !minifiedCallee) return null
  const prev = tokens[index - 1]
  if (!knownLoader && prev?.type === 'punct' && prev.value === '.') return null
  const next = tokens[index + 1]
  if (next?.type === 'punct' && next.value === '(') return stringCallAfter(tokens, index + 1)
  const closesCall = next?.type === 'punct' && next.value === ')'
  const opensArgs = tokens[index + 2]?.type === 'punct' && tokens[index + 2]?.value === '('
  if (!closesCall || !opensArgs) return null
  const sequenceZero = prev?.type === 'punct' && prev.value === ',' && tokens[index - 2]?.type === 'number' && tokens[index - 2]?.value === '0'
  return knownLoader || sequenceZero ? stringCallAfter(tokens, index + 2) : null
}

function scanToken(tokens: readonly Token[], index: number, hits: Set<string>): void {
  const token = tokens[index]
  if (token === undefined || token.type !== 'id') return
  const prev = tokens[index - 1]
  const propertyAccess = prev?.type === 'punct' && prev.value === '.'
  if ((token.value === 'import' || token.value === 'export') && propertyAccess) return
  if (token.value === 'import' || token.value === 'export') {
    scanImportOrExport(tokens, index, token.value, hits)
    return
  }
  const spec = callSpecAt(tokens, index)
  if (spec !== null) hits.add(spec)
}

export function findBannedImports(content: string): string[] {
  const tokens = tokenize(content)
  const hits = new Set<string>()
  for (let i = 0; i < tokens.length; i += 1) scanToken(tokens, i, hits)
  return BANNED_MODULES.filter((module) => hits.has(module))
}

const SCANNABLE_FILE = /\.(js|mjs|cjs)$/

export function isBannedScanTarget(target: string): boolean {
  if (!fs.existsSync(target)) return false
  return fs.statSync(target).isDirectory() || SCANNABLE_FILE.test(target)
}

export function scannableFiles(target: string): string[] {
  if (!isBannedScanTarget(target)) return []
  if (!fs.statSync(target).isDirectory()) return [target]
  return fs
    .readdirSync(target)
    .flatMap((name) => scannableFiles(path.join(target, name)))
}

export function scanBannedImports(target: string): string[] {
  return scannableFiles(target).flatMap((file) =>
    findBannedImports(fs.readFileSync(file, 'utf-8')).map((module) => `${file}: ${module}`)
  )
}
