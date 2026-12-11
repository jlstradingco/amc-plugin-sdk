import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import {
  isTypeScriptProject,
  collectFlatPackageEntries,
  collectPackageEntries,
  entryPointShips,
  entryPointState,
  findRootReadme,
  missingPackagedEntryPoints,
  resolveBannedScanDirs,
  unshippedTopLevelEntries,
} from '../lib/project.js'

let tmp: string

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amc-project-'))
})

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('isTypeScriptProject', () => {
  it('is true when tsconfig.json is present', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    expect(isTypeScriptProject(tmp)).toBe(true)
  })

  it('is false when there is no tsconfig.json (flat-JS plugin)', () => {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'ui'))
    expect(isTypeScriptProject(tmp)).toBe(false)
  })
})

describe('collectFlatPackageEntries', () => {
  it('includes the top-level dir of the UI entry point', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    const manifest = { ui: { entryPoint: 'ui/index.html' } }
    expect(collectFlatPackageEntries(tmp, manifest)).toEqual(['ui'])
  })

  it('includes the top-level dir of the titlebar widget page when it lives elsewhere', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.mkdirSync(path.join(tmp, 'widget'))
    const manifest = { ui: { entryPoint: 'ui/index.html', widget: { entryPoint: 'widget/popover.html' } } }
    expect(new Set(collectFlatPackageEntries(tmp, manifest))).toEqual(new Set(['ui', 'widget']))
  })

  it('includes backend, assets and prompts dirs when present', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.mkdirSync(path.join(tmp, 'backend'))
    fs.mkdirSync(path.join(tmp, 'assets'))
    fs.mkdirSync(path.join(tmp, 'prompts'))
    const manifest = {
      ui: { entryPoint: 'ui/index.html' },
      backend: { entryPoint: 'backend/index.js' },
    }
    const entries = collectFlatPackageEntries(tmp, manifest)
    expect(new Set(entries)).toEqual(new Set(['ui', 'backend', 'assets', 'prompts']))
  })

  it('omits conventional dirs that do not exist on disk', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    const manifest = { ui: { entryPoint: 'ui/index.html' } }
    const entries = collectFlatPackageEntries(tmp, manifest)
    expect(entries).not.toContain('assets')
    expect(entries).not.toContain('prompts')
  })

  it('never includes manifest.json (added separately by the packager)', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    const manifest = { ui: { entryPoint: 'manifest.json' } }
    expect(collectFlatPackageEntries(tmp, manifest)).not.toContain('manifest.json')
  })

  it('supports a top-level file entry point (no folder)', () => {
    fs.writeFileSync(path.join(tmp, 'index.html'), '<html></html>')
    const manifest = { ui: { entryPoint: 'index.html' } }
    expect(collectFlatPackageEntries(tmp, manifest)).toEqual(['index.html'])
  })
})

describe('collectPackageEntries', () => {
  it('is dist/ for a TypeScript plugin', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist'])
  })

  it('includes assets/ alongside dist/ for a TypeScript plugin when present', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'assets'))
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist', 'assets'])
  })

  it('includes a top-level folder the manifest names beside dist/ for a TypeScript plugin', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'ui'))
    const manifest = { ui: { entryPoint: 'ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist', 'ui'])
  })

  it('includes every top-level folder a TypeScript plugin names, whatever its pages are called', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.mkdirSync(path.join(tmp, 'windows'))
    const manifest = {
      ui: {
        entryPoint: 'ui/index.html',
        widget: { entryPoint: 'ui/widget.html' },
        windows: { main: { entryPoint: 'windows/main.html' } },
      },
    }
    expect(new Set(collectPackageEntries(tmp, manifest))).toEqual(new Set(['dist', 'ui', 'windows']))
  })

  it('delegates to flat entries for a flat-JS plugin', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    const manifest = { ui: { entryPoint: 'ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['ui'])
  })

  it('appends README.md last for a flat plugin, after its entry-point dirs', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.mkdirSync(path.join(tmp, 'backend'))
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Hi')
    const manifest = {
      ui: { entryPoint: 'ui/index.html' },
      backend: { entryPoint: 'backend/index.js' },
    }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['ui', 'backend', 'README.md'])
  })

  it('appends README.md last for a TypeScript plugin', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Hi')
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist', 'README.md'])
  })

  it('appends README.md after assets/ for a TypeScript plugin', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'assets'))
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Hi')
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist', 'assets', 'README.md'])
  })

  it('leaves entries unchanged when there is no README', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist'])
  })
})

describe('collectPackageEntries ships paths the manifest names', () => {
  it('ships a root icon file the manifest names, next to the build output', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.writeFileSync(path.join(tmp, 'icon.png'), 'PNG')
    const manifest = { plugin: { icon: 'icon.png' }, ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist', 'icon.png'])
  })

  it('ships the folder an icon path lives in', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'images'))
    fs.writeFileSync(path.join(tmp, 'images', 'logo.png'), 'PNG')
    const manifest = { plugin: { icon: 'images/logo.png' }, ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist', 'images'])
  })

  it('does not mistake a Lucide icon name for a file to ship', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    const manifest = { plugin: { icon: 'puzzle' }, ui: { entryPoint: 'dist/ui/index.html' } }
    expect(collectPackageEntries(tmp, manifest)).toEqual(['dist'])
  })
})

describe('unshippedTopLevelEntries', () => {
  it('names a top-level folder the package leaves out, so nothing is dropped in silence', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'locales'))
    fs.writeFileSync(path.join(tmp, 'locales', 'en.json'), '{}')
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(unshippedTopLevelEntries(tmp, manifest)).toContain('locales')
  })

  it('names a stray root file the manifest never references', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.writeFileSync(path.join(tmp, 'notes.txt'), 'x')
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(unshippedTopLevelEntries(tmp, manifest)).toContain('notes.txt')
  })

  it('never reports the build inputs or the files it always ships', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'src'))
    fs.writeFileSync(path.join(tmp, 'package.json'), '{}')
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Hi')
    const manifest = { ui: { entryPoint: 'dist/ui/index.html' } }
    expect(unshippedTopLevelEntries(tmp, manifest)).toEqual([])
  })
})

describe('findRootReadme', () => {
  it('finds README.md and returns its name', () => {
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Hi')
    expect(findRootReadme(tmp)).toBe('README.md')
  })

  it('finds a lower-case readme.md and returns it under its real on-disk name', () => {
    fs.writeFileSync(path.join(tmp, 'readme.md'), '# Hi')
    expect(findRootReadme(tmp)).toBe('readme.md')
  })

  it('ignores a directory named README.md', () => {
    fs.mkdirSync(path.join(tmp, 'README.md'))
    expect(findRootReadme(tmp)).toBeNull()
  })

  it('returns null on an empty directory', () => {
    expect(findRootReadme(tmp)).toBeNull()
  })
})

describe('resolveBannedScanDirs', () => {
  it('resolves a TypeScript project to its dist/ directory', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    expect(resolveBannedScanDirs(tmp, {})).toEqual([path.join(tmp, 'dist')])
  })

  it('resolves a TypeScript project with no dist/ to nothing, rather than a phantom path', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    expect(resolveBannedScanDirs(tmp, {})).toEqual([])
  })

  it('resolves a flat plugin to its as-authored entry dirs, not dist/', () => {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'ui'))
    const dirs = resolveBannedScanDirs(tmp, { ui: { entryPoint: 'ui/index.html' } })
    expect(dirs).toEqual([path.join(tmp, 'ui')])
  })

  it('leaves the packaged README out of a flat plugin\'s scan dirs', () => {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    fs.writeFileSync(path.join(tmp, 'README.md'), '# Hi')
    fs.mkdirSync(path.join(tmp, 'ui'))
    const dirs = resolveBannedScanDirs(tmp, { ui: { entryPoint: 'ui/index.html' } })
    expect(dirs).toEqual([path.join(tmp, 'ui')])
  })

  it('keeps a single-file code entry of a flat plugin, since the scanner reads files directly', () => {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    fs.writeFileSync(path.join(tmp, 'server.js'), 'export {}')
    const dirs = resolveBannedScanDirs(tmp, { backend: { entryPoint: 'server.js' } })
    expect(dirs).toEqual([path.join(tmp, 'server.js')])
  })

  it('drops a non-code root file of a flat plugin, which has nothing to scan', () => {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), '{}')
    fs.writeFileSync(path.join(tmp, 'index.html'), '<html></html>')
    expect(resolveBannedScanDirs(tmp, { ui: { entryPoint: 'index.html' } })).toEqual([])
  })

  it('returns absolute paths so a caller never has to re-join them', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    for (const d of resolveBannedScanDirs(tmp, {})) expect(path.isAbsolute(d)).toBe(true)
  })
})

describe('entryPointShips', () => {
  it('ships a page named by a flat plugin, wherever the manifest puts it', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.mkdirSync(path.join(tmp, 'widget'))
    const manifest = { ui: { entryPoint: 'ui/index.html', widget: { entryPoint: 'widget/popover.html' } } }
    expect(entryPointShips(tmp, manifest, 'widget/popover.html')).toEqual({
      ships: true,
      entries: expect.arrayContaining(['ui', 'widget']),
    })
  })

  it('ships a page a TypeScript plugin names in the manifest, alongside its build output', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.mkdirSync(path.join(tmp, 'dist'))
    const manifest = { ui: { entryPoint: 'ui/index.html', widget: { entryPoint: 'ui/widget.html' } } }
    const result = entryPointShips(tmp, manifest, 'ui/widget.html')
    expect(result.ships).toBe(true)
    expect(result.entries).toEqual(['dist', 'ui'])
  })

  it('accepts a page under dist/ in a TypeScript plugin', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    expect(entryPointShips(tmp, { ui: { widget: { entryPoint: 'dist/ui/widget.html' } } }, 'dist/ui/widget.html').ships).toBe(true)
  })
})

describe('missingPackagedEntryPoints', () => {
  it('names a page the package would not carry at all', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    const manifest = { ui: { entryPoint: 'ui/index.html' } }
    expect(missingPackagedEntryPoints(tmp, manifest)).toEqual([
      { label: 'ui entry point', path: 'ui/index.html' },
    ])
  })

  it('names a page missing from a folder the package does carry', () => {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}')
    fs.mkdirSync(path.join(tmp, 'dist'))
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.writeFileSync(path.join(tmp, 'ui', 'index.html'), '')
    const manifest = { ui: { entryPoint: 'ui/index.html', widget: { entryPoint: 'ui/widget.html' } } }
    expect(missingPackagedEntryPoints(tmp, manifest)).toEqual([
      { label: 'ui.widget entry point', path: 'ui/widget.html' },
    ])
  })

  it('finds nothing missing when every declared page is in the package', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    fs.writeFileSync(path.join(tmp, 'ui', 'index.html'), '')
    fs.writeFileSync(path.join(tmp, 'ui', 'widget.html'), '')
    const manifest = { ui: { entryPoint: 'ui/index.html', widget: { entryPoint: 'ui/widget.html' } } }
    expect(missingPackagedEntryPoints(tmp, manifest)).toEqual([])
  })
})

describe('entryPointState', () => {
  const write = (rel: string) => {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true })
    fs.writeFileSync(path.join(tmp, rel), '')
  }

  it('reports the built state, its source and its build folder when the declared file is on disk', () => {
    write('dist/ui/index.html')
    write('src/ui/index.html')
    expect(entryPointState(tmp, 'dist/ui/index.html')).toEqual({
      state: 'built',
      source: 'src/ui/index.html',
      buildDir: 'dist',
    })
  })

  it('is unbuilt, not built, when dist/ is absent and only the source exists', () => {
    write('src/ui/index.html')
    expect(entryPointState(tmp, 'dist/ui/index.html').state).toBe('unbuilt')
  })

  it('maps a backend .js entry point to its .ts source', () => {
    write('src/backend/index.ts')
    expect(entryPointState(tmp, 'dist/backend/index.js', true).source).toBe('src/backend/index.ts')
  })

  it('is stale when dist/ exists but lacks the declared file, because package will not rebuild it', () => {
    write('dist/backend/index.js')
    write('src/ui/index.html')
    expect(entryPointState(tmp, 'dist/ui/index.html').state).toBe('stale')
  })

  it('reads a ./-prefixed entry point the same as a plain one', () => {
    write('src/ui/index.html')
    expect(entryPointState(tmp, './dist/ui/index.html')).toEqual({
      state: 'unbuilt',
      source: 'src/ui/index.html',
      buildDir: 'dist',
    })
  })

  it('is missing when neither the declared file nor its source exists', () => {
    fs.mkdirSync(path.join(tmp, 'dist'))
    expect(entryPointState(tmp, 'dist/ui/index.html').state).toBe('missing')
  })

  it('treats a flat plugin page as built when the declared path itself exists', () => {
    write('ui/widget.html')
    expect(entryPointState(tmp, 'ui/widget.html').state).toBe('built')
  })

  it('reports a flat plugin page that is not on disk as missing', () => {
    fs.mkdirSync(path.join(tmp, 'ui'))
    expect(entryPointState(tmp, 'ui/widget.html').state).toBe('missing')
  })
})
