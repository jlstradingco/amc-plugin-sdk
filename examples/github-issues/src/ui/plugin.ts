import type { Omniscio } from '@omniscio/plugin-sdk/browser'
import {
  ISSUE_QUERY_LIMIT,
  ISSUES_SYNCED_EVENT,
  parseRepo,
  REPO_UNREADABLE
} from '../shared/repo'

const amc = window.Omniscio ?? window.AgentMC

const issueList = document.getElementById('issue-list') as HTMLUListElement
const searchInput = document.getElementById('search') as HTMLInputElement
const repoLabel = document.getElementById('repo-label') as HTMLParagraphElement
const refreshBtn = document.getElementById('refresh-btn') as HTMLButtonElement
const filterBtns = document.querySelectorAll('.filter-btn') as NodeListOf<HTMLButtonElement>

const DEFAULT_HEADING = 'Configure repository in plugin settings'

let currentFilter = 'open'
let currentSearch = ''
let loadSequence = 0

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function parseLabels(raw: unknown): string[] {
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) } catch { return [] }
  }
  if (Array.isArray(raw)) return raw.map(String)
  return []
}

function headingFor(rawRepo: unknown, repoKey: string | null): string {
  if (typeof rawRepo === 'string' && rawRepo.trim().length > 0) return repoKey ?? REPO_UNREADABLE
  return DEFAULT_HEADING
}

function issueItem(issue: Record<string, unknown>): string {
  const labels = parseLabels(issue.labels)
  const labelHtml = labels.map((label) => `<span class="label">${escapeHtml(label)}</span>`).join(' ')
  const state = String(issue.state)
  const stateCls = state === 'open' ? 'state-open' : 'state-closed'

  return `
      <li class="issue-item">
        <span class="issue-number">#${issue.number}</span>
        <div class="issue-content">
          <div class="issue-title">${escapeHtml(String(issue.title))}</div>
          <div class="issue-meta">
            <span class="state-badge ${stateCls}">${state}</span>
            ${issue.assignee ? `<span>@${escapeHtml(String(issue.assignee))}</span>` : ''}
            ${labelHtml}
          </div>
        </div>
      </li>
    `
}

function renderIssues(issues: Record<string, unknown>[]): void {
  if (issues.length === 0) {
    issueList.innerHTML = '<li class="empty">No issues found</li>'
    return
  }
  issueList.innerHTML = issues.map(issueItem).join('')
}

function matchesSearch(issue: Record<string, unknown>): boolean {
  return (
    String(issue.title).toLowerCase().includes(currentSearch) ||
    String(issue.number).includes(currentSearch)
  )
}

async function queryIssues(repoKey: string) {
  const whereClause: Record<string, unknown> = { repo: repoKey }
  if (currentFilter !== 'all') whereClause.state = currentFilter
  return amc.db.query('issues', {
    where: whereClause,
    orderBy: { github_updated_at: 'desc' },
    limit: ISSUE_QUERY_LIMIT
  })
}

async function loadIssues(): Promise<void> {
  const request = ++loadSequence
  const rawRepo = await amc.settings.get('repo')
  const repo = parseRepo(rawRepo)
  const heading = headingFor(rawRepo, repo?.key ?? null)
  if (!repo) {
    if (request !== loadSequence) return
    repoLabel.textContent = heading
    issueList.innerHTML = ''
    return
  }
  const issues = await queryIssues(repo.key)
  if (request !== loadSequence) return
  const inRepo = issues.filter((issue) => issue.repo === repo.key)
  const filtered = currentSearch ? inRepo.filter(matchesSearch) : inRepo
  repoLabel.textContent = heading
  renderIssues(filtered)
}

filterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    filterBtns.forEach((b) => b.classList.remove('active'))
    btn.classList.add('active')
    currentFilter = btn.dataset.filter ?? 'open'
    void loadIssues()
  })
})

searchInput.addEventListener('input', () => {
  currentSearch = searchInput.value.trim().toLowerCase()
  void loadIssues()
})

refreshBtn.addEventListener('click', () => {
  amc.toast.show({ type: 'info', message: 'Refreshing issues...' })
  void loadIssues()
})

function init(): void {
  amc.settings.onChange((settings) => {
    if (Object.prototype.hasOwnProperty.call(settings, 'repo')) void loadIssues()
  })
  amc.events.on(ISSUES_SYNCED_EVENT, () => {
    void loadIssues()
  })
  void loadIssues()
}

init()
