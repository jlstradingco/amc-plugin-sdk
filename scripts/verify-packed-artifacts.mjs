// @script what="Verifies a folder of packed Omniscio plugin SDK tarballs: every package carries no workspace range, its packed version equals the source package.json, all three versions are equal, and the folder is written to or compared against a sha512 digest manifest that rejects any unlisted tarball." kind="entrypoint" owner="plugin-sdk"
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DIGEST_MANIFEST_NAME,
  PACKAGE_DIRS,
  PACKED_MANIFEST_SCHEMA,
  SDK_ROOT,
  assertPackedTarball,
  readPackage,
  sha512Integrity,
  tarballName
} from './publish-unreleased.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
export const MANIFEST_SCHEMA = PACKED_MANIFEST_SCHEMA
export { DIGEST_MANIFEST_NAME, sha512Integrity }
export const MANIFEST_NAME = DIGEST_MANIFEST_NAME

function assertSameVersions(packages) {
  const versions = new Set(packages.map((pkg) => pkg.version))
  if (versions.size !== 1) {
    throw new Error(`packed package versions differ: ${packages.map((pkg) => `${pkg.name}@${pkg.version}`).join(', ')}`)
  }
}

function assertNoUnexpectedTarballs(dir, packages, list) {
  const expected = new Set(packages.map((pkg) => tarballName(pkg)))
  const unexpected = list(dir).filter((name) => name.endsWith('.tgz') && !expected.has(name))
  if (unexpected.length > 0) throw new Error(`unexpected tarball(s) in ${dir}: ${unexpected.join(', ')}`)
}

function readEntry(pkg, dir, read) {
  const file = tarballName(pkg)
  const fullPath = path.join(dir, file)
  if (!existsSync(fullPath)) throw new Error(`missing packed tarball for ${pkg.name}@${pkg.version}: ${fullPath}`)
  const bytes = read(fullPath)
  assertPackedTarball(pkg, bytes)
  return { name: pkg.name, version: pkg.version, file, sha512: sha512Integrity(bytes) }
}

function compareManifest(manifest, entries) {
  if (!manifest || manifest.schema !== MANIFEST_SCHEMA) {
    throw new Error(`unsupported packed artifact manifest schema: ${manifest?.schema}`)
  }
  if (!Array.isArray(manifest.packages)) throw new Error('packed artifact manifest has no packages list')
  if (manifest.packages.length !== entries.length) {
    throw new Error(`manifest lists ${manifest.packages.length} package(s), expected ${entries.length}`)
  }
  const byFile = new Map(manifest.packages.map((item) => [item.file, item]))
  if (byFile.size !== manifest.packages.length) throw new Error('manifest lists the same tarball twice')
  for (const entry of entries) {
    const listed = byFile.get(entry.file)
    if (!listed) throw new Error(`packed artifact ${entry.file} is missing from the manifest`)
    for (const field of ['name', 'version', 'sha512']) {
      if (listed[field] !== entry[field]) {
        throw new Error(`packed artifact ${entry.file} ${field} does not match the manifest (packed ${entry[field]}, manifest ${listed[field]})`)
      }
    }
  }
  const expectedFiles = new Set(entries.map((entry) => entry.file))
  const unknown = manifest.packages.find((item) => !expectedFiles.has(item.file))
  if (unknown) throw new Error(`manifest lists a tarball that is not one of the packed packages: ${unknown.file}`)
  return manifest
}

function collectEntries(root, dir, read, list) {
  if (!dir) throw new Error('verify-packed-artifacts needs a packed artifacts directory')
  const resolvedDir = path.resolve(root, dir)
  if (!existsSync(resolvedDir)) throw new Error(`packed artifacts directory does not exist: ${resolvedDir}`)
  const packages = PACKAGE_DIRS.map((packageDir) => readPackage(root, packageDir))
  assertSameVersions(packages)
  assertNoUnexpectedTarballs(resolvedDir, packages, list)
  const entries = packages.map((pkg) => readEntry(pkg, resolvedDir, read))
  return { resolvedDir, entries }
}

export function writeDigestManifest(dir, { root = SDK_ROOT, read = readFileSync, list = readdirSync, manifestPath = null } = {}) {
  const { resolvedDir, entries } = collectEntries(root, dir, read, list)
  const manifest = { schema: MANIFEST_SCHEMA, packages: entries }
  const target = manifestPath ? path.resolve(root, manifestPath) : path.join(resolvedDir, DIGEST_MANIFEST_NAME)
  writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`)
  return entries
}

function verifyEntries(root, dir, read, list, manifestPath, writeManifest) {
  if (writeManifest) {
    const entries = writeDigestManifest(dir, { root, read, list, manifestPath })
    return { ok: true, reasons: [], manifest: { schema: MANIFEST_SCHEMA, packages: entries } }
  }
  const { resolvedDir, entries } = collectEntries(root, dir, read, list)
  const target = manifestPath ? path.resolve(root, manifestPath) : path.join(resolvedDir, DIGEST_MANIFEST_NAME)
  if (!existsSync(target)) throw new Error(`packed artifact manifest does not exist: ${target}`)
  const manifest = compareManifest(JSON.parse(readFileSync(target, 'utf8')), entries)
  return { ok: true, reasons: [], manifest }
}

export function verifyPackedArtifacts({
  root = SDK_ROOT, dir, read = readFileSync, list = readdirSync,
  manifestPath = null, writeManifest = false
} = {}) {
  try {
    return verifyEntries(root, dir, read, list, manifestPath, writeManifest)
  } catch (error) {
    return { ok: false, reasons: [error.message], manifest: null }
  }
}

function cliOption(args, flag) {
  const index = args.indexOf(flag)
  if (index < 0) return null
  const value = args[index + 1]
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`)
  return value
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(THIS_FILE)) {
  try {
    const args = process.argv.slice(2)
    const dir = cliOption(args, '--dir')
    if (!dir) throw new Error('--dir <packed artifacts> is required')
    const result = verifyPackedArtifacts({
      root: cliOption(args, '--root') ?? SDK_ROOT,
      dir,
      manifestPath: cliOption(args, '--manifest'),
      writeManifest: args.includes('--write-manifest')
    })
    if (!result.ok) {
      for (const reason of result.reasons) console.error(`[verify-packed-artifacts] ${reason}`)
      process.exitCode = 1
    } else {
      const packages = result.manifest?.packages ?? []
      console.log(`verified ${packages.length} packed artifact(s): ${packages.map((entry) => entry.file).join(', ')}`)
    }
  } catch (error) {
    console.error(`[verify-packed-artifacts] ${error.message}`)
    process.exitCode = 1
  }
}
