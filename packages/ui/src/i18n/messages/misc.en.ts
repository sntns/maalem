import type { miscFr } from "./misc.fr";

/** English messages of the "misc" area: same shape as the French file. */
export const miscEn: typeof miscFr = {
  preview: {
    agentShows: "The agent opened the {panel} panel",
    open: "Open",
    noteShown: "Agent opened the {panel} preview {url}",
    noteHidden: "Agent hid the {panel} preview",
  },
  services: {
    sessionServers: "Servers started by this session",
    rescan: "Rescan",
    sessionServersHint: "Listening processes whose working directory is inside the session's worktrees. Refreshed every 5 seconds.",
    scanning: "Scanning…",
    nothingListening: "Nothing is listening yet. Ask the agent to start the app (or a dev server).",
    webPreview: "Web preview",
    apiClient: "API client",
    web: "Web",
    api: "API",
    showOtherPorts: "Show other local ports ({count})",
    hideOtherPorts: "Hide other local ports ({count})",
    docker: "Docker containers",
    dockerUnavailable: "Docker unavailable: {reason}.",
    dockerHint: "Tied to the session: compose project or bind mount in its worktrees. Only these can have their logs read or be controlled from here.",
    noContainers: "No container started from this session.",
    logs: "Logs",
    start: "Start",
    stop: "Stop",
    restart: "Restart",
    showOtherContainers: "Show other containers on this machine ({count}, read-only)",
    hideOtherContainers: "Hide other containers on this machine ({count}, read-only)"
  },
  apiClient: {
    sourcePlaceholder: "openapi.yaml or http://127.0.0.1:3000/openapi.json",
    loadSpec: "Load specification",
    specHint: "A file in the worktree (JSON or YAML, OpenAPI 3 or Swagger 2), or a local URL. Without a specification, type a request by hand.",
    filterPlaceholder: "Filter operations…",
    otherTag: "Other",
    history: "History",
    noRequests: "No request sent.",
    server: "Server",
    send: "Send",
    missingPathParams: "Path parameter(s) to fill in: {names}",
    headerPlaceholder: "Header",
    headerValuePlaceholder: "value (e.g. Bearer …)",
    addHeader: "Header",
    bodyPlaceholder: "Request body (JSON…)",
    localOnly: "Requests are sent by the machine running Maalem and only reach it (localhost, 127.x.x.x). Redirects are not followed. Authentication headers are not kept in the history.",
    responseHere: "The response will appear here.",
    showHeaders: "Show headers ({count})",
    hideHeaders: "Hide headers ({count})",
    binary: "Binary response, not shown.",
    truncated: "Response truncated at 2 MB.",
    emptyBody: "(empty body)",
    bytes: "{n} B",
    kilobytes: "{n} KB"
  },
  webPreview: {
    proxied: "Served from the machine running Maalem, through your connection to it.",
    invalidAddress: "Invalid address.",
    localOnly: "Only local addresses (localhost, 127.x.x.x) are shown here.",
    selfOrigin: "That is Maalem's own address: pick the application's server.",
    reload: "Reload",
    openInTab: "Open in a tab",
    pickServer: "Pick a server in the Services tab, or type a local address.",
    frameTitle: "Application preview",
    footer: "The preview loads the server from your browser: when remote, forward the port (e.g. {code}). If the page refuses to be framed, use \"Open in a tab\"."
  },
  settingsView: {
    outOfRange: "Between {min} and {max}.",
    title: "Settings",
    tabs: {
      user: { label: "My preferences", hint: "Yours, in every workspace and on all your devices." },
      application: { label: "Whole installation", hint: "What holds for everyone, unless a workspace decides otherwise." },
    },
    groups: {
      appearance: "Appearance",
      work: "While working",
      newSessions: "New sessions",
      autonomy: "What agents do on their own",
      checks: "Checks",
      budgets: "Budget",
      updates: "Updates",
      other: "Extensions",
    },
    search: "Search the settings",
    ofWorkspace: "{name} workspace",
    ofAWorkspace: "Of a workspace",
    openWorkspace: "Open a workspace to change these settings: they are on its page.",
    adminOnly: "Only administrators change these settings. You see them as they are.",
    noneMatch: "No matching setting.",
    modifiedHere: "Set here",
    reset: "Reset",
    copyKey: "Copy the key",
    overridden: "The workspace \"{name}\" decides otherwise.",
    origin: {
      default: "Default value.",
      application: "Comes from the whole installation.",
      user: "Comes from your preferences.",
      workspace: "Comes from the workspace \"{name}\".",
    },
    on: "on",
    off: "off",
  },
  settingCategories: {
    appearance: "Appearance",
    sessions: "Sessions",
    review: "Review",
    coordination: "Coordination",
    checks: "Checks",
    budgets: "Budgets",
    security: "Security",
    updates: "Updates",
    preview: "Session views"
  },
  settingDefs: {
    ui: {
      theme: {
        label: "Theme",
        description: "Dark, light, or as the system.",
        options: { dark: "Dark", light: "Light", system: "System" },
      },
      zoom: {
        label: "Zoom",
        description: "Size of the text and of the spacing.",
      },
      codeFontFamily: {
        label: "Code font",
        description: "A monospace font installed on your machine.",
      },
      language: {
        label: "Language",
        description: "Menus and messages.",
        options: { auto: "Automatic", fr: "Français", en: "English" },
      },
      notifications: {
        label: "Notifications",
        description: "When a session waits for you, fails or finishes a turn.",
        details: "Only if you are not looking at the session. The browser or the app asks for permission the first time.",
      },
    },
    sessions: {
      resumeOnStart: {
        label: "Resume at start",
        description: "Restarts the active sessions when Maalem restarts.",
        details: "At most 8 sessions, the most recent. The others stay suspended until the next message.",
      },
      defaultAgent: {
        label: "Agent",
        description: "The one offered at the start.",
      },
      defaultMode: {
        label: "Mode",
        description: "What a new session may do without asking.",
        details: "The mode a session starts in; it can be changed later in the session, and a session whose mode was already chosen keeps it. Modes that act without asking concern every member: only an admin sets this.",
        options: { default: "Manual (ask)", acceptEdits: "Accept edits", plan: "Plan", auto: "Auto", bypassPermissions: "Allow everything" },
      },
    },
    preview: {
      tabs: {
        label: "Session tabs",
        description: "The views always shown under a session's title, besides the code. The others stay in “More”.",
      },
    },
    review: {
      tree: {
        label: "Files of the code to review",
        description: "What the tree shows at full width.",
        details: "\"Changed\": only what the session changed, in its folders. \"All\": the whole worktree, changes coloured (green added, amber modified, red deleted).",
        options: { changed: "Changed", all: "All" },
      },
      autoOpen: {
        label: "Open the code at the end of a turn",
        description: "Only if you are not writing.",
        details: "When the agent hands back turns you have not read, the code opens at the right of the conversation on the first one. Never if the pane shows something else, nor on a phone: only \"to review\" then shows on the Code tab.",
      },
    },
    coordination: {
      delivery: {
        label: "Messages between sessions",
        description: "When an agent writes to another session's agent.",
        details: "An agent can list the other open sessions, from all workspaces, and write to them (\"peers\" and \"send_message\" tools). \"Ask me\": each message waits for your approval. \"Linked sessions\": delivered at once between two sessions you have linked (\"Links\" button); the others wait. \"Automatic\": delivered at once. Between two workspaces, the stricter of the two settings applies. In every case, beyond 10 exchanges in a row between agents without you, or 3 messages sent by one session in one turn, the next ones wait for your approval.",
        options: { approve: "Ask me", linked: "Linked sessions", auto: "Automatic" },
      },
      remote: { label: "Messages between machines", description: "With the sessions of your other machines.", details: "The sessions of this machine and of your other machines paired with the same account on the service can list each other and write to each other. A message from another machine waits for your approval, except between two sessions you linked, when \"Messages between sessions\" allows it on both sides. Off: this machine neither sends nor receives them." },
    },
    ci: {
      follow: {
        label: "Pull request follow-up",
        description: "What Maalem does when a session's CI is over.",
        details: "Failed: the error is sent to the agent, which fixes it; at the third failure in a row, Maalem stops and tells you. Passed: merged by itself if the session is in a mode that acts without asking, otherwise Maalem asks you. A pull request that touches the CI, or work not pushed yet, always waits for you. A draft is never merged. GitHub only for now.",
        options: { merge: "Fix and merge", fix: "Fix only", off: "Do nothing" },
      },
    },
    checks: {
      runOnTurnEnd: {
        label: "Run at the end of each turn",
        description: "In the worktree of the session that just finished.",
      },
      requireForMerge: {
        label: "Require to merge",
        description: "No merge until everything is green.",
        details: "All the workspace's checks must have passed on the session's current code, for a local merge and for a pull request alike. An admin can override a merge by giving a reason, which is logged.",
      },
    },
    budget: {
      session: {
        cost: {
          label: "Budget per session",
          description: "Maximum cost of one session.",
          details: "In the currency the agent declares; 0: no budget. Near the limit the session says so; at the limit it receives no more instructions until an admin raises the budget (if the setting is \"Stop\").",
        },
      },
      weekly: {
        cost: {
          label: "Budget per week",
          description: "Maximum cost of all the workspace's sessions.",
          details: "The week starts on Monday at 00:00 UTC; 0: no budget. Once reached, no session of the workspace receives instructions until the next week or a raise (if the setting is \"Stop\").",
        },
      },
      warnAt: {
        label: "Alert threshold",
        description: "Share of the budget from which a warning is given.",
      },
      mode: {
        label: "Budget reached",
        description: "What happens at the limit.",
        details: "\"Warn\" records the event without blocking anything; \"Stop\" interrupts the current turn and refuses new instructions.",
        options: { stop: "Stop", warn: "Warn" },
      },
    },
    agents: {
      confinement: {
        label: "File access",
        description: "Where agents can write, and whether they can read your secrets.",
        details: "\"Worktrees only\": a session's agent can only write in the session's worktrees (and its own working folders), and cannot read your secrets (~/.ssh, ~/.aws, tokens…), Maalem's data or other sessions' worktrees. The rest of the disk stays readable, and the network open. Applies the next time the agent starts. If the machine cannot confine (macOS: sandbox-exec; Linux: bubblewrap), the session refuses to start rather than run unprotected. Your checks are not confined.",
        options: { off: "Whole machine", files: "Worktrees only" },
      },
    },
    update: {
      autoCheck: {
        label: "Look for updates",
        description: "On GitHub, at start and then every six hours.",
      },
      prerelease: {
        label: "Preliminary versions",
        description: "Offer the \"pre-releases\" too.",
      },
    },
    git: {
      pollSeconds: {
        label: "Git graph refresh",
        description: "Between two reads of the history, while the tab is visible.",
      },
    },
    github: {
      pollSeconds: {
        label: "GitHub refresh",
        description: "Between two reads of the requests, while the tab is visible.",
        details: "Each read counts towards the API's rate limits: too short an interval uses them up.",
      },
    },
    gitlab: {
      pollSeconds: {
        label: "GitLab refresh",
        description: "Between two reads of the requests, while the tab is visible.",
        details: "Each read counts towards the API's rate limits: too short an interval uses them up.",
      },
    },
  },
};
