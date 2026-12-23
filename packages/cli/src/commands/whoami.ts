import { Command } from 'commander'
import {
  getStoredTokenIgnoringExpiry,
  getStoredTokenOrRefresh,
  isTokenFresh,
  resolveGithubLogin,
  type StoredToken
} from '../lib/auth.js'
import { getMyPublisherStatus, MarketplaceUpgradeRequiredError } from '../lib/marketplace-api.js'
import { ok, info, fail } from '../lib/output.js'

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
    const body = await getMyPublisherStatus(token)
    return asPublisherStatus(body?.publisherStatus)
  } catch (err) {
    if (err instanceof MarketplaceUpgradeRequiredError) throw err
    return null
  }
}

export async function runWhoami(): Promise<void> {
  const token = (await getStoredTokenOrRefresh()) ?? getStoredTokenIgnoringExpiry()
  if (!token) {
    info('Not signed in. Run `omniscio-plugin login` to sign in.')
    return
  }
  const github = (await resolveGithubLogin(token)) ?? token.github
  ok(`Signed in as: ${github} (uid: ${token.uid})`)
  let publisher: PublisherStatus | null
  try {
    publisher = await fetchPublisherStatus(token)
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
    return
  }
  if (publisher) {
    ok(`Publisher status: ${describePublisherStatus(publisher)}`)
  } else {
    info('Publisher status: could not be read from the marketplace right now.')
  }
  if (!isTokenFresh(token)) {
    info('Access token has expired; the next command should renew it without a browser.')
    info('If it asks you to sign in again, the session was revoked.')
  }
}

export const whoamiCommand = new Command('whoami')
  .description('Show the authenticated GitHub username and publisher approval status')
  .action(runWhoami)
