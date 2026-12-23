import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as vm from 'node:vm'
import ts from 'typescript'

const DOCS = path.resolve(__dirname, '../../../../docs')
const CODE_LANGS = new Set(['typescript', 'ts', 'javascript', 'js'])
const DB_METHODS = new Set([
  'insert',
  'query',
  'update',
  'updateIf',
  'deleteWhere',
  'upsert',
  'writeBatch'
])

interface CodeBlock {
  file: string
  line: number
  lang: string
  body: string
}

function markdownPages(dir: string): string[] {
  const pages: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === '.vitepress' || entry.name === 'public' || entry.name === 'node_modules') continue
      pages.push(...markdownPages(path.join(dir, entry.name)))
      continue
    }
    if (entry.name.endsWith('.md')) pages.push(path.join(dir, entry.name))
  }
  return pages.sort()
}

function codeBlocks(file: string): CodeBlock[] {
  const lines = fs.readFileSync(file, 'utf-8').split('\n')
  const blocks: CodeBlock[] = []
  let index = 0
  while (index < lines.length) {
    const open = /^```(\w*)\s*$/.exec(lines[index] ?? '')
    if (!open) {
      index += 1
      continue
    }
    let end = index + 1
    while (end < lines.length && !/^```\s*$/.test(lines[end] ?? '')) end += 1
    blocks.push({
      file: path.relative(DOCS, file).split(path.sep).join('/'),
      line: index + 1,
      lang: open[1] ?? '',
      body: lines.slice(index + 1, end).join('\n')
    })
    index = end + 1
  }
  return blocks
}

function parse(code: string): ts.SourceFile {
  return ts.createSourceFile('sample.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
}

function isPropertyName(node: ts.Identifier): boolean {
  const parent = node.parent
  if (!parent) return false
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true
  if (ts.isPropertySignature(parent) && parent.name === node) return true
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent)) return true
  if (ts.isInterfaceDeclaration(parent) && parent.name === node) return true
  if (ts.isTypeAliasDeclaration(parent) && parent.name === node) return true
  if (ts.isTypeReferenceNode(parent) && parent.typeName === node) return true
  if (ts.isQualifiedName(parent)) return true
  return false
}

function insideType(node: ts.Node): boolean {
  let current = node.parent
  while (current) {
    if (
      ts.isTypeNode(current) ||
      ts.isTypeLiteralNode(current) ||
      ts.isInterfaceDeclaration(current) ||
      ts.isTypeAliasDeclaration(current)
    ) {
      return true
    }
    if (ts.isExpression(current)) return false
    current = current.parent
  }
  return false
}

describe('docs database samples', () => {
  const pages = ['api/db.md', 'api/cli.md'].map((name) => path.join(DOCS, name))

  it('never pass true or false to a db call', () => {
    const offenders: string[] = []
    for (const page of pages) {
      for (const block of codeBlocks(page)) {
        if (!CODE_LANGS.has(block.lang)) continue
        const source = parse(block.body)
        const visit = (node: ts.Node): void => {
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const callee = node.expression
            const receiver = callee.expression
            const isDbReceiver =
              (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'db') ||
              (ts.isIdentifier(receiver) && receiver.text === 'db')
            if (isDbReceiver && DB_METHODS.has(callee.name.text)) {
              for (const argument of node.arguments) {
                const scan = (inner: ts.Node): void => {
                  if (inner.kind === ts.SyntaxKind.TrueKeyword || inner.kind === ts.SyntaxKind.FalseKeyword) {
                    const { line } = source.getLineAndCharacterOfPosition(inner.getStart(source))
                    offenders.push(`${block.file}:${block.line + 1 + line}: ${callee.name.text} passes ${inner.getText(source)}`)
                  }
                  ts.forEachChild(inner, scan)
                }
                scan(argument)
              }
            }
          }
          ts.forEachChild(node, visit)
        }
        visit(source)
      }
    }
    expect(offenders).toEqual([])
  })

  it('states the 0/1 rule once on the database page', () => {
    const page = fs.readFileSync(path.join(DOCS, 'api/db.md'), 'utf-8')
    expect(page).toContain('**Booleans are stored and compared as `0` and `1`.**')
  })
})

function isTopLevelAwait(node: ts.Node): boolean {
  let current = node.parent
  while (current && !ts.isSourceFile(current)) {
    if (
      ts.isFunctionLike(current) ||
      ts.isClassStaticBlockDeclaration(current) ||
      ts.isPropertyDeclaration(current)
    ) {
      return false
    }
    current = current.parent
  }
  return true
}

function topLevelAwaitLines(code: string): number[] {
  const source = parse(code)
  const lines: number[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isAwaitExpression(node) && isTopLevelAwait(node)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
      lines.push(line + 1)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return lines
}

function isPanelBlock(block: CodeBlock): boolean {
  if (/createTestContext|\bh\.Omniscio\b/.test(block.body)) return false
  if (/^\/\/\s*(Frontend|Webview|panel)\b/im.test(block.body)) return true
  return /\bwindow\.(?:Omniscio|AgentMC)\b|\b(?:Omniscio|AgentMC)\.|\b(?:amc|omniscio)\./.test(block.body)
}

function sectionLabelAt(block: CodeBlock, line: number): string {
  let label = ''
  const lines = block.body.split('\n')
  for (let index = 0; index < Math.min(line, lines.length); index++) {
    const marker = /^\/\/\s*(Frontend|Backend|Webview|panel)\b/i.exec((lines[index] ?? '').trim())
    if (marker) label = (marker[1] ?? '').toLowerCase()
  }
  return label
}

describe('docs panel samples', () => {
  const blocks = markdownPages(DOCS).flatMap(codeBlocks).filter((block) => CODE_LANGS.has(block.lang))

  it('finds the plugin guide samples', () => {
    expect(blocks.length).toBeGreaterThan(100)
  })

  it('uses window.Omniscio rather than a bare Omniscio global', () => {
    const offenders: string[] = []
    for (const block of blocks) {
      const source = parse(block.body)
      const visit = (node: ts.Node): void => {
        if (
          ts.isIdentifier(node) &&
          (node.text === 'Omniscio' || node.text === 'AgentMC') &&
          !isPropertyName(node) &&
          !insideType(node)
        ) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
          offenders.push(`${block.file}:${block.line + 1 + line}: ${(block.body.split('\n')[line] ?? '').trim()}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(offenders).toEqual([])
  })

  it('keeps every panel sample free of top-level await', () => {
    const offenders: string[] = []
    for (const block of blocks) {
      if (!isPanelBlock(block)) continue
      for (const line of topLevelAwaitLines(block.body)) {
        const label = sectionLabelAt(block, line)
        if (label === 'backend') continue
        offenders.push(`${block.file}:${block.line + line}${label ? ` (${label})` : ''}`)
      }
    }
    expect(offenders).toEqual([])
  })
})

describe('widgets guide quick start', () => {
  const page = fs.readFileSync(path.join(DOCS, 'guide/widgets.md'), 'utf-8')
  const quickStart = page.slice(page.indexOf('## Quick start'), page.indexOf('## Put it in the widget sidebar'))
  const manifest = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(quickStart)?.[1] ?? '{}') as {
    ui?: { entryPoint?: string }
  }

  it('runs the plain-JavaScript file the manifest page loads', () => {
    expect(manifest.ui?.entryPoint).toBe('ui/index.html')
    expect(quickStart).not.toContain('src/ui/plugin.ts')
    expect(quickStart).toContain('`ui/index.html`')
    expect(quickStart).toContain('`ui/plugin.js`')
    const html = /`ui\/index\.html`:[\s\S]*?```html\n([\s\S]*?)\n```/.exec(quickStart)?.[1] ?? ''
    expect(html).toContain('<script src="plugin.js"></script>')
    const script = /`ui\/plugin\.js`:[\s\S]*?```javascript\n([\s\S]*?)\n```/.exec(quickStart)?.[1] ?? ''
    expect(script).not.toBe('')
    expect(() => new vm.Script(script)).not.toThrow()
  })
})
