import { DIGEST_MANIFEST_NAME, PACKED_MANIFEST_SCHEMA, sha512Integrity } from './publish-unreleased.mjs'

export interface DigestEntry {
  name: string
  version: string
  file: string
  sha512: string
  [key: string]: unknown
}

export interface PackedManifest {
  schema: string
  packages: DigestEntry[]
  [key: string]: unknown
}

export type ReadText = (path: string, encoding?: string) => string | Buffer
export type ListFiles = (dir: string) => string[]

export function writeDigestManifest(
  dir: string | undefined,
  options?: { root?: string; read?: ReadText; list?: ListFiles; manifestPath?: string | null }
): DigestEntry[]
export function verifyPackedArtifacts(options?: {
  root?: string
  dir?: string
  read?: ReadText
  list?: ListFiles
  manifestPath?: string | null
  writeManifest?: boolean
}): { ok: boolean; reasons: string[]; manifest: PackedManifest | null }
export const MANIFEST_SCHEMA: typeof PACKED_MANIFEST_SCHEMA
export const MANIFEST_NAME: typeof DIGEST_MANIFEST_NAME
export { DIGEST_MANIFEST_NAME, sha512Integrity }
