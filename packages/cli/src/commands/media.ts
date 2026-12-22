import { Command } from 'commander'
import { getStoredTokenOrRefresh } from '../lib/auth.js'
import {
  anyFailed,
  entriesOf,
  uploadMediaFiles,
  type MediaFileOutcome
} from '../lib/media-upload.js'
import { ok, fail, info, warn, heading } from '../lib/output.js'

const NOT_SIGNED_IN =
  'Not signed in to the Omniscio Marketplace. Run "omniscio-plugin login" once on this computer.'

function report(outcome: MediaFileOutcome): void {
  if (outcome.kind === 'uploaded') {
    ok(`${outcome.file} -> uploaded ${outcome.entry.url}`)
    return
  }
  if (outcome.kind === 'exists') {
    warn(`${outcome.file} -> already there ${outcome.entry.url}`)
    return
  }
  fail(`${outcome.file} -> ${outcome.reason}`)
}

function printJsonFailure(error: string, failed: Array<{ file: string; reason: string }> = []): void {
  console.log(JSON.stringify({ ok: false, error, entries: [], failed }, null, 2))
}

function failureReason(message: string, json: boolean | undefined): number {
  if (json) printJsonFailure(message)
  else fail(message)
  return 1
}

export async function runMediaUpload(
  files: string[],
  opts: { json?: boolean } = {}
): Promise<number> {
  if (files.length === 0) {
    return failureReason('Name at least one file to upload.', opts.json)
  }

  const token = await getStoredTokenOrRefresh()
  if (!token) {
    return failureReason(NOT_SIGNED_IN, opts.json)
  }

  const outcomes = await uploadMediaFiles(token, files)
  const entries = entriesOf(outcomes)
  const hasFailed = anyFailed(outcomes)

  if (opts.json) {
    if (hasFailed) {
      const failed = outcomes.flatMap((outcome) =>
        outcome.kind === 'failed' ? [{ file: outcome.file, reason: outcome.reason }] : []
      )
      console.log(
        JSON.stringify({ ok: false, error: 'Some files failed to upload.', entries, failed }, null, 2)
      )
    } else {
      console.log(JSON.stringify(entries, null, 2))
    }
    return hasFailed ? 1 : 0
  }

  heading('Uploading media to the Omniscio Marketplace')
  for (const outcome of outcomes) report(outcome)
  if (entries.length > 0) console.log(JSON.stringify(entries, null, 2))
  else info('Nothing was uploaded.')

  return hasFailed ? 1 : 0
}

export const mediaCommand = new Command('media')
  .description('Upload media files a plugin downloads at run time to the Omniscio Marketplace')
  .addCommand(
    new Command('upload')
      .description('Upload media files and print the JSON entries to paste into the plugin')
      .argument('<files...>', 'Files to upload (.mp4, .m4a, .mp3, .jpg, .png, .webp)')
      .option('--json', 'Print only the JSON array')
      .action(async (files: string[], opts: { json?: boolean }) => {
        process.exitCode = await runMediaUpload(files, opts)
      })
  )
