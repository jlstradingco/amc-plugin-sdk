export interface PublishedMethodGap {
  surface: 'backend' | 'webview'
  namespace: string
  generatedOnly: readonly string[]
  publishedOnly: readonly string[]
  reason: string
}

export const PUBLISHED_METHOD_GAPS: readonly PublishedMethodGap[] = [
  {
    surface: 'backend',
    namespace: 'documents',
    generatedOnly: [],
    publishedOnly: [
      'pageCount',
      'pageSize',
      'renderPage',
      'uploadOpen',
      'uploadRemove',
      'uploadRemoveForDocument',
      'uploadSave'
    ],
    reason:
      'The page and upload methods are published for backends but are not declared on the shared worker context; only extractBook and closeExtractionSource are'
  },
  {
    surface: 'backend',
    namespace: 'live',
    generatedOnly: ['append', 'compact', 'tail'],
    publishedOnly: ['redo', 'set', 'undo', 'write'],
    reason:
      'The worker context carries the live board stream (append, compact, tail) while the published PluginLive still names the older set, write, undo and redo: reconciling them is a breaking published-type change owed its own task'
  },
  {
    surface: 'backend',
    namespace: 'timeTracker',
    generatedOnly: ['invoicePdf'],
    publishedOnly: [],
    reason:
      'The worker context gained ctx.timeTracker.invoicePdf; the published PluginTimeTracker does not declare it yet'
  },
  {
    surface: 'webview',
    namespace: 'host',
    generatedOnly: ['allowSession', 'listAgentAccess', 'revokeSession'],
    publishedOnly: [],
    reason:
      'The webview host namespace gained allowSession, listAgentAccess and revokeSession; BridgeHost does not declare them yet'
  },
  {
    surface: 'webview',
    namespace: 'live',
    generatedOnly: ['append', 'compact', 'tail'],
    publishedOnly: ['redo', 'set', 'undo', 'write'],
    reason:
      'The same live board rename as the backend surface: the host exposes append, compact and tail while the published BridgeLive still names set, write, undo and redo'
  },
  {
    surface: 'webview',
    namespace: 'spend',
    generatedOnly: [],
    publishedOnly: ['reportLiveVoiceUsage'],
    reason:
      'BridgeSpend publishes reportLiveVoiceUsage but the webview preload surface does not expose it; the host answers the report on the backend spend namespace'
  },
  {
    surface: 'webview',
    namespace: 'session',
    generatedOnly: ['bind', 'unbind'],
    publishedOnly: [],
    reason:
      'The webview session namespace gained bind and unbind; BridgeSession does not declare them yet'
  }
]

export interface UntypedBridgeNamespace {
  namespace: string
  reason: string
}

export const UNTYPED_BRIDGE_GAPS: readonly UntypedBridgeNamespace[] = [
  {
    namespace: 'autohotkey',
    reason: 'Reserved to the AutoHotkey plugin (ownerPlugin: autohotkey) — no general AgentMC type, and none may be added for anyone else'
  },
  {
    namespace: 'books',
    reason: 'Reserved to the Books plugin (ownerPlugin: books) — only that plugin may reach its own library'
  },
  {
    namespace: 'cardService',
    reason: 'Used only by the Card Maker built-in panel and worker today - the Card Service call has no general AgentMC type until it is opened to other plugins'
  },
  {
    namespace: 'decks',
    reason: 'Reserved to the Decks plugin (ownerPlugin: decks) — only that plugin may measure and render its own decks'
  },
  {
    namespace: 'docsSops',
    reason: 'Reserved to the Docs & SOPs plugin (ownerPlugin: docs-sops) — only that plugin may reach its own workspace documents'
  },
  {
    namespace: 'flashcards',
    reason: 'Reserved to the Flashcards plugin (ownerPlugin: flashcards) — only that plugin may reach its own study data'
  },
  {
    namespace: 'focusScenes',
    reason: 'Reserved to the Media plugin (ownerPlugin: media) — only that plugin may download and play its own focus scenes'
  },
  {
    namespace: 'humanTestingAiPass',
    reason: 'Reserved to the Human Testing plugin (ownerPlugin: human-testing) — no general AgentMC type, and none may be added for anyone else'
  },
  {
    namespace: 'humanTestingCapture',
    reason: 'Reserved to the Human Testing plugin (ownerPlugin: human-testing) — no general AgentMC type, and none may be added for anyone else'
  },
  {
    namespace: 'humanTestingEnvironment',
    reason: 'Reserved to the Human Testing plugin (ownerPlugin: human-testing) — no general AgentMC type, and none may be added for anyone else'
  },
  {
    namespace: 'humanTestingFixSession',
    reason: 'Reserved to the Human Testing plugin (ownerPlugin: human-testing) — no general AgentMC type, and none may be added for anyone else'
  },
  {
    namespace: 'humanTestingSetupCopy',
    reason: 'Reserved to the Human Testing plugin (ownerPlugin: human-testing) — no general AgentMC type, and none may be added for anyone else'
  },
  {
    namespace: 'lms',
    reason: 'Reserved to the LMS plugin (ownerPlugin: lms) — only that plugin may reach its own course data'
  },
  {
    namespace: 'nightytidy2',
    reason: 'Reserved to the NightyTidy plugin (ownerPlugin: nightytidy2) — only that plugin may reach its own audits and runs'
  },
  {
    namespace: 'scan',
    reason: 'Reserved to the RepoGuard plugin (ownerPlugin: repoguard) — only that plugin may reach its own scans'
  },
  {
    namespace: 'shotflow',
    reason: 'Reserved to the ShotFlow plugin (ownerPlugin: shotflow) — only that plugin may reach its own shot lists and images'
  },
  {
    namespace: 'siteMonitor',
    reason: 'Reserved to the Site Monitor plugin (ownerPlugin: site-monitor) — only that plugin may reach its own settings calls and account-owned reads'
  }
]
