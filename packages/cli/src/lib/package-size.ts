import * as path from 'node:path'
import { ArchiveError, openArchive, type ArchiveEntry } from './archive.js'
import { PACKAGE_SIZE_CHECK_NAME, checkPackageSize, type PreflightResult } from './publish-preflight.js'

function unreadableArchive(archivePath: string, error: unknown): PreflightResult {
  const reason = error instanceof ArchiveError ? ` (${error.message})` : ''
  return {
    name: PACKAGE_SIZE_CHECK_NAME,
    status: 'fail',
    message: `Could not read ${path.basename(archivePath)} to check its size${reason}`,
    suggestion: "Run 'omniscio-plugin package' to rebuild it."
  }
}

export function packageSizeResult(archivePath: string): PreflightResult {
  let entries: ArchiveEntry[]
  try {
    entries = openArchive(archivePath).entries
  } catch (error) {
    return unreadableArchive(archivePath, error)
  }
  return checkPackageSize(entries)
}
