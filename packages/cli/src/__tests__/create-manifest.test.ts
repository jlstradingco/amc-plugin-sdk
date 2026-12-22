import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { validateManifest } from '@omniscio/plugin-sdk'
import {
  WIDGET_PLUGIN_JS,
  buildBasicPageHtml,
  buildManifest,
  buildWidgetDeclarations,
  buildWidgetPageHtml,
  createCommand,
  isValidScaffoldSdkRange,
  resolveScaffoldSdkVersion,
} from '../commands/create.js'

// Every template `omniscio-plugin create` scaffolds must produce a manifest the SDK's own
// validator accepts — otherwise a developer's first `omniscio-plugin validate` fails on a
// file they never touched. A key the host silently strips (cron, migrations) would validate
// and then do nothing, so the scaffold must never emit one.
const TEMPLATES = ['basic', 'with-backend', 'full', 'webview', 'widget'] as const

const base = {
  id: 'my-plugin',
  displayName: 'My Plugin',
  author: 'Ada Lovelace',
  description: 'Does a useful thing.',
  icon: 'puzzle',
  category: 'productivity',
  tags: ['productivity'],
}

describe('buildManifest', () => {
  it.each(TEMPLATES)('%s template passes validateManifest', (template) => {
    const manifest = buildManifest({ ...base, template })
    const result = validateManifest(manifest)
    expect(result.errors).toEqual([])
    expect(result.valid).toBe(true)
  })

  it('webview UI points at the flat-JS root entry point', () => {
    const manifest = buildManifest({ ...base, template: 'webview' }) as {
      ui: { entryPoint: string }
    }
    expect(manifest.ui.entryPoint).toBe('ui/index.html')
  })

  it('widget template is a flat webview that declares a sidebar tile and a panel', () => {
    const manifest = buildManifest({ ...base, template: 'widget' }) as {
      ui: { entryPoint: string; widget?: unknown; widgets: Array<Record<string, unknown>> }
      permissions: string[]
    }
    expect(manifest.ui.entryPoint).toBe('ui/index.html')
    expect(manifest.permissions).toEqual(['chrome', 'chrome.widget'])
    expect('widget' in manifest.ui).toBe(false)
    expect(manifest.ui.widgets).toEqual([
      { id: 'status', title: 'My Plugin', kind: 'tile', defaultSize: { w: 4, h: 3 }, faces: ['list', 'stat'] },
      { id: 'panel', title: 'My Plugin panel', kind: 'panel', defaultSize: { w: 4, h: 6 } },
    ])
    expect('backend' in manifest).toBe(false)
  })

  it('widget titles are cut to the 60-character manifest limit', () => {
    const displayName = 'A'.repeat(80)
    const widgets = buildWidgetDeclarations(displayName) as Array<{ title: string }>
    expect(widgets[0].title).toHaveLength(60)
    expect(widgets[1].title).toHaveLength(60)
  })

  it('a longest-allowed sidebar name still gives widget titles within the limit and a valid manifest', () => {
    const displayName = 'B'.repeat(50)
    const manifest = buildManifest({ ...base, displayName, template: 'widget' }) as {
      ui: { widgets: Array<{ title: string }> }
    }
    expect(manifest.ui.widgets.map((widget) => widget.title.length)).toEqual([50, 56])
    expect(validateManifest(manifest).errors).toEqual([])
  })

  it('only the widget template declares widgets', () => {
    for (const template of ['basic', 'with-backend', 'full', 'webview'] as const) {
      const manifest = buildManifest({ ...base, template }) as { ui: Record<string, unknown> }
      expect('widgets' in manifest.ui).toBe(false)
    }
  })

  it('compiled templates point UI at the dist build output', () => {
    const manifest = buildManifest({ ...base, template: 'basic' }) as {
      ui: { entryPoint: string }
    }
    expect(manifest.ui.entryPoint).toBe('dist/ui/index.html')
  })

  it('basic template ships no backend, permissions, cli or cron', () => {
    const manifest = buildManifest({ ...base, template: 'basic' })
    expect('backend' in manifest).toBe(false)
    expect('permissions' in manifest).toBe(false)
    expect('cli' in manifest).toBe(false)
    expect('cron' in manifest).toBe(false)
  })

  it('with-backend adds a backend entry and storage permission only', () => {
    const manifest = buildManifest({ ...base, template: 'with-backend' }) as {
      backend: { entryPoint: string }
      permissions: string[]
    }
    expect(manifest.backend.entryPoint).toBe('dist/backend/index.js')
    expect(manifest.permissions).toEqual(['storage'])
    expect('cron' in manifest).toBe(false)
    expect('cli' in manifest).toBe(false)
  })

  it('full template wires the cli endpoints and the cron permission without a dead cron block', () => {
    const manifest = buildManifest({ ...base, template: 'full' }) as {
      permissions: string[]
      cli: { endpoints: unknown[] }
    }
    expect(manifest.permissions).toEqual(['storage', 'cron', 'cli'])
    expect(manifest.cli.endpoints).toHaveLength(1)
    expect('cron' in manifest).toBe(false)
    expect('migrations' in manifest).toBe(false)
  })

  it('no template emits a manifest key the host strips', () => {
    for (const template of TEMPLATES) {
      const manifest = buildManifest({ ...base, template })
      expect('cron' in manifest).toBe(false)
      expect('migrations' in manifest).toBe(false)
    }
  })

  it('defaults the scaffold manifest sdkVersion to the CLI version', () => {
    const cliVersion: string = createRequire(import.meta.url)('../../package.json').version
    const manifest = buildManifest({ ...base, template: 'basic' })
    expect(manifest.sdkVersion).toBe(cliVersion)
  })

  it('an explicit scaffold sdkVersion range reaches the manifest', () => {
    const manifest = buildManifest({ ...base, template: 'basic', sdkVersion: '^3.7.1' })
    expect(manifest.sdkVersion).toBe('^3.7.1')
  })

  it('resolves the scaffold sdkVersion from the optional range or the CLI version', () => {
    const cliVersion: string = createRequire(import.meta.url)('../../package.json').version
    expect(resolveScaffoldSdkVersion('^3.7.1')).toBe('^3.7.1')
    expect(resolveScaffoldSdkVersion(undefined)).toBe(cliVersion)
    expect(isValidScaffoldSdkRange('^3.7.1')).toBe(true)
    expect(isValidScaffoldSdkRange('>= 3.6.0')).toBe(true)
    expect(isValidScaffoldSdkRange('3.7.1')).toBe(true)
    for (const unreadableByApp of ['>=3.6.0 <3.8.0', '^3.0.0 || ^4.0.0', '3.0.0 - 4.0.0', '3.7.x', '*', '^4']) {
      expect(isValidScaffoldSdkRange(unreadableByApp), unreadableByApp).toBe(false)
    }
    expect(isValidScaffoldSdkRange('not-a-range')).toBe(false)
    expect(isValidScaffoldSdkRange('')).toBe(false)
  })

  it('create --sdk-version opts into an older SDK range and warns', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omniscio-create-sdk-'))
    const previous = process.cwd()
    const originalWarn = console.warn
    const warnings: string[] = []
    console.warn = (...args: unknown[]) => {
      warnings.push(args.join(' '))
    }
    process.chdir(dir)
    try {
      await createCommand.parseAsync([
        'node',
        'create',
        'sdk-range-plugin',
        '--display-name',
        'SDK Range Plugin',
        '--description',
        'Checks the scaffold SDK range.',
        '--author',
        'Ada Lovelace',
        '--category',
        'productivity',
        '--sdk-version',
        '^3.5.0',
        '--skip-install',
        '--skip-git',
      ])
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'sdk-range-plugin', 'manifest.json'), 'utf8'))
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'sdk-range-plugin', 'package.json'), 'utf8'))
      expect(manifest.sdkVersion).toBe('^3.5.0')
      expect(Reflect.get(pkg.devDependencies, '@omniscio/plugin-sdk')).toBe('^3.5.0')
      expect(warnings.filter((line) => line.includes('refused by older hosts'))).toHaveLength(1)
    } finally {
      console.warn = originalWarn
      process.chdir(previous)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

})

describe('widget template page files', () => {
  it('plugin.js sets the status tile, guards the call, and has a switch with a status line', () => {
    expect(WIDGET_PLUGIN_JS).toContain("{ widgetId: 'status' }")
    expect(WIDGET_PLUGIN_JS).toContain('if (amc && amc.widget && amc.widget.set)')
    expect(WIDGET_PLUGIN_JS).toContain("shape: 'list'")
    expect(WIDGET_PLUGIN_JS).toContain("shape: 'stat'")
    expect(WIDGET_PLUGIN_JS).toContain("action: 'open-place'")
    expect(WIDGET_PLUGIN_JS).toContain("getElementById('toggle')")
    expect(WIDGET_PLUGIN_JS).toContain("getElementById('status')")
  })

  it('plugin.js is a plain script with one header line of comment and nothing else', () => {
    const commentLines = WIDGET_PLUGIN_JS.split(/\r?\n/).filter((line) => line.trim().startsWith('//'))
    expect(commentLines).toHaveLength(1)
  })

  it('the page carries the elements plugin.js looks up, and escapes the display name', () => {
    const html = buildWidgetPageHtml('Tom & <Jerry>')
    expect(html).toContain('id="toggle"')
    expect(html).toContain('id="status"')
    expect(html).toContain('<script src="plugin.js"></script>')
    expect(html).toContain('Tom &amp; &lt;Jerry&gt;')
    expect(html).not.toContain('<Jerry>')
  })

  it('the basic page still shows the description', () => {
    expect(buildBasicPageHtml('Name', 'A "quoted" <b>thing</b>')).toContain(
      'A &quot;quoted&quot; &lt;b&gt;thing&lt;/b&gt;',
    )
  })
})
