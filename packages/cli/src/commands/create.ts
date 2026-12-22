import { Command } from 'commander'
import prompts, { type PromptObject } from 'prompts'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import { classifyPluginIcon, PLUGIN_CATEGORIES, SIDEBAR_WIDGET_TITLE_MAX } from '@omniscio/plugin-sdk'
import { ok, fail, info, warn, actionableError } from '../lib/output.js'

const CLI_VERSION: string = createRequire(import.meta.url)('../../package.json').version

const TEMPLATES = ['basic', 'with-backend', 'full', 'webview', 'widget'] as const
type Template = typeof TEMPLATES[number]

const isSvgPath = (icon: string): boolean => icon.toLowerCase().endsWith('.svg')

const CATEGORIES = PLUGIN_CATEGORIES
type Category = typeof CATEGORIES[number]

const isCategory = (value: string): value is Category => (CATEGORIES as readonly string[]).includes(value)

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const MAX_TAGS = 10
const MAX_TAG_LEN = 30
const SDK_RANGE_PART = '(?:0|[1-9]\\d*)(?:\\.(?:0|[1-9]\\d*|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?|[xX*](?:\\.(?:0|[1-9]\\d*|[xX*])){0,2}'
const SDK_COMPARATOR_RE = new RegExp(`^(?:\\^|~|>=|<=|>|<|=)?\\s*(?:${SDK_RANGE_PART})$`)
const SDK_HYPHEN_RE = new RegExp(`^(?:${SDK_RANGE_PART})\\s+-\\s+(?:${SDK_RANGE_PART})$`)

export function isValidScaffoldSdkRange(range: string): boolean {
  const trimmed = range.trim()
  if (trimmed.length === 0 || trimmed.length > 50) return false
  const normalized = trimmed.replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1')
  return normalized.split(/\s*\|\|\s*/).every((clause) => {
    const parts = clause.trim().split(/\s+/)
    if (parts[0] === '') return false
    if (parts.length === 3 && parts[1] === '-') return SDK_HYPHEN_RE.test(clause.trim())
    return parts.every((part) => SDK_COMPARATOR_RE.test(part))
  })
}

export function resolveScaffoldSdkVersion(requested?: string): string {
  if (requested === undefined) return CLI_VERSION
  const candidate = requested.trim()
  if (!isValidScaffoldSdkRange(candidate)) {
    actionableError(
      `Invalid scaffold SDK range: ${candidate}`,
      'Use a valid semver range such as ^4.0.0 or >=4.0.0 <5.0.0.',
    )
    process.exit(1)
  }
  return candidate
}

function scaffoldSdkDependency(range: string): string {
  if (range === CLI_VERSION) return `^${CLI_VERSION}`
  return /^\d+\.\d+\.\d+$/.test(range) ? `^${range}` : range
}

export function parseTagsInput(raw: string | undefined, fallbackCategory: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of (raw ?? '').split(',')) {
    const tag = part.trim().toLowerCase()
    if (tag.length === 0 || tag.length > MAX_TAG_LEN) continue
    if (/[\u0000-\u001f<>]/.test(tag)) continue
    if (seen.has(tag)) continue
    seen.add(tag)
    out.push(tag)
    if (out.length >= MAX_TAGS) break
  }
  return out.length > 0 ? out : [fallbackCategory]
}

export const WIDGET_PLUGIN_JS = `// Plain-JS sidebar plugin: sends data to a sidebar tile and switches it from the panel page.
const amc = window.Omniscio ?? window.AgentMC
const TILE = { widgetId: 'status' }
const OPEN_INBOX = { id: 'open-inbox', label: 'Open inbox', action: 'open-place', target: 'omniscio://inbox' }
const ROWS = [
  { label: 'Write the first widget', detail: 'done' },
  { label: 'Try the number face', detail: 'next', tone: 'needs-you' },
]
const toggleButton = document.getElementById('toggle')
const statusEl = document.getElementById('status')
let showingList = true

function say(text) {
  statusEl.textContent = text
}

function listSpec() {
  return { shape: 'list', title: 'Today', icon: 'Sparkles', items: ROWS, buttons: [OPEN_INBOX] }
}

function statSpec() {
  return { shape: 'stat', value: String(ROWS.length), label: 'things to do', icon: 'Sparkles', buttons: [OPEN_INBOX] }
}

async function render() {
  try {
    await amc.widget.set(showingList ? listSpec() : statSpec(), TILE)
    say(showingList ? 'The tile shows a list.' : 'The tile shows a number.')
  } catch (err) {
    say('That did not work: ' + (err instanceof Error ? err.message : String(err)))
  }
}

if (amc && amc.widget && amc.widget.set) {
  toggleButton.addEventListener('click', () => {
    showingList = !showingList
    render()
  })
  render()
} else {
  say('Omniscio.widget is not available here.')
}
`

const PANEL_THEME_TOKENS_CSS = `:root {
      color-scheme: light dark;
      --panel-fg: var(--surface-900, #1f2328);
      --panel-muted: var(--surface-600, #6b7280);
      --panel-line: var(--panel-border-color, #d8dee4);
      --panel-accent-rgb: var(--btn-accent-fill, var(--accent-rgb, 37 99 235));
      --panel-accent: rgb(var(--panel-accent-rgb));
      --panel-accent-hover: color-mix(in srgb, var(--panel-accent) 88%, black);
      --panel-accent-active: color-mix(in srgb, var(--panel-accent) 78%, black);
      --panel-on-accent: var(--on-accent-color, #ffffff);
      --panel-surface: var(--panel-bg, var(--surface-50, #ffffff));
      --panel-surface-hover: var(--panel-bg-hover, #f4f4f5);
      --panel-font: var(--font-family-body, system-ui, -apple-system, "Segoe UI", sans-serif);
      --panel-blur-radius: var(--panel-blur, 0px);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --panel-fg: var(--surface-900, #e6edf3);
        --panel-muted: var(--surface-600, #9aa4b2);
        --panel-line: var(--panel-border-color, #30363d);
        --panel-accent-rgb: var(--btn-accent-fill, var(--accent-rgb, 88 166 255));
        --panel-on-accent: var(--on-accent-color, #0d1117);
        --panel-surface: var(--panel-bg, var(--surface-50, #0d1117));
        --panel-surface-hover: var(--panel-bg-hover, #1f2328);
      }
    }`

export function buildWidgetPageHtml(displayName: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(displayName)}</title>
  <style>
    ${PANEL_THEME_TOKENS_CSS}
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font: 14px/1.5 var(--panel-font); padding: 16px 20px; background: var(--panel-surface); color: var(--panel-fg); }
    .panel { display: flex; flex-direction: column; gap: 8px; max-width: 640px; -webkit-backdrop-filter: blur(var(--panel-blur-radius)); backdrop-filter: blur(var(--panel-blur-radius)); }
    .panel__header { display: flex; align-items: center; gap: 8px; }
    h1 { margin: 0; font-size: 1rem; font-weight: 600; }
    p { margin: 0; color: var(--panel-muted); font-size: 0.875rem; }
    .panel__button { padding: 8px 14px; font: inherit; font-size: 0.875rem; border: 1px solid transparent; border-radius: 8px; background: var(--panel-accent); color: var(--panel-on-accent); cursor: pointer; }
    .panel__button:hover { background: var(--panel-accent-hover); }
    .panel__button:active { background: var(--panel-accent-active); }
    .panel__button:focus-visible { outline: 2px solid var(--panel-accent); outline-offset: 2px; }
    .panel__button:disabled { background: var(--panel-line); color: var(--panel-fg); cursor: not-allowed; }
  </style>
</head>
<body>
  <main class="panel">
    <header class="panel__header">
      <h1>${escapeHtml(displayName)}</h1>
    </header>
    <p>This page is the panel widget. The Status tile in the sidebar shows what plugin.js sends it.</p>
    <button class="panel__button" id="toggle">Switch the tile between a list and a number</button>
    <p id="status" role="status" aria-live="polite"></p>
  </main>
  <script src="plugin.js"></script>
</body>
</html>
`
}

function widgetTitle(text: string): string {
  return text.slice(0, SIDEBAR_WIDGET_TITLE_MAX).trim()
}

export function buildWidgetDeclarations(displayName: string): Record<string, unknown>[] {
  return [
    {
      id: 'status',
      title: widgetTitle(displayName),
      kind: 'tile',
      defaultSize: { w: 4, h: 3 },
      faces: ['list', 'stat'],
    },
    {
      id: 'panel',
      title: widgetTitle(`${displayName} panel`),
      kind: 'panel',
      defaultSize: { w: 4, h: 6 },
    },
  ]
}

export function buildBasicPageHtml(displayName: string, description: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(displayName)}</title>
  <style>
    ${PANEL_THEME_TOKENS_CSS}
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font: 14px/1.5 var(--panel-font); padding: 20px 24px; background: var(--panel-surface); color: var(--panel-fg); }
    .panel { display: flex; flex-direction: column; gap: 8px; max-width: 640px; -webkit-backdrop-filter: blur(var(--panel-blur-radius)); backdrop-filter: blur(var(--panel-blur-radius)); }
    .panel__header { display: flex; align-items: center; gap: 8px; }
    h1 { margin: 0; font-size: 1.125rem; font-weight: 600; }
    p { margin: 0; color: var(--panel-muted); }
    .panel__button { padding: 8px 16px; font: inherit; font-weight: 500; border: 1px solid transparent; border-radius: 8px; background: var(--panel-accent); color: var(--panel-on-accent); cursor: pointer; }
    .panel__button:hover { background: var(--panel-accent-hover); }
    .panel__button:active { background: var(--panel-accent-active); }
    .panel__button:focus-visible { outline: 2px solid var(--panel-accent); outline-offset: 2px; }
    .panel__button:disabled { background: var(--panel-line); color: var(--panel-fg); cursor: not-allowed; }
  </style>
</head>
<body>
  <main class="panel">
    <header class="panel__header">
      <h1>${escapeHtml(displayName)}</h1>
    </header>
    <p>${escapeHtml(description)}</p>
  </main>
  <script src="plugin.js"></script>
</body>
</html>`
}

export const DEV_SHELL_SECRET_FILES: readonly string[] = [
  'amc-dev-settings.json',
  '.amc-dev/',
]

export const SCAFFOLD_GITIGNORE = [
  '# Dependencies',
  'node_modules/',
  '',
  '# Build output',
  'dist/',
  '*.amcplugin',
  '',
  '# Secrets / local env — never commit these',
  '.env',
  '.env.*',
  '!.env.example',
  '*.local',
  ...DEV_SHELL_SECRET_FILES,
  '',
  '# Logs & editor / OS cruft',
  '*.log',
  '.DS_Store',
  '.vscode/',
  '.idea/',
  ''
].join('\n')

function gettingStartedBlock(isWebview: boolean): string[] {
  const commands = [
    'npm install       # install the SDK, the omniscio-plugin CLI' + (isWebview ? '' : ' + TypeScript'),
    'npm run dev       # launch the dev shell with hot reload',
    ...(isWebview ? [] : ['npm run build     # compile src/ to dist/']),
    'npm run validate  # check the manifest',
    'npm run package   # bundle a distributable .amcplugin',
  ]
  return ['```bash', ...commands, '```']
}

function layoutBlock(opts: { hasBackend: boolean; isWebview: boolean }): string[] {
  const { hasBackend, isWebview } = opts
  if (isWebview) {
    return [
      'manifest.json   plugin metadata, permissions, settings',
      'ui/             webview UI (index.html + plugin.js) — no build step, edit and reload',
    ]
  }
  return [
    'manifest.json   plugin metadata, permissions, settings',
    'src/ui/         webview UI (index.html + plugin.ts)',
    ...(hasBackend ? ['src/backend/    backend entry (onEnable / onDisable lifecycle)'] : []),
    'dist/           build output (gitignored)',
  ]
}

export function buildReadme(opts: {
  displayName: string
  description: string
  id: string
  category: string
  tags: string[]
  hasBackend: boolean
  isWebview: boolean
}): string {
  const { displayName, description, id, category, tags, hasBackend, isWebview } = opts
  return [
    `# ${displayName}`,
    '',
    description,
    '',
    `- **Plugin ID:** \`${id}\``,
    `- **Category:** ${category}`,
    `- **Tags:** ${tags.join(', ')}`,
    '',
    '## Getting started',
    '',
    ...gettingStartedBlock(isWebview),
    '',
    '## Project layout',
    '',
    '```',
    ...layoutBlock({ hasBackend, isWebview }),
    '```',
    '',
    '## Publishing',
    '',
    'Bump the version in `manifest.json`, then:',
    '',
    '```bash',
    'npm run package',
    'npx omniscio-plugin publish',
    '```',
    '',
    'See the [Omniscio Plugin SDK docs](https://docs.omniscio.com/sdk/) for the full guide.',
    ''
  ].join('\n')
}

export function buildPackageJson(opts: {
  id: string
  description: string
  author: string
  isWebview?: boolean
  hasBackend?: boolean
  sdkVersion?: string
}): Record<string, unknown> {
  const { id, description, author, isWebview = false, hasBackend = false, sdkVersion } = opts
  const scaffoldSdkRange = scaffoldSdkDependency(resolveScaffoldSdkVersion(sdkVersion))
  const pkg: Record<string, unknown> = {
    name: id,
    version: '1.0.0',
    private: true,
    type: 'module',
  }
  if (description) pkg.description = description
  if (author) pkg.author = author
  pkg.license = 'UNLICENSED'

  const scripts: Record<string, string> = isWebview
    ? {
        dev: 'omniscio-plugin dev',
        package: 'omniscio-plugin package',
        validate: 'omniscio-plugin validate',
      }
    : {
        build: 'omniscio-plugin build',
        dev: 'omniscio-plugin dev',
        package: 'omniscio-plugin package',
        validate: 'omniscio-plugin validate',
      }
  const devDependencies: Record<string, string> = isWebview
    ? { '@omniscio/plugin-cli': `^${CLI_VERSION}`, '@omniscio/plugin-sdk': scaffoldSdkRange }
    : { '@omniscio/plugin-cli': `^${CLI_VERSION}`, '@omniscio/plugin-sdk': scaffoldSdkRange, typescript: '^5.5.0' }
  if (hasBackend) {
    scripts.test = 'omniscio-plugin test'
    devDependencies['vitest'] = '^5.1.0'
  }
  pkg.scripts = scripts
  pkg.devDependencies = devDependencies
  return pkg
}

export function buildManifest(opts: {
  id: string
  displayName: string
  author: string
  description: string
  icon: string
  category: string
  tags: string[]
  template: Template
  sdkVersion?: string
}): Record<string, unknown> {
  const { id, displayName, author, description, icon, category, tags, template, sdkVersion } = opts
  const scaffoldSdkVersion = resolveScaffoldSdkVersion(sdkVersion)
  const isWebview = template === 'webview' || template === 'widget'
  const hasBackend = template === 'with-backend' || template === 'full'

  const manifest: Record<string, unknown> = {
    plugin: {
      id,
      name: displayName,
      version: '1.0.0',
      author,
      description,
      icon,
      category,
      license: { type: 'free' },
      tags,
    },
    settings: [],
    storage: { collections: {} },
    sdkVersion: scaffoldSdkVersion,
  }

  manifest.ui = {
    entryPoint: isWebview ? 'ui/index.html' : 'dist/ui/index.html',
    sidebar: { title: displayName, icon },
  }

  if (template === 'widget') {
    manifest.permissions = ['chrome', 'chrome.widget']
    manifest.ui = { ...(manifest.ui as Record<string, unknown>), widgets: buildWidgetDeclarations(displayName) }
  }

  if (hasBackend) {
    manifest.backend = { entryPoint: 'dist/backend/index.js' }
    manifest.permissions = ['storage']
  }

  if (template === 'full') {
    manifest.permissions = ['storage', 'cron', 'cli']
    manifest.cli = {
      endpoints: [
        { method: 'GET', path: 'status', description: 'Get plugin status', auth: true },
      ],
    }
  }

  return manifest
}

export function buildBackendSource(opts: { displayName: string; template: Template }): string {
  const { displayName, template } = opts
  if (template === 'full') {
    return `import type { PluginActivate } from '@omniscio/plugin-sdk'

const HEARTBEAT_JOB_ID = 'heartbeat'
const HEARTBEAT_SCHEDULE = '*/30 * * * *'

const activate: PluginActivate = (ctx) => {
  return {
    async onEnable() {
      await ctx.cron.register(HEARTBEAT_JOB_ID, HEARTBEAT_SCHEDULE, () => {
        ctx.log.info('${displayName} heartbeat')
      })
      ctx.log.info('${displayName} enabled')
    },

    async onDisable() {
      await ctx.cron.unregister(HEARTBEAT_JOB_ID)
      ctx.log.info('${displayName} disabled')
    },

    onSettingsChanged(settings) {
      ctx.log.info('Settings changed:', settings)
    },
  }
}

export default activate
`
  }
  return `import type { PluginActivate } from '@omniscio/plugin-sdk'

const activate: PluginActivate = (ctx) => {
  return {
    onEnable() {
      ctx.log.info('${displayName} enabled')
    },

    onDisable() {
      ctx.log.info('${displayName} disabled')
    },

    onSettingsChanged(settings) {
      ctx.log.info('Settings changed:', settings)
    },
  }
}

export default activate
`
}

export function buildBackendTestSource(opts: { displayName: string; id: string; template: Template }): string {
  const { displayName, id, template } = opts
  const header = [
    "import { describe, it, expect } from 'vitest'",
    "import { createTestContext } from '@omniscio/plugin-sdk/testing'",
    "import activate from './index.js'",
    '',
  ].join('\n')
  if (template === 'full') {
    return `${header}describe('${displayName} backend', () => {
  it('registers the heartbeat job and logs when it fires', async () => {
    const h = createTestContext({ pluginId: '${id}', pluginVersion: '1.0.0' })
    const backend = activate(h.ctx)
    await backend.onEnable?.()
    expect(h.logs.some((l) => l.message.includes('enabled'))).toBe(true)
    await h.runCron('heartbeat')
    expect(h.logs.some((l) => l.message.includes('heartbeat'))).toBe(true)
  })
})
`
  }
  return `${header}describe('${displayName} backend', () => {
  it('logs when enabled', () => {
    const h = createTestContext({ pluginId: '${id}', pluginVersion: '1.0.0' })
    const backend = activate(h.ctx)
    backend.onEnable?.()
    expect(h.logs.some((l) => l.message.includes('enabled'))).toBe(true)
  })
})
`
}

interface CreateOptions {
  template: string
  displayName?: string
  description?: string
  author?: string
  category?: string
  tags?: string
  icon?: string
  sdkVersion?: string
  skipInstall?: boolean
  skipGit?: boolean
}

export const createCommand = new Command('create')
  .argument('<name>', 'Plugin name (kebab-case)')
  .option('-t, --template <template>', 'Template: basic, with-backend, full, webview, widget', 'basic')
  .option('--display-name <name>', 'Display name (skips interactive prompt)')
  .option('--description <desc>', 'Plugin description')
  .option('--author <author>', 'Plugin author')
  .option('--category <category>', 'Plugin category', 'other')
  .option('--tags <tags>', 'Comma-separated discoverability tags (defaults to the category)')
  .option(
    '--icon <icon>',
    'Path to your logo inside the package (e.g. assets/icon.svg), or a Lucide icon name for a generic glyph',
    'assets/icon.svg'
  )
  .option('--sdk-version <range>', 'Semver range for the scaffold sdkVersion and SDK dependency (opt in to targeting an older host)')
  .option('--skip-install', 'Skip npm install')
  .option('--skip-git', 'Skip git init and initial commit')
  .description('Scaffold a new Omniscio plugin project')
  .action(async (name: string, opts: CreateOptions) => {
    const template = opts.template as Template
    if (!TEMPLATES.includes(template)) {
      actionableError(`Invalid template: ${template}`, `Choose from: ${TEMPLATES.join(', ')}`)
      process.exit(1)
    }

    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
      actionableError('Plugin name must be kebab-case', 'Use lowercase letters, numbers, and hyphens only.')
      process.exit(1)
    }

    const scaffoldSdkVersion = resolveScaffoldSdkVersion(opts.sdkVersion)
    if (opts.sdkVersion !== undefined) {
      warn(`Scaffold targets SDK range ${scaffoldSdkVersion}; APIs newer than that range will be refused by older hosts.`)
    }

    let displayName: string
    let description: string
    let author: string
    let category: Category
    let tags: string[]
    let icon: string

    const requestedCategory = opts.category ?? 'other'
    if (!isCategory(requestedCategory)) {
      actionableError(`Invalid category: ${opts.category}`, `Choose from: ${CATEGORIES.join(', ')}`)
      process.exit(1)
    }
    category = requestedCategory
    const needsPrompt = !opts.displayName || !opts.description || !opts.author
    if (!needsPrompt) {
      displayName = opts.displayName!
      description = opts.description!
      author = opts.author!
      tags = parseTagsInput(opts.tags, category)
      icon = opts.icon ?? 'assets/icon.svg'
    } else {
      const asked: PromptObject[] = []
      if (!opts.displayName) {
        asked.push({
          type: 'text',
          name: 'displayName',
          message: 'Display name',
          initial: name.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
        })
      }
      if (!opts.description) {
        asked.push({ type: 'text', name: 'description', message: 'Description', initial: 'An Omniscio plugin' })
      }
      if (!opts.author) asked.push({ type: 'text', name: 'author', message: 'Author' })
      asked.push(
        { type: 'select', name: 'category', message: 'Category', choices: CATEGORIES.map(c => ({ title: c, value: c })), initial: Math.max(0, CATEGORIES.indexOf(category)) },
        { type: 'text', name: 'tags', message: 'Tags (comma-separated, blank = category)', initial: opts.tags ?? '' },
        {
          type: 'text',
          name: 'icon',
          message: 'Icon — a path to your logo in the package (assets/icon.svg), or a Lucide name for a generic glyph',
          initial: opts.icon ?? 'assets/icon.svg'
        }
      )
      const response = await prompts(asked)
      displayName = opts.displayName ?? response.displayName
      description = opts.description ?? response.description
      author = opts.author ?? response.author

      if (!displayName || !description || !author) {
        fail('Cancelled')
        process.exit(1)
      }

      category = response.category ?? category
      tags = parseTagsInput(opts.tags ?? response.tags, category)
      icon = response.icon ?? opts.icon ?? 'assets/icon.svg'
    }

    const iconKind = classifyPluginIcon(icon)
    if (iconKind === 'unsafe-path') {
      actionableError(
        `Invalid --icon: ${icon}`,
        'Use a plain relative path inside the plugin (for example assets/icon.svg), a Lucide icon name, or an http(s) URL.'
      )
      process.exit(1)
    }

    const targetDir = path.resolve(process.cwd(), name)
    if (fs.existsSync(targetDir)) {
      fail(`Directory ${name} already exists`)
      process.exit(1)
    }

    info(`Scaffolding ${name} with template: ${template}...`)

    fs.mkdirSync(targetDir, { recursive: true })

    const manifest = buildManifest({ id: name, displayName, author, description, icon, category, tags, template, sdkVersion: scaffoldSdkVersion })

    const isWebview = template === 'webview' || template === 'widget'
    const uiRoot = isWebview ? path.join(targetDir, 'ui') : path.join(targetDir, 'src', 'ui')

    fs.mkdirSync(uiRoot, { recursive: true })

    fs.writeFileSync(
      path.join(uiRoot, 'index.html'),
      template === 'widget' ? buildWidgetPageHtml(displayName) : buildBasicPageHtml(displayName, description),
    )

    if (template === 'widget') {
      fs.writeFileSync(path.join(uiRoot, 'plugin.js'), WIDGET_PLUGIN_JS)
    } else if (isWebview) {
      fs.writeFileSync(path.join(uiRoot, 'plugin.js'), `// Plain-JS webview plugin — no build step. Edit and reload.
const amc = window.Omniscio ?? window.AgentMC

async function init() {
  const settings = await amc.settings.getAll()
  console.log('Plugin initialized with settings:', settings)
}

init()
`)
    } else {
      fs.writeFileSync(path.join(uiRoot, 'plugin.ts'), `import type { Omniscio } from '@omniscio/plugin-sdk/browser'

const amc: Omniscio = window.Omniscio ?? window.AgentMC

async function init() {
  const settings = await amc.settings.getAll()
  console.log('Plugin initialized with settings:', settings)
}

init()
`)
    }

    if (template === 'with-backend' || template === 'full') {
      fs.mkdirSync(path.join(targetDir, 'src', 'backend'), { recursive: true })

      fs.writeFileSync(
        path.join(targetDir, 'src', 'backend', 'index.ts'),
        buildBackendSource({ displayName, template }),
      )

      fs.writeFileSync(
        path.join(targetDir, 'src', 'backend', 'index.test.ts'),
        buildBackendTestSource({ displayName, id: name, template }),
      )
    }

    if (iconKind === 'packaged-path' && !isSvgPath(icon)) {
      info(`Add your logo at ${icon} before you package — the scaffold only writes an .svg placeholder.`)
    }
    if (iconKind === 'packaged-path' && isSvgPath(icon)) {
      const iconTarget = path.join(targetDir, icon)
      if (!fs.existsSync(iconTarget)) {
        fs.mkdirSync(path.dirname(iconTarget), { recursive: true })
        fs.writeFileSync(
          iconTarget,
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <!-- Placeholder logo for ${displayName}. Replace this file with your own mark. -->
  <rect x="3" y="3" width="18" height="18" rx="5" />
  <path d="M9 12h6M12 9v6" />
</svg>
`
        )
      }
    }

    fs.writeFileSync(path.join(targetDir, 'manifest.json'), JSON.stringify(manifest, null, 2))

    const hasBackend = template === 'with-backend' || template === 'full'
    fs.writeFileSync(
      path.join(targetDir, 'package.json'),
      JSON.stringify(
        buildPackageJson({ id: name, description, author, isWebview, hasBackend, sdkVersion: scaffoldSdkVersion }),
        null,
        2,
      ),
    )

    if (!isWebview) {
      fs.writeFileSync(path.join(targetDir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          declaration: true,
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
          outDir: 'dist',
          rootDir: 'src',
        },
        include: ['src'],
        exclude: ['**/*.test.ts'],
      }, null, 2))
    }

    fs.writeFileSync(path.join(targetDir, '.gitignore'), SCAFFOLD_GITIGNORE)

    fs.writeFileSync(
      path.join(targetDir, 'README.md'),
      buildReadme({
        displayName,
        description,
        id: name,
        category,
        tags,
        hasBackend,
        isWebview,
      }),
    )

    if (!opts.skipInstall) {
      info('Installing dependencies...')
      try {
        execSync('npm install', { cwd: targetDir, stdio: 'inherit' })
      } catch {
        actionableError(
          `Could not install dependencies in ./${name}/`,
          `The plugin files are scaffolded, but its dependencies are not installed. Finish the install with: cd ${name} && npm install. (Pass --skip-install to scaffold without installing next time.)`
        )
        process.exit(1)
      }
    }

    if (!opts.skipGit) {
      try {
        execSync('git init', { cwd: targetDir, stdio: 'pipe' })
      } catch {
        actionableError(
          `Could not initialize a git repository in ./${name}/`,
          `Git is not installed or refused to start. The plugin files are scaffolded — install git, then run: cd ${name} && git init && git add -A && git commit -m "Initial plugin scaffold". (Pass --skip-git to scaffold without git next time.)`
        )
        process.exit(1)
      }
      try {
        execSync('git add -A', { cwd: targetDir, stdio: 'pipe' })
        execSync('git commit -m "Initial plugin scaffold"', { cwd: targetDir, stdio: 'pipe' })
      } catch {
        actionableError(
          `Could not make the first commit in ./${name}/`,
          `The plugin files are scaffolded and the repository is initialized, but the commit failed — usually a missing git identity. Set it with: git config --global user.name "Your Name" && git config --global user.email "you@example.com", then run: cd ${name} && git add -A && git commit -m "Initial plugin scaffold". (Pass --skip-git to scaffold without git next time.)`
        )
        process.exit(1)
      }
    }

    ok(`Plugin scaffolded at ./${name}/`)
    console.log('\nNext steps:')
    console.log(`  cd ${name}`)
    if (opts.skipInstall) {
      console.log('  npm install')
    }
    if (!isWebview) {
      console.log('  npm run build')
    }
    console.log('  npm run dev')
    if (template === 'widget') {
      console.log('\nNote: the dev shell shows your widgets in its left Sidebar preview; the app draws the final look.')
    }
  })
