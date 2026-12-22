export interface RepoRef {
  owner: string
  name: string
  key: string
}

export const REPO_UNREADABLE =
  'Cannot read the repository. Use owner/name or a GitHub link like https://github.com/owner/name.'
export const ISSUES_SYNCED_EVENT = 'github-issues:synced'
export const ISSUE_QUERY_LIMIT = 10_000

const OWNER = /^[A-Za-z0-9_-]+$/
const NAME = /^[A-Za-z0-9._-]+$/
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/
const GITHUB_LINK = /^(?:www\.)?github\.com(?:\/|$)/i

function normalize(ownerRaw: string | undefined, nameRaw: string | undefined): RepoRef | null {
  const owner = ownerRaw?.trim() ?? ''
  let name = nameRaw?.trim() ?? ''
  if (name.toLowerCase().endsWith('.git')) name = name.slice(0, -4)
  if (!OWNER.test(owner) || !NAME.test(name) || name === '.' || name === '..') return null
  return { owner, name, key: `${owner}/${name}`.toLowerCase() }
}

function parseLink(text: string): RepoRef | null {
  const withScheme = SCHEME.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  if (host !== 'github.com' && host !== 'www.github.com') return null
  if (url.username || url.password) return null
  const [owner, name] = url.pathname.split('/').filter(Boolean)
  return normalize(owner, name)
}

export function parseRepo(raw: unknown): RepoRef | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text) return null
  if (SCHEME.test(text) || GITHUB_LINK.test(text)) return parseLink(text)
  const parts = text.replace(/\/+$/, '').split('/')
  if (parts.length !== 2) return null
  return normalize(parts[0], parts[1])
}
