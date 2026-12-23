import type { PluginActivate, PluginContext } from '@omniscio/plugin-sdk'
import {
  ISSUE_QUERY_LIMIT,
  ISSUES_SYNCED_EVENT,
  parseRepo,
  REPO_UNREADABLE,
  type RepoRef
} from '../shared/repo'

interface GitHubIssue {
  number: number
  title: string
  state: string
  labels: Array<{ name: string }>
  assignee: { login: string } | null
  body: string | null
  updated_at: string
}

const ISSUES_PER_PAGE = 100

function issuesUrl(repo: RepoRef): string {
  const owner = encodeURIComponent(repo.owner)
  const name = encodeURIComponent(repo.name)
  return `https://api.github.com/repos/${owner}/${name}/issues?state=all&per_page=${ISSUES_PER_PAGE}&sort=updated`
}

async function openIssueCount(ctx: PluginContext, repoKey: string): Promise<number> {
  const openIssues = await ctx.db.query('issues', {
    where: { repo: repoKey, state: 'open' },
    limit: ISSUE_QUERY_LIMIT
  })
  return openIssues.length
}

async function setBadgeForRepo(ctx: PluginContext, repoKey: string): Promise<void> {
  ctx.sidebar.setBadge(await openIssueCount(ctx, repoKey))
}

async function repoStillCurrent(ctx: PluginContext, repo: RepoRef): Promise<boolean> {
  const current = parseRepo(await ctx.settings.get('repo'))
  return current !== null && current.key === repo.key
}

function issueData(repoKey: string, issue: GitHubIssue): Record<string, unknown> {
  return {
    repo: repoKey,
    number: issue.number,
    title: issue.title,
    state: issue.state,
    labels: JSON.stringify(issue.labels.map((label) => label.name)),
    assignee: issue.assignee?.login ?? '',
    body: (issue.body ?? '').slice(0, 1000),
    github_updated_at: issue.updated_at
  }
}

async function storeIssue(ctx: PluginContext, repoKey: string, issue: GitHubIssue): Promise<boolean> {
  const existing = await ctx.db.query('issues', {
    where: { repo: repoKey, number: issue.number },
    limit: ISSUE_QUERY_LIMIT
  })
  const data = issueData(repoKey, issue)
  const first = existing[0]
  if (first) {
    await ctx.db.update('issues', String(first.id), data)
    return false
  }
  await ctx.db.insert('issues', data)
  return true
}

function authentication(token: string): Record<string, string> {
  return {
    Authorization: `token ${token}`,
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'amc-github-issues-plugin'
  }
}

function reportUnconfigured(ctx: PluginContext, rawRepo: unknown): void {
  if (typeof rawRepo === 'string' && rawRepo.trim().length > 0) {
    ctx.log.warn(REPO_UNREADABLE)
    ctx.toast.show({ type: 'warning', message: REPO_UNREADABLE })
    return
  }
  ctx.log.warn('Skipping sync — repo or token not configured')
}

async function finishSync(
  ctx: PluginContext,
  repo: RepoRef,
  issues: GitHubIssue[],
  newCount: number
): Promise<void> {
  if (!(await repoStillCurrent(ctx, repo))) return
  await setBadgeForRepo(ctx, repo.key)
  if (newCount > 0) {
    ctx.toast.show({
      type: 'info',
      message: `Found ${newCount} new issue${newCount !== 1 ? 's' : ''} in ${repo.key}`
    })
  }
  ctx.log.info(`Sync complete: ${issues.length} issues (${newCount} new)`)
  await ctx.events.emit(ISSUES_SYNCED_EVENT, { repo: repo.key })
}

async function syncIssues(ctx: PluginContext): Promise<void> {
  const rawRepo = await ctx.settings.get('repo')
  const repo = parseRepo(rawRepo)
  if (!repo) {
    reportUnconfigured(ctx, rawRepo)
    ctx.sidebar.setBadge(0)
    return
  }
  const token = (await ctx.settings.get('githubToken')) as string
  if (!token) {
    ctx.log.warn('Skipping sync — repo or token not configured')
    await setBadgeForRepo(ctx, repo.key)
    return
  }

  ctx.log.info(`Syncing issues for ${repo.key}`)
  const res = await ctx.http.fetch(issuesUrl(repo), { headers: authentication(token) })
  if (!res.ok) {
    ctx.log.error(`GitHub API error: ${res.status} ${res.statusText}`)
    if (await repoStillCurrent(ctx, repo)) await setBadgeForRepo(ctx, repo.key)
    return
  }

  const issues = (await res.json()) as GitHubIssue[]
  let newCount = 0
  for (const issue of issues) {
    if (await storeIssue(ctx, repo.key, issue)) newCount++
  }
  await finishSync(ctx, repo, issues, newCount)
}

const SYNC_JOB_ID = 'sync-issues'
const DEFAULT_SYNC_INTERVAL_MINUTES = 15
const MIN_SYNC_INTERVAL_MINUTES = 5
const MAX_SYNC_INTERVAL_MINUTES = 60

function syncIntervalMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SYNC_INTERVAL_MINUTES
  return Math.min(MAX_SYNC_INTERVAL_MINUTES, Math.max(MIN_SYNC_INTERVAL_MINUTES, Math.round(value)))
}

function syncSchedule(minutes: number): string {
  return minutes === MAX_SYNC_INTERVAL_MINUTES ? '0 * * * *' : `*/${minutes} * * * *`
}

async function scheduleSync(ctx: PluginContext): Promise<void> {
  const minutes = syncIntervalMinutes(await ctx.settings.get('syncInterval'))
  await ctx.cron.unregister(SYNC_JOB_ID)
  await ctx.cron.register(SYNC_JOB_ID, syncSchedule(minutes), async () => {
    await syncIssues(ctx)
  })
}

const activate: PluginActivate = (ctx) => {
  return {
    async onEnable() {
      ctx.log.info('GitHub Issues plugin enabled')
      await scheduleSync(ctx)
      await syncIssues(ctx)
    },

    onDisable() {
      ctx.cron.unregister(SYNC_JOB_ID)
      ctx.log.info('GitHub Issues plugin disabled')
    },

    async onSettingsChanged() {
      ctx.log.info('Settings changed — re-syncing')
      await scheduleSync(ctx)
      await syncIssues(ctx)
    }
  }
}

export default activate
