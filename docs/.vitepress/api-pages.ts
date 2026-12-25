export interface ApiPageEntry {
  title: string
  link: string
  description: string
  namespace?: string
  fixed?: { availability: string; permission: string }
}

export const API_PAGES: readonly ApiPageEntry[] = [
  {
    title: "Storage",
    link: "./storage",
    description: "Key-value storage",
    namespace: "storage"
  },
  {
    title: "Secrets",
    link: "./secrets",
    description: "Keychain-encrypted credentials",
    namespace: "secrets"
  },
  {
    title: "Database",
    link: "./db",
    description: "Collection-based CRUD",
    namespace: "db"
  },
  {
    title: "Sessions",
    link: "./sessions",
    description: "Spawn and manage Claude sessions",
    namespace: "session"
  },
  {
    title: "AI",
    link: "./ai",
    description: "Generate text with AI models",
    namespace: "ai"
  },
  {
    title: "Filesystem",
    link: "./fs",
    description: "Read and write files",
    namespace: "fs"
  },
  {
    title: "HTTP",
    link: "./http",
    description: "Fetch external URLs",
    namespace: "http"
  },
  {
    title: "Cron",
    link: "./cron",
    description: "Schedule recurring tasks",
    namespace: "cron"
  },
  {
    title: "CLI Endpoints",
    link: "./cli",
    description: "Register REST endpoints",
    namespace: "cli"
  },
  {
    title: "Sidebar",
    link: "./sidebar",
    description: "Badge count and item list",
    namespace: "sidebar"
  },
  {
    title: "Tray",
    link: "./tray",
    description: "Rows in the system tray menu, and their clicks",
    namespace: "tray"
  },
  {
    title: "Toast",
    link: "./toast",
    description: "In-app and OS notifications",
    namespace: "toast"
  },
  {
    title: "Settings",
    link: "./settings",
    description: "Read plugin settings",
    namespace: "settings"
  },
  {
    title: "Events",
    link: "./events",
    description: "Messaging between your UI and backend",
    namespace: "events"
  },
  {
    title: "Logging",
    link: "./logging",
    description: "Structured log output",
    namespace: "log"
  },
  {
    title: "Inbox",
    link: "./inbox",
    description: "Surface items in Omniscio's inbox, and see the titles of what is waiting for the user",
    namespace: "inbox"
  },
  {
    title: "Auth",
    link: "./auth",
    description: "Signed-in identity and scoped account tokens",
    namespace: "auth"
  },
  {
    title: "Recording",
    link: "./recording",
    description: "Screen recording, host-mediated",
    namespace: "recording"
  },
  {
    title: "Email",
    link: "./email",
    description: "Send one email from the user's agent address",
    namespace: "email"
  },
  {
    title: "Picked Item",
    link: "./pickedItem",
    description: "Read one meeting transcript or email thread the person picks",
    namespace: "pickedItem"
  },
  {
    title: "Text to Speech",
    link: "./tts",
    description: "Speak text with the user's configured voice",
    namespace: "tts"
  },
  {
    title: "Session History",
    link: "./session-history",
    description: "Read past sessions the user has granted",
    namespace: "sessionHistory"
  },
  {
    title: "Firebase",
    link: "./firebase",
    description: "The user's Firebase accounts and projects",
    namespace: "firebase"
  },
  {
    title: "Tasks",
    link: "./tasks",
    description: "Choose the task lists the user shares with the plugin, then read and change their tasks",
    namespace: "tasks"
  },
  {
    title: "Session Control",
    link: "./session-control",
    description: "Choose the sessions and projects the user lets the plugin manage, then message, pause, snooze and archive them",
    namespace: "sessionControl"
  },
  {
    title: "Vault",
    link: "./vault",
    description: "Choose the Vault folders the user shares with the plugin, then search, read and change their notes",
    namespace: "vault"
  },
  {
    title: "Calendar",
    link: "./calendar",
    description: "Choose the Google and Outlook calendars the user shares with the plugin, then read their events and free time and change events",
    namespace: "calendar"
  },
  {
    title: "Team Chat",
    link: "./team-chat",
    description: "Choose the Team Chat channels and direct messages the user shares with the plugin, then read, search and post in them; offer custom emoji and read the workspace's custom emoji",
    namespace: "teamChat"
  },
  {
    title: "Spend",
    link: "./spend",
    description: "Read-only AI cost and usage totals",
    namespace: "spend"
  },
  {
    title: "Workspace",
    link: "./workspace",
    description: "The user's real project checkouts and worktrees",
    namespace: "workspace"
  },
  {
    title: "Backend Calls",
    link: "#backend-calls",
    description: "Call your backend's handlers from your panel",
    fixed: { availability: "Both", permission: "None" }
  },
  {
    title: "Host Capabilities",
    link: "#host-capabilities",
    description: "Feature-detect what this Omniscio supports",
    namespace: "host"
  },
  {
    title: "Core",
    link: "./core",
    description: "Read-only view of the user's sessions, projects and message text",
    namespace: "core"
  },
  {
    title: "Widget",
    link: "./widget",
    description: "A live status widget in the Omniscio titlebar",
    namespace: "widget"
  },
  {
    title: "Boards",
    link: "./boards",
    description: "Choose the boards the user shares with the plugin, then read and change them",
    namespace: "boards"
  },
  {
    title: "Board Links",
    link: "./board-links",
    description: "Link board items to things your plugin owns",
    namespace: "boardLinks"
  },
  {
    title: "Channel",
    link: "./channel",
    description: "Long-lived outbound WebSocket",
    namespace: "channel"
  },
  {
    title: "Clipboard",
    link: "./clipboard",
    description: "Read and write the system clipboard",
    namespace: "clipboard"
  },
  {
    title: "Launch",
    link: "./launch",
    description: "Open links and documents, run programs the user confirms",
    namespace: "launch"
  },
  {
    title: "Members",
    link: "./members",
    description: "People in the active workspace",
    namespace: "members"
  },
  {
    title: "People",
    link: "./people",
    description: "When the people in the workspace work and when they are away",
    namespace: "people"
  },
  {
    title: "Navigation",
    link: "./navigation",
    description: "Move the user to a session or a teammate chat",
    namespace: "navigation"
  },
  {
    title: "Notifications",
    link: "./notifications",
    description: "System notifications with tags and Focus Mode",
    namespace: "notifications"
  },
  {
    title: "OAuth",
    link: "./oauth",
    description: "Third-party sign-in with your own client",
    namespace: "oauth"
  },
  {
    title: "Process",
    link: "./process",
    description: "Run programs listed in the manifest",
    namespace: "process"
  },
  {
    title: "RSS",
    link: "./rss",
    description: "Fetch feeds and read the user's collected articles",
    namespace: "rss"
  },
  {
    title: "Share",
    link: "./share",
    description: "Publish an HTML page as a public link",
    namespace: "share"
  },
  {
    title: "Shell",
    link: "./shell",
    description: "Open links and files, system dialogs",
    namespace: "shell"
  },
  {
    title: "Speech to Text",
    link: "./stt",
    description: "Transcribe a recording",
    namespace: "stt"
  },
  {
    title: "Film",
    link: "./film",
    description: "Make MP4 videos from a film page, in the plugin's own folder",
    namespace: "film"
  },
  {
    title: "Music Folders",
    link: "./music-folder",
    description: "Scan the person's music folders and play their tracks (Media plugin only)",
    namespace: "musicFolder"
  },
  {
    title: "Ads Ledger",
    link: "./ads-ledger",
    description: "Call the shared spend ledger from the Search Ads plugin",
    namespace: "adsLedger"
  },
]
