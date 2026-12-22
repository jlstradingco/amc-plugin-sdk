import { Command } from 'commander'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fail } from '../lib/output.js'
import {
  amcControlData,
  amcControlPort,
  readCliToken,
  requestAmcControl
} from '../lib/amc-host.js'

export interface DevLoadOptions {
  url?: string
  token?: string
}

function refusalText(reply: { error?: string; serverError?: string; status: number }): string {
  return reply.error ?? reply.serverError ?? `HTTP ${reply.status}`
}

export async function runDevLoad(dir: string, opts: DevLoadOptions = {}): Promise<number> {
  const baseUrl = (opts.url && opts.url.length > 0 ? opts.url : `http://127.0.0.1:${amcControlPort()}`).replace(/\/+$/, '')
  const token = opts.token && opts.token.length > 0 ? opts.token : readCliToken()
  if (!token) {
    fail('dev-load: no CLI token found. Start Omniscio once, or pass --token <bearer>.')
    return 1
  }
  const folder = path.resolve(dir)
  if (!fs.existsSync(path.join(folder, 'manifest.json'))) {
    fail(`dev-load: no manifest.json in ${folder} - build the plugin first.`)
    return 1
  }

  const sourceSessionId = process.env.AMC_SESSION_ID
  const status = await requestAmcControl({
    baseUrl,
    token,
    route: '/plugins/dev/status',
    sourceSessionId
  })
  if (!status.ok) {
    fail(`dev-load: ${refusalText(status)}`)
    return 1
  }
  if (amcControlData(status.json)?.devMode !== true) {
    fail('dev-load: Developer Mode is off in Omniscio. Turn it on in Settings -> Plugins, then run this again - the CLI never switches it on for you.')
    return 1
  }

  const res = await requestAmcControl({
    baseUrl,
    token,
    route: '/plugins/dev/folders',
    method: 'POST',
    body: { path: folder },
    sourceSessionId
  })
  const data = amcControlData(res.json)
  if (res.status === 200 && data?.alreadyLoaded === true) {
    process.stdout.write(`${String(data.pluginId ?? 'The plugin')} is already loaded from ${folder}\n`)
    return 0
  }
  if (res.status === 202) {
    const id = typeof data?.id === 'string' ? data.id : null
    const deepLink = typeof res.json?.deepLink === 'string' ? res.json.deepLink : null
    process.stdout.write(
      `Approval requested for ${folder}${id ? ` (card ${id})` : ''}.\n` +
        'Nothing runs until the person approves the card in Omniscio' +
        (deepLink ? `: ${deepLink}` : '.') +
        '\n'
    )
    return 0
  }
  fail(`dev-load: ${refusalText(res)}`)
  return 1
}

export const devLoadCommand = new Command('dev-load')
  .description('Ask a running Omniscio to load a plugin folder in Developer Mode')
  .argument('<dir>', 'The built plugin folder to load')
  .option('--url <url>', 'Control server to talk to (default the local app on its CLI port)')
  .option('--token <bearer>', 'Token for an isolated instance (default the machine CLI token)')
  .action(async (dir: string, opts: DevLoadOptions) => {
    process.exitCode = await runDevLoad(dir, opts)
  })
