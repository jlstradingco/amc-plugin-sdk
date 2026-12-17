import * as fs from 'node:fs'
import * as path from 'node:path'

function realPathOr(filePath: string): string {
  try {
    return fs.realpathSync(filePath)
  } catch {
    return filePath
  }
}

export function findInstalledPackageDir(cwd: string, packageName: string): string | null {
  const segments = packageName.split('/')
  let dir = path.resolve(cwd)
  for (;;) {
    const packageJson = path.join(dir, 'node_modules', ...segments, 'package.json')
    if (fs.existsSync(packageJson)) return path.dirname(realPathOr(packageJson))
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

export function resolveInstalledPackageFile(
  cwd: string,
  packageName: string,
  ...relativeSegments: string[]
): string | null {
  const packageDir = findInstalledPackageDir(cwd, packageName)
  if (packageDir === null) return null
  const candidate = path.join(packageDir, ...relativeSegments)
  return fs.existsSync(candidate) ? realPathOr(candidate) : null
}
