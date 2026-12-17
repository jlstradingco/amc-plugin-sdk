import { execFileSync } from 'node:child_process'
import { resolveInstalledPackageFile } from './node-modules-package.js'

const TYPESCRIPT_BIN = 'bin/tsc'

export class TypeScriptNotInstalledError extends Error {
  constructor() {
    super("Run 'npm install' in the plugin folder first — the plugin's own TypeScript is the only compiler this runs.")
    this.name = 'TypeScriptNotInstalledError'
  }
}

export function resolveTypeScriptBinary(cwd: string): string {
  const binary = resolveInstalledPackageFile(cwd, 'typescript', TYPESCRIPT_BIN)
  if (binary === null) throw new TypeScriptNotInstalledError()
  return binary
}

export function runTypeScript(cwd: string, args: string[], stdio: 'inherit' | 'pipe'): void {
  execFileSync(process.execPath, [resolveTypeScriptBinary(cwd), ...args], { cwd, stdio })
}
