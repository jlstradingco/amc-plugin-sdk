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

export async function runMediaUpload(
  files: string[],
  opts: { json?: boolean } = {}
): Promise<number> {
  if (files.length === 0) {
    fail('Name at least one file to upload.')
    return 1
  }

  const token = await getStoredTokenOrRefresh()
  if (!token) {
    fail(NOT_SIGNED_IN)
    return 1
  }

  if (!opts.json) heading('Uploading media to the Omniscio Marketplace')
  const outcomes = await uploadMediaFiles(token, files)
  if (!opts.json) for (const outcome of outcomes) report(outcome)

  const entries = entriesOf(outcomes)
  if (entries.length > 0) console.log(JSON.stringify(entries, null, 2))
  if (entries.length === 0) info('Nothing was uploaded.')

  return anyFailed(outcomes) ? 1 : 0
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
