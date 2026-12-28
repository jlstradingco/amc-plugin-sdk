import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

export const HOST_PERMISSION_LIST_PATH =
  'plugin-sdk/packages/sdk/src/__tests__/fixtures/host-plugin-permissions.txt'

export const HOST_PERMISSION_LIST_UPDATE_HINT =
  `Update ${HOST_PERMISSION_LIST_PATH}: add or remove the permission name in sorted order, ` +
  'one bare name per line, and re-check HOST_UNION_SIZE in the same change.'

export const VENDORED_HOST_PERMISSIONS_PATH = fileURLToPath(
  new URL('./host-plugin-permissions.txt', import.meta.url)
)

export function parsePluginPermissionUnion(source: string, sourceName: string): string[] {
  const match = source.match(/export type PluginPermission =\s*([\s\S]*?)\n\s*\n\s*export/)
  const body = match?.[1]
  if (body === undefined) {
    throw new Error(
      `Could not find "export type PluginPermission = ..." in ${sourceName}. The host file's shape ` +
        'changed: update parsePluginPermissionUnion to read the new shape, then update ' +
        `${HOST_PERMISSION_LIST_PATH} to match the host union.`
    )
  }
  const names = [...body.matchAll(/^\s*\|\s*'([^']+)'/gm)].map((entry) => entry[1])
  if (names.length === 0) {
    throw new Error(`"export type PluginPermission" in ${sourceName} lists no permission.`)
  }
  return names
}

export function parsePermissionList(source: string, sourceName: string): string[] {
  const names = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (names.length === 0) {
    throw new Error(`The permission list at ${sourceName} is empty. ${HOST_PERMISSION_LIST_UPDATE_HINT}`)
  }
  return names
}

export const VENDORED_HOST_PERMISSIONS = parsePermissionList(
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
  'musicFolders',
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
  'email.outbound',
  'channels.publish',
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
  'listingFill',
  'sharedReview',
  'localSigning',
  'friction',
  'crm-leads',
  'approvals',
  'voiceJobs',
  'humanTesting.capture',
  'humanTesting.environment',
  'humanTesting.setupCopy',
] as const

export const HOST_UNION_SIZE = 122

export const SDK_AHEAD_PERMISSIONS = [] as const

export const HOST_AHEAD_PERMISSIONS = [] as const

export const BRIDGE_PENDING_PERMISSIONS = [] as const

export const KNOWN_TYPE_DELTAS = [] as const
