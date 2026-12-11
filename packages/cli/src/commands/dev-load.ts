import { Command } from 'commander'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { fail } from '../lib/output.js'

const DEFAULT_CONTROL_URL = 'http://127.0.0.1:19519'
const TOKEN_PATH = path.join(os.homedir(), '.amc', 'cli-token')
const REQUEST_TIMEOUT_MS = 20_000

interface ControlReply {
  status: number
  json: Record<string, unknown> | null
  error?: string
}

function resolveToken(explicit: string | undefined): string | null {
  if (explicit && explicit.length > 0) return explicit
  if (process.env.AMC_CLI_TOKEN) return process.env.AMC_CLI_TOKEN
  try {
    const token = fs.readFileSync(TOKEN_PATH, 'utf8').trim()
    return token.length > 0 ? token : null
  } catch {
    return null
  }
}

function sourceHeaders(): Record<string, string> {
  const session = process.env.AMC_SESSION_ID
  return session ? { 'x-amc-source-session-id': session } : {}
}

async function controlCall(
  url: string,
  token: string,
  method: string,
  route: string,
  body?: unknown
): Promise<ControlReply> {
  let res: Response
  try {
    res = await fetch(`${url}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...sourceHeaders(),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  } catch (err) {
    return { status: 0, json: null, error: `could not reach an Omniscio control server at ${url} — ${(err as Error).message}` }
  }
  let json: Record<string, unknown> | null = null
  try {
    json = (await res.json()) as Record<string, unknown>
  } catch {
    json = null
  }
  return { status: res.status, json }
}

function refusalText(json: Record<string, unknown> | null, status: number): string {
  const message = json && typeof json.error === 'string' && json.error.length > 0 ? json.error : `HTTP ${status}`
  return message
}

function dataOf(json: Record<string, unknown> | null): Record<string, unknown> | null {
  const data = json?.data
  return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
}

export const devLoadCommand = new Command('dev-load')
  .description('Ask a running Omniscio to load a plugin folder in Developer Mode')
  .argument('<dir>', 'The built plugin folder to load')
  .option('--url <url>', 'Control server to talk to (default the local app on its CLI port)')
  .option('--token <bearer>', 'Token for an isolated instance (default the machine CLI token)')
  .action(async (dir: string, opts: { url?: string; token?: string }) => {
    const url = (opts.url && opts.url.length > 0 ? opts.url : DEFAULT_CONTROL_URL).replace(/\/+$/, '')
    const token = resolveToken(opts.token)
    if (!token) {
      fail('dev-load: no CLI token found. Start Omniscio once, or pass --token <bearer>.')
      process.exitCode = 1
      return
    }
    const folder = path.resolve(dir)
    if (!fs.existsSync(path.join(folder, 'manifest.json'))) {
      fail(`dev-load: no manifest.json in ${folder} — build the plugin first.`)
      process.exitCode = 1
      return
    }

    const status = await controlCall(url, token, 'GET', '/plugins/dev/status')
    if (status.status < 200 || status.status >= 300) {
      fail(`dev-load: ${status.error ?? refusalText(status.json, status.status)}`)
      process.exitCode = 1
      return
    }
    if (dataOf(status.json)?.devMode !== true) {
      fail('dev-load: Developer Mode is off in Omniscio. Turn it on in Settings → Plugins, then run this again — the CLI never switches it on for you.')
      process.exitCode = 1
      return
    }

    const res = await controlCall(url, token, 'POST', '/plugins/dev/folders', { path: folder })
    const data = dataOf(res.json)
    if (res.status === 200 && data?.alreadyLoaded === true) {
      process.stdout.write(`${String(data.pluginId ?? 'The plugin')} is already loaded from ${folder}\n`)
      process.exitCode = 0
      return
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
      process.exitCode = 0
      return
    }
    fail(`dev-load: ${res.error ?? refusalText(res.json, res.status)}`)
    process.exitCode = 1
  })
