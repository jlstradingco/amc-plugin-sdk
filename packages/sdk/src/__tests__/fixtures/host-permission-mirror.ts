import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

export const HOST_MIRROR_PROVENANCE = {
  hostFile: 'src/shared/plugin-permissions.ts',
  reconciledAt: '2026-12-21',
  sourceCommit: 'e50ad8388b349e659535d0ac22466ad771ff7300',
  blobSha: '64b9cb1c9b60dc02a43129eb93c1c88d8c52b108',
} as const

export const VENDORED_HOST_PERMISSIONS_PATH = fileURLToPath(
  new URL('./host-plugin-permissions.txt', import.meta.url)
)

export function gitBlobSha(filePath: string): string {
  const content = Buffer.from(fs.readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n'), 'utf-8')
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')
}

export function parsePluginPermissionUnion(source: string, sourceName: string): string[] {
  const match = source.match(/export type PluginPermission =\s*([\s\S]*?)\n\s*\n\s*export/)
  const body = match?.[1]
  if (body === undefined) {
    throw new Error(
      `Could not find "export type PluginPermission = ..." in ${sourceName}. The host file's shape ` +
        'changed: copy it to fixtures/host-plugin-permissions.txt again and update ' +
        'parsePluginPermissionUnion, rather than trusting a stale parse.'
    )
  }
  const names = [...body.matchAll(/^\s*\|\s*'([^']+)'/gm)].map((entry) => entry[1])
  if (names.length === 0) {
    throw new Error(`"export type PluginPermission" in ${sourceName} lists no permission.`)
  }
  return names
}

export const VENDORED_HOST_PERMISSIONS = parsePluginPermissionUnion(
  fs.readFileSync(VENDORED_HOST_PERMISSIONS_PATH, 'utf-8'),
  VENDORED_HOST_PERMISSIONS_PATH
)

export const HOST_PERMISSIONS = [
  'storage',
  'secrets',
  'sessions',
  'ai',
  'ai.subscription',
  'ai.images',
  'ai.imageDelete',
  'ai.clips',
  'ai.music',
  'tts',
  'stt',
  'microphone',
  'network',
  'network.upload',
  'cron',
  'cli',
  'notifications',
  'system',
  'rss',
  'auth',
  'auth.session',
  'auth.sharedSignIn',
  'auth.actAsUser',
  'auth.accountAddon',
  'sessions.readHistory',
  'sessions.images',
  'boards.read',
  'boards.link',
  'boards.write',
  'tasks.read',
  'tasks.write',
  'sessions.launchAny',
  'sessions.observeStatus',
  'sessions.control',
  'vault.read',
  'vault.write',
  'calendar.read',
  'calendar.write',
  'storageBackup.read',
  'timeTracker.read',
  'timeTracker.write',
  'teamChat.read',
  'teamChat.write',
  'inbox',
  'inbox.read',
  'navigation',
  'chrome',
  'chrome.widget',
  'launch',
  'mediaKeys',
  'youtubeKeySetup',
  'firebase',
  'recording',
  'spend',
  'spend.report',
  'performance.read',
  'marketing',
  'coreRead',
  'oauth',
  'oauth.assistedSignIn',
  'channel',
  'workspace.read',
  'workspace.write',
  'workspace.exec',
  'documents.read',
  'documents.write',
  'documents.convert',
  'documents.pages',
  'documents.uploads',
  'members.read',
  'members.manage',
  'people.read',
  'coaching-profile',
  'brands',
  'netlify',
  'teamCloud',
  'teamChat.emoji',
  'handoff',
  'reports',
  'feedback',
  'email.send',
  'sms.send',
  'pickedItem.read',
  'plugins.read',
  'encryption.read',
  'limits',
  'credits.read',
  'webassembly',
  'email.fromName',
  'live',
  'appCloner',
  'itemFolders',
  'cardService',
  'print',
  'share.images',
  'share.video',
  'share.pages',
  'docs.publish',
  'app.reads',
  'profile.photo',
  'image',
  'presence',
  'overlayCards',
  'snip',
  'quickClip',
  'phoneUpload',
  'sprintSignals',
  'film',
  'publicPage',
  'sharedReview',
  'localSigning',
  'friction',
  'crm-leads',
  'approvals',
] as const

export const HOST_UNION_SIZE = 114

export const SDK_AHEAD_PERMISSIONS = [] as const

export const HOST_AHEAD_PERMISSIONS = [] as const

export const BRIDGE_PENDING_PERMISSIONS = [] as const

export const KNOWN_TYPE_DELTAS = [] as const
