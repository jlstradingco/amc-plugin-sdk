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

interface SkipCodeFrame {
  readonly kind: 'code'
  depth: number
}

interface SkipTemplateFrame {
  readonly kind: 'template'
}

type SkipFrame = SkipCodeFrame | SkipTemplateFrame

function stepSkipTemplate(content: string, start: number, frames: SkipFrame[]): number {
  const ch = content[start]
  if (ch === '\\') return start + 2
  if (ch === '`') {
    frames.pop()
    return start + 1
  }
  if (ch === '$' && content[start + 1] === '{') {
    frames.push({ kind: 'code', depth: 1 })
    return start + 2
  }
  return start + 1
}

function stepSkipCode(content: string, start: number, frame: SkipCodeFrame, frames: SkipFrame[]): number {
  const ch = content[start]
  if (ch === '"' || ch === "'") return readStringToken(content, start).next
  if (ch === '`') {
    frames.push({ kind: 'template' })
    return start + 1
  }
  if (ch === '/' && content[start + 1] === '/') return skipLineComment(content, start)
  if (ch === '/' && content[start + 1] === '*') return skipBlockComment(content, start)
  if (ch === '{') {
    frame.depth += 1
    return start + 1
  }
  if (ch === '}') {
    frame.depth -= 1
    if (frame.depth === 0) frames.pop()
    return start + 1
  }
  return start + 1
}

function skipBracedExpression(content: string, openIndex: number): number {
  const frames: SkipFrame[] = [{ kind: 'code', depth: 1 }]
  let i = openIndex + 1
  while (i < content.length) {
    const frame = frames[frames.length - 1]
    if (frame === undefined) return i
    i = frame.kind === 'template'
      ? stepSkipTemplate(content, i, frames)
      : stepSkipCode(content, i, frame, frames)
  }
  return i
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

interface TokenizeCodeFrame {
  readonly kind: 'code'
  readonly content: string
  i: number
  readonly tokens: Token[]
}

interface TokenizeTemplateFrame {
  readonly kind: 'template'
  readonly content: string
  i: number
  next: number
  readonly tokens: Token[]
}

type TokenizeFrame = TokenizeCodeFrame | TokenizeTemplateFrame

function appendTokens(target: Token[], source: readonly Token[]): void {
  for (const token of source) target.push(token)
}

function finishTemplateFrame(stack: TokenizeFrame[], frame: TokenizeTemplateFrame): void {
  stack.pop()
  const parent = stack[stack.length - 1]
  if (parent === undefined || parent.kind !== 'code') return
  appendTokens(parent.tokens, frame.tokens)
  parent.i = frame.next
}

function stepTokenizeCode(stack: TokenizeFrame[], frame: TokenizeCodeFrame): Token[] | null {
  if (frame.i >= frame.content.length) {
    stack.pop()
    const parent = stack[stack.length - 1]
    if (parent === undefined) return frame.tokens
    if (parent.kind === 'template') appendTokens(parent.tokens, frame.tokens)
    return null
  }
  if (frame.content[frame.i] === '`') {
    stack.push({ kind: 'template', content: frame.content, i: frame.i + 1, next: 0, tokens: [] })
    return null
  }
  const read = readTokenAt(frame.content, frame.i, frame.tokens[frame.tokens.length - 1])
  if (read.token !== null) frame.tokens.push(read.token)
  frame.i = read.next
  return null
}

function stepTokenizeTemplate(stack: TokenizeFrame[], frame: TokenizeTemplateFrame): void {
  if (frame.i >= frame.content.length) {
    frame.next = frame.i
    finishTemplateFrame(stack, frame)
    return
  }
  const ch = frame.content[frame.i]
  if (ch === '\\') {
    frame.i += 2
    return
  }
  if (ch === '`') {
    frame.next = frame.i + 1
    finishTemplateFrame(stack, frame)
    return
  }
  if (ch === '$' && frame.content[frame.i + 1] === '{') {
    const end = skipBracedExpression(frame.content, frame.i + 1)
    stack.push({ kind: 'code', content: frame.content.slice(frame.i + 2, end - 1), i: 0, tokens: [] })
    frame.i = end
    return
  }
  frame.i += 1
}

function tokenize(content: string): Token[] {
  const stack: TokenizeFrame[] = [{ kind: 'code', content, i: 0, tokens: [] }]
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]
    if (frame === undefined) return []
    if (frame.kind === 'template') stepTokenizeTemplate(stack, frame)
    else {
      const finished = stepTokenizeCode(stack, frame)
      if (finished !== null) return finished
    }
  }
  return []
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
