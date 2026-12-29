export type {
  PluginLicenseType, PluginCategory, PluginSource, PluginCollectionColumnType,
  PluginCollectionSchema, PluginMigrationOperation, PluginMigration,
  PluginSettingOption, PluginSettingDefinition,
  PluginSuggestedPrompt,
  PluginPermission, PluginCliEndpoint, PluginCronDefinition,
  PluginManifest, PluginManifestWidget, PluginSupportLinks, PluginHelp, PluginHelpLink, PluginRegistryEntry, PluginRuntimeStatus,
  // Workspace manifest block (`workspace.read` / `.write` / `.exec`)
  PluginWorkspaceCommandSlot, PluginWorkspaceBinding, PluginWorkspace,
} from './manifest.js'

export type {
  QueryOptions, SidebarItem, SidebarTagColor, CliRequest, CliResponse, CliHandler,
  PluginCliRequest, PluginCliResponse,
  PluginStorage, PluginSecrets, PluginDb, PluginDbRow, PluginDbQueryOptions,
  PluginDbWriteStep,
  PluginStorageStats, PluginSettings, PluginLogger, PluginEvents,
  PluginSessions, PluginSessionImage, PluginSubjectIdentifiers, PluginSessionCreateOptions, PluginSessionCreateResult, PluginSessionRevealOutcome, PluginSessionRevealResult, PluginSessionFanoutOptions, PluginSessionFanoutResult,
  PluginPullRequestLink, PluginSessionLinkPullRequestInput, PluginSessionLinkPullRequestResult,
  SessionStatus, SessionStatusInfo, SessionStatusDetail, SessionPendingAction, SessionMessage, PluginAi, PluginAiStructuredRequest, PluginEngineCatalog, PluginFs, PluginExport, PluginCrm, PluginCrmLeadInput, PluginCrmLeadStatus, PluginCrmLeadAnswer, PluginCrmCompany, PluginCrmListStatus, PluginCrmListAnswer, PluginFileEncoding, PluginHttp, PluginHttpInit, PluginHttpResponse, PluginCron, PluginCli,
  PluginSidebar, PluginBackendWidget, PluginToast, PluginContext, PluginRpc, PluginCallOrigin, PluginHost, PluginUsage,
  PluginMemberRole, PluginLaunchKind,
  PluginAuthUser, PluginAuthSession, PluginAuth, WorkerTokenResult, WorkerTokenOptions, InboxItem, InboxDismissal, PluginMyInboxItem, PluginMyInboxQuery, PluginMyInboxPage, PluginInbox, PluginAlertAck, PluginAlertResolveAck,
  RecordingStartResult, RecordingStopResult, Recording, PluginRecording,
  PluginEmailMessage, PluginEmailFailureReason, PluginEmailSendResult, PluginEmail,
  PluginEmailIssue, PluginEmailScheduleReason, PluginEmailSchedule, PluginEmailScheduleRefusal,
  PluginEmailScheduleResult, PluginEmailSender,
  PluginSmsMessage, PluginSmsFailureReason, PluginSmsSendResult, PluginSmsStatus, PluginSms,
  PluginEncryptionStatus, PluginEncryption,
  PluginPickedItemKind, PluginPickedTranscriptProvider, PluginPickedItemChoice,
  PluginPickedTranscript, PluginPickedEmailMessage, PluginPickedEmailThread, PluginPickedItem,
  PluginPickedItemRefusal, PluginPickedItemResult, PluginPickedItemNamespace,
  SynthesizedSpeech, PluginTts,
  HistoryProject, HistorySession, HistoryMessage, HistoryGrantResult, PluginSessionHistory,
  FirebaseAccount, FirebaseProject, FirebaseSetupStatus, PluginFirebase,
  SpendWindow, SpendEngineLine, SpendFeatureLine, SpendCharge, SpendReportBreakdown, PluginSpend,
  PluginCreditBalance, PluginCredits,
  MarketingReportPeriod, MarketingReportRequest, MarketingReportWindow, MarketingReport,
  MarketingDripRequest, MarketingDripToggleRequest, MarketingFlowSwitches, MarketingDripSettings,
  MarketingDripStep, MarketingDripFlow, MarketingDripState, MarketingDripToggleState, PluginMarketing,
  // Workspace (`workspace.read` / `.write` / `.exec`)
  WorktreeRef, WorktreeStatus, WorktreeInfo,
  WorkspaceScope, WorkspaceHandle, WorkspaceEntry,
  InstructionFileName, InstructionFileEntry, InstructionFolder,
  WorkspaceCheckout, WorkspaceGlobOpts,
  WorkspaceProjectRef, WorkspaceWriteFilesResult, WorkspaceExecResult, WorkspaceRunRequest,
  // The exec JOB path (`exec` / `execStatus` / `execResults` / `execCancel`)
  WorkspaceExecJobState, WorkspaceExecStartRequest, WorkspaceExecStartResult,
  WorkspaceExecJobStatus, WorkspaceExecPollRequest, WorkspaceExecPollResponse,
  WorkspaceApi,
  // Core read (`coreRead`)
  CoreSession, CoreProject, CoreMessage, PluginCore,
  PluginMember, PluginMembers,
  PluginLimits, PluginLimitAnswer, PluginLimitCount, PluginLimitFields, PluginLimitPolicyIdentity, PluginLimitRefusal, PluginLimitUnit, PluginLimitCountedAt,
  PluginWriteCode, PluginWriteResult,
  PluginGrantedBoard, PluginBoardGroup, PluginBoardColumn, PluginBoardDoneRule, PluginBoardView, PluginBoardItem,
  PluginBoardItemsPage, PluginBoardItemsQuery, PluginBoardItemInput, PluginBoardItemPatch,
  PluginBoardCreatedItem, PluginBoards,
  PluginTaskListView, PluginTaskView, PluginTasksQuery, PluginTasksPage, PluginTaskInput,
  PluginTaskPatch, PluginTaskReorder, PluginTaskAccessOutcome, PluginTasks,
  PluginControlledSession, PluginSessionControlAccessOutcome, PluginSessionControl,
  PluginVaultSearchHit, PluginVaultNoteSummary, PluginVaultNotesQuery, PluginVaultNotesPage,
  PluginVaultNote, PluginVaultNoteInput, PluginVaultNotePatch, PluginVaultAccessOutcome,
  PluginVaultNotes, PluginVault,
  PluginPersonSchedule, PluginTimeOffQuery, PluginTimeOffReason, PluginPersonTimeOff,
  PluginPeopleSchedules, PluginPeopleTimeOff, PluginPeople,
  PluginCalendarProvider, PluginCalendarView, PluginCalendarPerson, PluginCalendarAttendee,
  PluginCalendarEvent, PluginCalendarEventsQuery, PluginCalendarEventsPage,
  PluginCalendarFreeBusyQuery, PluginCalendarFreeBusy, PluginCalendarEventInput,
  PluginCalendarEventPatch, PluginCalendarWriteOptions, PluginCalendarAccessOutcome,
  PluginCalendarList, PluginCalendarEvents, PluginCalendar,
  PluginTeamChatChannelKind, PluginTeamChatPostAs, PluginTeamChatChannel, PluginTeamChatMessage,
  PluginTeamChatMessagesQuery, PluginTeamChatMessagesPage, PluginTeamChatThreadPage,
  PluginTeamChatUnread, PluginTeamChatSearchOptions, PluginTeamChatSearchHit,
  PluginTeamChatAccessOutcome, PluginTeamChatChannels, PluginTeamChatMessages,
  PluginTeamChatThreads, PluginTeamChat, PluginTeamChatPostOptions, PluginTeamChatWritten,
  PluginTeamChatDirectMessages,
  PluginChannelConnectOptions, PluginChannelEvent, PluginChannelSendResult, PluginChannelHandle, PluginChannel,
  PluginLaunchRequest, PluginLaunchResult, PluginLaunch,
  PluginAgentToolState, PluginAgentToolStatus, PluginAgentTools,
  PluginOAuthRequest, PluginOAuthTokens, PluginOAuthResult, PluginOAuth,
  PluginAccountRefusalReason, PluginAccountCredential, PluginAccountAnswer,
  PluginAccountEventKind, PluginAccountEventAnswer, PluginAccountReadiness,
  PluginAccountHandleHealth, PluginAccountHandle, PluginAccountStatus, PluginAccountEvent,
  PluginAccountSwitchInput, PluginAccountSwitchAnswer, PluginAccountCredentialRequest,
  PluginAccountCredentialProvider, PluginAccountReleaseHandler, PluginAccountReconcileHandler,
  PluginAccountEventHandler, PluginAccountStatusProvider, PluginAccountSwitchHandler,
  PluginAccountReadinessProvider, PluginAccounts,
  PluginRssParsedEntry, PluginRssFeedResult, PluginRssFeed, PluginRssEntry, PluginRssRecentOptions, PluginRss,
  PluginPerformanceCause, PluginPerformanceReadingSummary, PluginPerformanceReading, PluginPerformanceMetric, PluginPerformanceMetricsSnapshot,
  PluginPerformanceFinding, PluginPerformanceFix, PluginPerformancePage, PluginPerformanceEnvelope,
  PluginPerformanceQuery, PluginPerformanceFindingQuery, PluginPerformance,
  // The floor abilities and the proof a plugin with a floor block redeems
  PluginFloorPinAnswer, PluginFloor, PluginPin,
  FrictionReviewIntervalValue, FrictionReviewIntervalHours, FrictionSettingSource, FrictionReviewModelPair, FrictionReviewIntervalView, FrictionReviewModelView, FrictionProjectReviewView, FrictionReviewPatch, FrictionProject, FrictionRepoActivity, FrictionMember, FrictionTakenBy, FrictionFixer, FrictionCause, FrictionInProgress, FrictionOutcomeResult, FrictionOutcome, FrictionSpend, FrictionReview, FrictionSnapshot, FrictionHostSettings, FrictionHostPatch, FrictionProjectPatch, FrictionSettings, FrictionSettingsPatch, FrictionSettingsResult, FrictionCloseResult, FrictionReopenResult, FrictionTakeResult, FrictionReleaseResult, FrictionOpenSessionResult, FrictionStartFixResult, FrictionTickOutcome, FrictionTickRoute, FrictionTickBusy, FrictionTickOverseer, FrictionRoundDecision, FrictionProjectRoundResult, FrictionReviewNowResult, PluginFriction,
  PluginNetlify, PluginNetlifyStatus, PluginNetlifyHandoverResult,
  PluginAdsLedger,
  ListingFillFieldType, ListingFillRisk, ListingFillSelectOption, ListingFillField,
  ListingFillFieldValue, ListingFillRefusalCode, ListingFillRefusal, ListingFillPreviewRequest,
  ListingFillPreviewResult, ListingFillConsentRequest, ListingFillConsentResult,
  ListingFillFillRequest, ListingFillFillResult, PluginListingFill,
  PluginMusicFolder, PluginMusicFolderSummary, PluginMusicFileRow, PluginMusicScanSkipped,
  PluginMusicFolderError, PluginMusicFolderEnrollState,
} from './context.js'

// Titlebar and sidebar widgets (`chrome.widget`) — declared with the bridge types
export type {
  WidgetShape, WidgetTone, WidgetIconName, RichWidgetShape, WidgetActionId,
  WidgetButton, WidgetChrome, RichWidgetChrome, CompactWidgetSpec, RichWidgetSpec, ListWidgetSpec, ChartWidgetSpec,
  NoteWidgetSpec, ProgressWidgetSpec, WidgetSpec, AnyWidgetSpec, WidgetSelector, WidgetActionRequest,
  WidgetActionResult, BridgeWidget,
} from './bridge.js'

export type { ModelPickOption, ModelPickRequest, BridgeModelPicker } from './bridge.js'

export type { PluginSessionLauncherValue, BridgeSessionLauncher } from './bridge.js'

export type { BridgeOcr, BridgeOcrBox, BridgeOcrLine, BridgeOcrWord } from './bridge.js'

// The release center the bundled `release-center` plugin reads through `Omniscio.release`
export type {
  BridgeReleaseLane, BridgeReleaseState, BridgeReleaseTone, BridgeReleaseItem,
  BridgeReleaseLink, BridgeReleaseLaneResult, BridgeRelease,
} from './bridge.js'

export type { BridgeFriction } from './bridge.js'

export type {
  BridgeApprovalDecision, BridgeApprovalRequest, BridgeApprovalRaiseResult,
  BridgeApprovalStatusResult, BridgeApprovalCancelResult, BridgeApprovals,
} from './bridge.js'

export type { PluginBackend, PluginActivate } from './backend.js'
