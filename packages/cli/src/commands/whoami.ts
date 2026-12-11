import { Command } from 'commander'
import {
  getBaseUrl,
  getStoredTokenIgnoringExpiry,
  isTokenFresh,
  resolveGithubLogin,
  type StoredToken
} from '../lib/auth.js'
import { sendAuthed } from '../lib/authed-fetch.js'
import { ok, info } from '../lib/output.js'

type PublisherStatus = 'approved' | 'pending' | 'blocked' | 'not_applied'

export function asPublisherStatus(raw: unknown): PublisherStatus {
  if (raw === 'approved' || raw === 'pending' || raw === 'blocked') return raw
  return 'not_applied'
}

export function describePublisherStatus(status: PublisherStatus): string {
  const descriptions: Record<PublisherStatus, string> = {
    approved: 'approved — you may publish to the marketplace',
    pending: 'pending — waiting for an administrator to approve you',
    blocked: 'blocked — an administrator has blocked publishing from this account',
    not_applied: 'not applied — no publisher approval request is on file yet'
  }
  return descriptions[status]
}

async function fetchPublisherStatus(token: StoredToken): Promise<PublisherStatus | null> {
  try {
    const res = await sendAuthed(token, (t) =>
      globalThis.fetch(`${getBaseUrl()}/getMyPublisherStatus`, {
        headers: { Authorization: `Bearer ${t.token}` }
      })
    )
    if (!res.ok) return null
    const body = (await res.json()) as { publisherStatus?: unknown }
    return asPublisherStatus(body?.publisherStatus)
  } catch {
    return null
  }
}

export const whoamiCommand = new Command('whoami')
  .description('Show the authenticated GitHub username and publisher approval status')
  .action(async () => {
    const token = getStoredTokenIgnoringExpiry()
    if (!token) {
      info('Not signed in. Run `omniscio-plugin login` to sign in.')
      return
    }
    const github = (await resolveGithubLogin(token)) ?? token.github
    ok(`Signed in as: ${github} (uid: ${token.uid})`)
    const publisher = await fetchPublisherStatus(token)
    if (publisher) {
      ok(`Publisher status: ${describePublisherStatus(publisher)}`)
    } else {
      info('Publisher status: could not be read from the marketplace right now.')
    }
    if (!isTokenFresh(token)) {
      info('Access token has expired; the next command should renew it without a browser.')
      info('If it asks you to sign in again, the session was revoked.')
    }
  })
