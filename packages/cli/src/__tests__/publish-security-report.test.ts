import { describe, it, expect, vi, afterEach } from 'vitest'
import { displaySecurityFindings } from '../commands/publish.js'

afterEach(() => {
  vi.restoreAllMocks()
})

function capture(): { out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...args) => { out.push(args.join(' ')) })
  vi.spyOn(console, 'warn').mockImplementation((...args) => { err.push(args.join(' ')) })
  return { out, err }
}

describe('displaySecurityFindings', () => {
  it('says the scan result was not returned when the report is missing', () => {
    const { out, err } = capture()

    displaySecurityFindings({ submissionId: 's1', status: 'pending' })

    const text = `${out.join('\n')}\n${err.join('\n')}`
    expect(text).toMatch(/security scan result was not returned/i)
    expect(text).not.toContain('No security issues found')
  })

  it('still reports no issues when the report carries an empty findings list', () => {
    const { out, err } = capture()

    displaySecurityFindings({
      submissionId: 's1',
      status: 'pending',
      securityReport: {
        severitySummary: { critical: 0, warning: 0, info: 0 },
        findings: [],
        externalUrls: [],
        cdnDependencies: []
      }
    })

    expect(out.join('\n')).toContain('No security issues found')
    expect(err.join('\n')).toBe('')
  })
})
