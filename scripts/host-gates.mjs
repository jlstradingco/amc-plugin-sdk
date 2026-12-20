// @script what="Owns the version-bound host-gate document format, validation and named hold reasons shared by the comparator, release prep, mirror and publisher." kind="helper" owner="plugin-sdk"
import { readFileSync } from 'node:fs'
import { canonicalJson, sha256Hex } from './release-decision.mjs'

export const HOST_GATES_SCHEMA = 'omniscio.plugin-host-gates/1'
export const HOST_GATES_DATA_DIR = 'release-data/host-gates'
export const HOST_GATES_CURRENT_FILE = 'current.json'
export const HOST_GATES_CURRENT_PATH = `${HOST_GATES_DATA_DIR}/${HOST_GATES_CURRENT_FILE}`

export function hostGatesRelativePath(version) {
  return `${HOST_GATES_DATA_DIR}/${version}.json`
}

function failure(role, kind, detail) {
  return { ok: false, kind, role, reason: `${role} host gates ${kind}: ${detail}` }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateMethod(item, index) {
  if (!isRecord(item)) return `methods[${index}] must be an object`
  if (typeof item.method !== 'string' || item.method === '') return `methods[${index}].method must be a non-empty string`
  if (item.permissions !== undefined) {
    if (!Array.isArray(item.permissions) || item.permissions.some((permission) => typeof permission !== 'string')) {
      return `methods[${index}].permissions must be an array of strings`
    }
  }
  if (item.gate !== undefined && typeof item.gate !== 'string' && !isRecord(item.gate)) {
    return `methods[${index}].gate must be a string or object`
  }
  return null
}

function validateMethods(methods) {
  if (!Array.isArray(methods)) return 'methods must be an array'
  const seen = new Set()
  for (let index = 0; index < methods.length; index += 1) {
    const bad = validateMethod(methods[index], index)
    if (bad !== null) return bad
    const method = methods[index].method
    if (seen.has(method)) return `methods contains duplicate ${method}`
    seen.add(method)
  }
  return null
}

export function validateHostGatesDocument(document, { role = 'host', expectedVersion = null } = {}) {
  if (isRecord(document) && typeof document.hostGatesError === 'string') {
    return failure(role, 'malformed', document.hostGatesError)
  }
  if (!isRecord(document)) return failure(role, 'malformed', 'document must be an object')
  if (document.schema !== HOST_GATES_SCHEMA) return failure(role, 'malformed', `schema must be ${HOST_GATES_SCHEMA}`)
  if (typeof document.sdkVersion !== 'string' || document.sdkVersion === '') {
    return failure(role, 'malformed', 'sdkVersion must be a non-empty string')
  }
  const methodsError = validateMethods(document.methods)
  if (methodsError !== null) return failure(role, 'malformed', methodsError)
  if (typeof expectedVersion === 'string' && expectedVersion !== '' && document.sdkVersion !== expectedVersion) {
    return failure(role, 'wrong-version', `expected ${expectedVersion}, got ${document.sdkVersion}`)
  }
  return { ok: true, document, version: document.sdkVersion, digest: sha256Hex(canonicalJson(document)) }
}

function parseJsonInput(role, text) {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (error) {
    return failure(role, 'malformed', `invalid JSON (${error.message})`)
  }
}

function readGateFile(role, file, expectedVersion) {
  try {
    return { ok: true, text: readFileSync(file, 'utf8') }
  } catch (error) {
    if (error?.code === 'ENOENT') return failure(role, 'missing', `no document for ${expectedVersion ?? 'unknown version'}`)
    return failure(role, 'malformed', `could not be read (${error.code ?? error.name})`)
  }
}

export function parseHostGatesInput(input, options = {}) {
  const { role = 'host', expectedVersion = null } = options
  if (input === undefined || input === null) {
    return failure(role, 'missing', `no document for ${expectedVersion ?? 'unknown version'}`)
  }
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (trimmed === '') return failure(role, 'missing', `no document for ${expectedVersion ?? 'unknown version'}`)
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      const file = readGateFile(role, trimmed, expectedVersion)
      if (!file.ok) return file
      const parsed = parseJsonInput(role, file.text)
      if (!parsed.ok) return parsed
      return validateHostGatesDocument(parsed.value, options)
    }
    const parsed = parseJsonInput(role, trimmed)
    if (!parsed.ok) return parsed
    return validateHostGatesDocument(parsed.value, options)
  }
  return validateHostGatesDocument(input, options)
}

export function readHostGatesFile(file, options = {}) {
  return parseHostGatesInput(file, options)
}

export function hostGatesDocumentDigest(document) {
  return sha256Hex(canonicalJson(document))
}
