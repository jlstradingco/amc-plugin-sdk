import { compareVersions } from './semver.js'

export { compareVersions, parseVersion } from './semver.js'

export type UpdateAction = 'up-to-date' | 'newer-than-latest' | 'update'

export interface UpdatePlan {
  action: UpdateAction
  message: string
  install: boolean
}

export function planUpdate(current: string, latest: string, check: boolean): UpdatePlan {
  const order = compareVersions(current, latest)
  if (order === 0) {
    return { action: 'up-to-date', message: 'Already up to date', install: false }
  }
  if (order > 0) {
    return {
      action: 'newer-than-latest',
      message: `${current} is newer than npm latest ${latest} — nothing to do`,
      install: false
    }
  }
  return {
    action: 'update',
    message: `Update available: ${current} → ${latest}`,
    install: !check
  }
}
