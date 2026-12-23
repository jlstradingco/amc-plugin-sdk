import { Command } from 'commander'
import prompts from 'prompts'
import * as path from 'node:path'
import * as fs from 'node:fs'
import chalk from 'chalk'
import {
  authenticate,
  getStoredTokenOrRefresh,
  getTokenPath,
  resolveGithubLogin,
  signedOutMessage,
  signOutStoredSession
} from '../lib/auth.js'
import { uploadPackage, getMyPlugins, MarketplaceApiError } from '../lib/marketplace-api.js'
import type { SecurityFinding, UploadResult } from '../lib/marketplace-api.js'
import { ok, fail, info, warn, heading, label, actionableError } from '../lib/output.js'
import { runPreflight, renderPreflight, locatePackage } from './preflight.js'
import { evaluatePublishAccount, SWITCH_ACCOUNT_GUIDANCE } from '../lib/publish-account.js'

export const publishCommand = new Command('publish')
  .description('Upload plugin to the Omniscio Marketplace for review')
  .option('--changelog <text>', 'Changelog for this version')
  .option('--watch', 'Poll until submission is approved or rejected')
  .option('--skip-preflight', 'Skip the pre-upload readiness checks')
  .option('--package <path>', 'The .amcplugin to upload; required when the folder holds more than one')
  .option('--as <github-user>', 'Assert the expected GitHub account; aborts on mismatch')
  .option('--switch-account', 'Sign out first and re-authenticate as a different account')
  .option('-y, --yes', 'Skip the upload-identity confirmation prompt (for CI)')
  .option('--strict', 'Fail on the newer marketplace limits instead of warning')
  .action(async (opts: {
    changelog?: string
    watch?: boolean
    skipPreflight?: boolean
    package?: string
    as?: string
    switchAccount?: boolean
    yes?: boolean
    strict?: boolean
  }) => {
    const cwd = process.cwd()

    const packagePath = locatePackage(cwd, opts.package)

    if (opts.switchAccount) {
      const signOut = await signOutStoredSession()
      if (signOut.found) {
        if (!signOut.removed) {
          actionableError(
            `Could not remove the stored credential for ${signOut.github ?? 'this account'}`,
            `Delete it by hand: ${getTokenPath()}`
          )
          process.exitCode = 1
          return
        }
        info(signedOutMessage(signOut.github))
        if (!signOut.revoked) {
          info('The marketplace session could not be revoked — sign in and sign out again once you are online.')
        }
      }
      heading('Switching GitHub account')
      console.log(SWITCH_ACCOUNT_GUIDANCE)
      console.log('')
    }

    let token = await getStoredTokenOrRefresh()
    if (!token) {
      if (!opts.switchAccount) {
        info('You are about to sign in with GitHub to publish.')
        console.log(SWITCH_ACCOUNT_GUIDANCE)
        console.log('')
      }
      token = await authenticate()
    }

    const github = (await resolveGithubLogin(token)) ?? token.github
    const gate = evaluatePublishAccount(github, { as: opts.as, yes: opts.yes })
    if (gate.action === 'abort') {
      actionableError(gate.message, gate.suggestion)
      process.exit(1)
    }
    if (gate.action === 'confirm') {
      label('\nUploading as:', `${chalk.bold(gate.github)} (uid: ${token.uid})`)
      const { confirmed } = await prompts({
        type: 'confirm',
        name: 'confirmed',
        message: `Publish to the marketplace as "${gate.github}"?`,
        initial: false
      })
      if (!confirmed) {
        info('Cancelled — nothing was uploaded.')
        info("Wrong account? Run 'omniscio-plugin publish --switch-account'.")
        return
      }
    }

    if (!opts.skipPreflight) {
      const { results, hasFailure } = await runPreflight(cwd, {
        changelog: opts.changelog,
        packagePath,
        strict: opts.strict === true
      })
      renderPreflight(results)
      if (hasFailure) {
        fail('Preflight failed — resolve the issues above, or re-run with --skip-preflight to override.')
        process.exit(1)
      }
    }

    const sizeMB = (fs.statSync(packagePath).size / 1024 / 1024).toFixed(2)
    info(`Uploading ${path.basename(packagePath)} (${sizeMB} MB) as ${github}...`)

    try {
      const result = await uploadPackage(token, packagePath, opts.changelog ?? '')
      ok(`Submitted for review (submission ID: ${result.submissionId})`)

      displaySecurityFindings(result)

      info('View your submission in Omniscio → Marketplace → My Plugins tab.')
      if (!opts.watch) {
        info('Run `omniscio-plugin status` to check progress, or use --watch to wait.')
        return
      }

      info('Watching for review decision...')
      for (let i = 0; i < 360; i++) {
        await sleep(30_000)

        try {
          token = (await getStoredTokenOrRefresh()) ?? token
          const myPlugins = await getMyPlugins(token)
          const progress = submissionProgress(myPlugins.submissions, result.submissionId)
          if (progress.state === 'approved') {
            ok('Plugin published!')
            return
          }
          if (progress.state === 'rejected') {
            fail(`Rejected: ${progress.reviewNotes ?? 'No feedback provided'}`)
            process.exit(1)
          }
          if (progress.state === 'withdrawn') {
            fail('This submission was withdrawn and is no longer under review.')
            process.exit(1)
          }
        } catch {
        }

        if (i % 2 === 0) process.stdout.write('.')
      }

      info('Timed out waiting for review. Check back with `omniscio-plugin status`.')
    } catch (err) {
      if (err instanceof MarketplaceApiError) {
        fail(`Upload failed: ${err.message}`)
        if (err.details.length > 0) {
          console.error('Validation issues:')
          for (const detail of err.details) {
            const d = detail as { id?: string; message?: string; passed?: boolean }
            if (d.id && !d.passed) {
              console.error(`  - [${d.id}] ${d.message ?? 'Failed'}`)
            }
          }
        }
        process.exit(1)
      }
      throw err
    }
  })

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export type SubmissionProgress =
  | { state: 'waiting' }
  | { state: 'approved' }
  | { state: 'rejected'; reviewNotes: string | null }
  | { state: 'withdrawn' }

export function submissionProgress(
  submissions: ReadonlyArray<{ id: string; status: string; reviewNotes?: string | null }>,
  submissionId: string
): SubmissionProgress {
  const submission = submissions.find((entry) => entry.id === submissionId)
  if (!submission) return { state: 'withdrawn' }
  if (submission.status === 'approved') return { state: 'approved' }
  if (submission.status === 'rejected') return { state: 'rejected', reviewNotes: submission.reviewNotes ?? null }
  if (submission.status === 'withdrawn') return { state: 'withdrawn' }
  return { state: 'waiting' }
}

const SEVERITY_LABEL: Record<string, (s: string) => string> = {
  critical: (s) => chalk.red.bold(s),
  warning: (s) => chalk.yellow(s),
  info: (s) => chalk.blue(s)
}

export function displaySecurityFindings(result: UploadResult): void {
  const report = result.securityReport
  if (!report || !Array.isArray(report.findings)) {
    warn('The security scan result was not returned, so the marketplace did not report whether any issues were found.')
    return
  }
  if (report.findings.length === 0) {
    ok('No security issues found')
    return
  }

  const { critical, warning: warnCount, info: infoCount } = report.severitySummary
  const parts: string[] = []
  if (critical > 0) parts.push(chalk.red.bold(`${critical} critical`))
  if (warnCount > 0) parts.push(chalk.yellow(`${warnCount} warning`))
  if (infoCount > 0) parts.push(chalk.blue(`${infoCount} info`))

  heading('Security Scan Results')
  console.log(`  Found ${parts.join(', ')} ${report.findings.length === 1 ? 'issue' : 'issues'}`)
  console.log()

  const bySeverity: Record<string, SecurityFinding[]> = { critical: [], warning: [], info: [] }
  for (const f of report.findings) {
    ;(bySeverity[f.severity] ??= []).push(f)
  }

  for (const severity of ['critical', 'warning', 'info'] as const) {
    const findings = bySeverity[severity]
    if (!findings || findings.length === 0) continue

    const colorize = SEVERITY_LABEL[severity] ?? ((s: string) => s)
    console.log(colorize(`  ${severity.toUpperCase()} (${findings.length})`))
    for (const f of findings) {
      console.log(chalk.dim(`    ${f.file}:${f.line}`) + ` — ${f.ruleId}`)
      if (f.snippet) {
        console.log(chalk.dim(`      ${f.snippet.slice(0, 80)}`))
      }
    }
    console.log()
  }

  if (result.message) {
    if (critical > 0 || warnCount > 0) {
      warn(result.message)
    } else {
      info(result.message)
    }
  }
}
