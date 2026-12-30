export const ANSWERED_WHERE_ASKED: ReadonlyArray<{ because: string; whyNamedIdsStayHere?: string; routes: readonly string[] }> = [
  {
    because: "a new bot is made here, or on the device onDevice names",
    routes: [
      "POST /api/bots",
    ],
  },
  {
    because: "read from Home and changed there by its own module",
    routes: [
      "GET /api/sidebar-sections", "PATCH /api/sidebar-sections", "DELETE /api/sidebar-sections",
      "GET /api/projects", "GET /api/projects/look", "POST /api/projects", "PATCH /api/projects/([\\w-]+)", "DELETE /api/projects/([\\w-]+)",
    ],
  },
  {
    because: "this device's own log",
    routes: [
      "GET /api/decisions",
    ],
  },
  {
    because: "the app accounts set up here",
    routes: [
      "GET /api/app-tokens", "POST /api/app-tokens/([a-z]{2,20})", "GET /api/app-tokens/([a-z]{2,20})", "DELETE /api/app-tokens/([a-z]{2,20})",
      "POST /api/app-tokens/([a-z]{2,20})/device", "GET /api/app-tokens/([a-z]{2,20})/device", "DELETE /api/app-tokens/([a-z]{2,20})/device",
      "DELETE /api/app-tokens/accounts/([a-f0-9]{16})", "POST /api/app-tokens/accounts/([a-f0-9]{16})", "GET /api/app-tokens/accounts/([a-f0-9]{16})",
      "POST /api/app-tokens/callback", "GET /api/app-tokens/callback", "GET /api/app-tokens/device/([a-f0-9]{32})", "POST /api/app-tokens/device/([a-f0-9]{32})",
      "DELETE /api/app-tokens/device/([a-f0-9]{32})",
      "GET /api/connectors/directory", "GET /api/connectors/tools",
    ],
  },
  {
    because: "the connected accounts are on Home, and every device asks Home itself",
    routes: [
      "GET /api/connectors/accounts", "DELETE /api/connectors/accounts/([a-f0-9]{16})", "POST /api/connectors/apps/([^/]+)/key",
      "POST /api/connectors/apps/([^/]+)/sign-in", "GET /api/connectors/sign-ins/([a-f0-9]{32})", "POST /api/connectors/sign-ins/([a-f0-9]{32})",
      "GET /api/connectors/sign-in-page/([\\w-]{43})", "POST /api/connectors/sign-in-page/([\\w-]{43})",
    ],
  },
  {
    because: "the list of apps is in the build",
    routes: [
      "GET /api/connectors/apps", "GET /api/connectors/apps/([^/]+)/actions",
    ],
  },
  {
    because: "this device's disk",
    routes: [
      "GET /api/attachment-storage", "POST /api/attachment-storage", "GET /api/storage", "POST /api/storage/clean",
    ],
  },
  {
    because: "who is signed in to this device",
    routes: [
      "POST /api/auth/logout", "POST /api/auth/pair", "POST /api/auth/pairing", "GET /api/auth/pairing", "DELETE /api/auth/pairing/([\\w-]+)", "GET /api/auth/session",
      "GET /api/auth/sessions", "DELETE /api/auth/sessions/([\\w-]+)", "DELETE /api/auth/sessions/[\\w-]+",
      "DELETE /api/auth/sessions/${encodeURIComponent(options.revoke)}", "POST /api/auth/stream-ticket", "POST /api/pair", "GET /api/session", "POST /api/session",
    ],
  },
  {
    because: "it reads the other routes, which each have a policy",
    routes: [
      "GET /api/boot",
    ],
  },
  {
    because: "this device's settings for new bots",
    routes: [
      "GET /api/bot-defaults",
    ],
  },
  {
    because: "this device's saved setups",
    routes: [
      "GET /api/bot-presets", "DELETE /api/bot-presets/([\\w-]+)",
    ],
  },
  {
    because: "this device's browser",
    routes: [
      "POST /api/browser-engine/install",
    ],
  },
  {
    because: "this device's engines",
    routes: [
      "GET /api/cli-candidates", "POST /api/cli-test", "GET /api/engines", "GET /api/engines/([^/]+)/models", "GET /api/engines/${encodeURIComponent(engine)}/models",
      "GET /api/instances", "PATCH /api/instances/([\\w.-]+)", "DELETE /api/instances/([\\w.-]+)",
      "POST /api/instances/([\\w.-]+)/(refresh-models|install|check|auth/start|auth/complete|auth/cancel|auth/sign-out)", "GET /api/instances/([\\w.-]+)/auth/status",
      "POST /api/instances/([\\w.-]+)/claude-update", "PATCH /api/instances/([\\w.-]+)/icon", "GET /api/instances/([\\w.-]+)/install",
      "GET /api/instances/([\\w.-]+)/leftover-files(/remove)?", "POST /api/instances/([\\w.-]+)/leftover-files(/remove)?",
      "GET /api/instances/${encodeURIComponent(instanceId)}/install",
      "POST /api/instances/${encodeURIComponent(instanceId)}/install", "PUT /api/instances/${encodeURIComponent(instanceId)}/install",
      "PATCH /api/instances/${encodeURIComponent(instanceId)}/install", "DELETE /api/instances/${encodeURIComponent(instanceId)}/install",
      "POST /api/instances/antigravity-accounts", "POST /api/instances/chatgpt-accounts",
      "POST /api/instances/claude-accounts", "GET /api/instances/hidden", "POST /api/instances/openai-compat", "POST /api/instances/refresh-models",
      "GET /api/model-providers", "POST /api/model-providers/connect", "POST /api/model-providers/models", "GET /api/model-providers/search",
    ],
  },
  {
    because: "a server's own jobs, and moving to one",
    whyNamedIdsStayHere: "the bot is being sent from this device",
    routes: [
      "GET /api/cloud-send",
      "GET /api/cloud-send/chats", "POST /api/cloud-send/chats",
      "GET /api/cloud-send/chats/", "POST /api/cloud-send/chats/",
      "POST /api/cloud-send/chats/(?:attachments|settings|verify)", "GET /api/cloud-send/chats/attachment/([^/]+)", "POST /api/cloud-send/chats/attachment/([^/]+)",
      "GET /api/cloud-send/chats/attachment/", "POST /api/cloud-send/chats/attachment/", "PUT /api/cloud-send/chats/attachment/", "PATCH /api/cloud-send/chats/attachment/", "DELETE /api/cloud-send/chats/attachment/",
      "POST /api/cloud-send/chats/attachment/[A-Za-z0-9-]{1,80}\\.[A-Za-z0-9]{1,10}", "POST /api/cloud-send/chats/attachments", "GET /api/cloud-send/chats/ids",
      "GET /api/cloud-send/chats/rows", "POST /api/cloud-send/chats/settings", "POST /api/cloud-send/chats/verify",
      "GET /api/cloud-send/files", "POST /api/cloud-send/files", "GET /api/cloud-send/kind", "PUT /api/cloud-send/kind",
      "GET /api/cloud-send/manifest", "GET /api/cloud-send/memory", "POST /api/cloud-send/memory",
    ],
  },
  {
    because: "an outside service's API, called by the server",
    routes: [
      "POST /api/command", "POST /api/opencode/models", "GET /api/opencode/run", "POST /api/opencode/run", "PUT /api/opencode/run", "PATCH /api/opencode/run",
      "DELETE /api/opencode/run", "POST /api/repo/status", "GET /api/v1/key", "POST /api/v1/key", "PUT /api/v1/key", "PATCH /api/v1/key", "DELETE /api/v1/key",
      "GET /api/v1/models", "POST /api/v1/models", "PUT /api/v1/models", "PATCH /api/v1/models", "DELETE /api/v1/models",
    ],
  },
  {
    because: "the list is shared by its own module, frames and use are this device's",
    routes: [
      "GET /api/computers", "POST /api/computers", "DELETE /api/computers/([a-f0-9]{12})", "GET /api/computers/frames", "GET /api/computers/usage",
    ],
  },
  {
    because: "this device's settings",
    routes: [
      "PUT /api/config", "PATCH /api/config", "GET /api/config",
      "POST /api/permission-rules", "PATCH /api/permission-rules",
    ],
  },
  {
    because: "sign-ins lent between places",
    routes: [
      "GET /api/connector-sync", "PUT /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?",
      "DELETE /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?",
      "POST /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?",
      "GET /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?",
    ],
  },
  {
    because: "this device's app",
    routes: [
      "GET /api/desktop-app/${string}", "POST /api/desktop-app/${string}", "PUT /api/desktop-app/${string}", "PATCH /api/desktop-app/${string}",
      "DELETE /api/desktop-app/${string}", "PUT /api/desktop-app/app-menu-entry", "POST /api/desktop-app/app-update/download", "POST /api/desktop-app/app-update/restart",
      "POST /api/desktop-app/firewall/check", "POST /api/desktop-app/firewall/fix", "PUT /api/desktop-app/island-and-dock",
      "PUT /api/desktop-app/keep-awake", "PUT /api/desktop-app/open-at-login", "POST /api/desktop-app/shared-files/deletes",
      "PUT /api/desktop-app/shared-files/outputs", "PUT /api/desktop-app/talk-shortcut", "PUT /api/desktop-app/workspaces/color", "POST /api/desktop-app/workspaces/open",
      "POST /api/desktop-app/workspaces/remove", "POST /api/desktop-app/workspaces/list", "POST /api/desktop-app/workspaces/add",
      "POST /api/desktop-app/workspaces/recolor", "PUT /api/desktop-app/point-shortcut", "PUT /api/desktop-app/phone-keep-awake", "POST /api/desktop-app/phone-access/state",
      "POST /api/desktop-app/phone-access/on", "POST /api/desktop-app/phone-access/off", "POST /api/desktop-app/phone-access/phone-may", "POST /api/desktop-app/phone-access/remove-phone", "GET /api/updates/busy", "POST /api/updates/busy",
      "GET /api/updates/changelog", "GET /api/updates/check", "GET /api/updates/digest",
      "POST /api/updates/digest", "GET /api/updates/digest/seen", "POST /api/updates/digest/seen",
    ],
  },
  {
    because: "a stream this device opened",
    routes: [
      "GET /api/desktop-viewer/vps/[\\w-]+/websockify",
      "GET /api/desktop-viewer/(vps/[\\w-]+)(/websockify|/direct)?", "GET /api/desktop-viewer/transport",
      "POST /api/desktop-viewer/(vps/[\\w-]+)(/websockify|/direct)?", "POST /api/desktop-viewer/transport",
    ],
  },
  {
    because: "each device lists the others itself",
    routes: [
      "GET /api/devices", "POST /api/devices/([\\w-]+)", "PATCH /api/devices/([\\w-]+)",
    ],
  },
  {
    because: "names the device it is for, and is sent on by its own module",
    routes: [
      "POST /api/screens/([\\w-]+)/(open|still|watch|stop|sharing)", "GET /api/screens/([\\w-]+)/(open|still|watch|stop|sharing)",
    ],
  },
  {
    because: "mail accounts set up here",
    routes: [
      "GET /api/email", "POST /api/email/accounts", "DELETE /api/email/accounts", "DELETE /api/email/accounts/([^/]{3,960})",
    ],
  },
  {
    because: "other devices' frames are relayed into it",
    routes: [
      "GET /api/events", "POST /api/events",
    ],
  },
  {
    because: "this device's server",
    routes: [
      "GET /api/health", "POST /api/health", "GET /api/version", "POST /api/version", "PUT /api/version", "PATCH /api/version", "DELETE /api/version",
    ],
  },
  {
    because: "which device is Home",
    routes: [
      "GET /api/home", "PUT /api/home", "GET /api/home/plan",
    ],
  },
  {
    because: "every device has the same choice",
    routes: [
      "GET /api/main-bot",
    ],
  },
  {
    because: "asks Home itself",
    routes: [
      "GET /api/instant-events", "PUT /api/instant-events",
      "GET /api/check-in", "PATCH /api/check-in", "POST /api/check-in/tell-me", "DELETE /api/check-in/tell-me",
      "GET /api/to-do", "GET /api/to-do/archive", "POST /api/to-do", "PATCH /api/to-do/([\\w-]+)", "DELETE /api/to-do/([\\w-]+)",
    ],
  },
  {
    because: "tries a key from here",
    routes: [
      "POST /api/keys/test",
    ],
  },
  {
    because: "this device's engine accounts",
    routes: [
      "GET /api/limit-resets", "GET /api/plan-usage",
    ],
  },
  {
    because: "fetched for this app",
    routes: [
      "GET /api/link-preview", "POST /api/link-preview", "PUT /api/link-preview", "PATCH /api/link-preview", "DELETE /api/link-preview",
      "GET /api/link-preview(?:/image/[a-f0-9]{32})?", "GET /api/web-panels/framing",
    ],
  },
  {
    because: "the call uses this device's microphone",
    whyNamedIdsStayHere: "this device carries the sound, and passes the call itself on to the bot's device",
    routes: [
      "POST /api/voice/call/start", "GET /api/voice/call", "POST /api/voice/call/end", "GET /api/voice/call/([\\w-]{1,120})/sound", "POST /api/voice/device-revoked",
      "GET /api/voice/dictation",
    ],
  },
  {
    because: "the voice services, their keys and settings are the same on every device",
    routes: [
      "GET /api/voice/services", "GET /api/voice/services/([\\w-]+)/voices", "GET /api/voice/services/([\\w-]+)/models/(\\w+)", "POST /api/voice/services/([\\w-]+)/check", "PATCH /api/voice/settings",
      "GET /api/voice/elevenlabs/agents", "GET /api/voice/elevenlabs/agent", "PUT /api/voice/elevenlabs/agent", "DELETE /api/voice/elevenlabs/agent", "DELETE /api/voice/elevenlabs/tako-agent",
      "GET /api/voice/presets", "GET /api/voice/presets/in-use/voices", "POST /api/voice/samples", "GET /api/voice/parts", "POST /api/voice/presets", "PUT /api/voice/presets/in-use",
      "PATCH /api/voice/presets/([\\w-]{1,120})", "DELETE /api/voice/presets/([\\w-]{1,120})",
    ],
  },
  {
    because: "this device's computer",
    routes: [
      "POST /api/local-computer/interrupt",
    ],
  },
  {
    because: "it asks the computer it names, which keeps its own choice for every bot",
    whyNamedIdsStayHere: "the computer is asked, not the bot's device",
    routes: [
      "GET /api/computer-use/([\\w-]+)", "PUT /api/computer-use/([\\w-]+)",
    ],
  },
  {
    because: "read from Home by the vault",
    routes: [
      "GET /api/logins", "POST /api/logins/", "DELETE /api/logins/", "POST /api/logins/1password", "DELETE /api/logins/1password", "GET /api/logins/1password/",
      "POST /api/logins/1password/", "PUT /api/logins/1password/", "PATCH /api/logins/1password/", "DELETE /api/logins/1password/", "POST /api/logins/1password/refresh",
      "GET /api/saved-secrets", "POST /api/saved-secrets/([\\w-]{1,128})", "DELETE /api/saved-secrets/([\\w-]{1,128})", "GET /api/vault/contacts",
      "DELETE /api/vault/contacts", "POST /api/vault/contacts", "PUT /api/vault/contacts", "GET /api/vault/contacts/", "DELETE /api/vault/contacts/",
      "POST /api/vault/contacts/", "PUT /api/vault/contacts/", "DELETE /api/vault/contacts/([\\w-]{1,128})", "PUT /api/vault/contacts/([\\w-]{1,128})",
    ],
  },
  {
    because: "tool servers run on their own device",
    routes: [
      "GET /api/mcp/servers", "DELETE /api/mcp/servers/([a-z][a-z0-9_-]{0,31})", "PATCH /api/mcp/servers/([a-z][a-z0-9_-]{0,31})",
      "PUT /api/mcp/servers/([a-z][a-z0-9_-]{0,31})",
      "POST /api/mcp/servers/([a-z][a-z0-9_-]{0,31})/(sign-in|sign-out)(?:/([0-9a-f-]{36}))?",
      "GET /api/mcp/servers/([a-z][a-z0-9_-]{0,31})/(sign-in|sign-out)(?:/([0-9a-f-]{36}))?",
      "DELETE /api/mcp/servers/([a-z][a-z0-9_-]{0,31})/(sign-in|sign-out)(?:/([0-9a-f-]{36}))?", "POST /api/mcp/servers/([a-z][a-z0-9_-]{0,31})/test",
      "POST /api/mcp/servers/import",
    ],
  },
  {
    because: "phones linked to this device",
    routes: [
      "PUT /api/mobile/activity", "DELETE /api/mobile/activity", "PUT /api/mobile/activity-start", "DELETE /api/mobile/activity-start", "PUT /api/mobile/desktop",
      "GET /api/mobile/device", "POST /api/mobile/device", "GET /api/mobile/devices", "DELETE /api/mobile/devices/([\\w-]{1,64})", "DELETE /api/mobile/devices/[\\w-]+",
      "POST /api/mobile/pairing", "PUT /api/mobile/presence", "POST /api/mobile/push", "GET /api/mobile/push", "PUT /api/mobile/push", "DELETE /api/mobile/push",
      "POST /api/mobile/push/test", "POST /api/mobile/redeem", "GET /api/mobile/routes",
    ],
  },
  {
    because: "a move this device is part of",
    routes: [
    ],
  },
  {
    because: "a page published from this device",
    routes: [
      "GET /api/page-files/${token}/",
    ],
  },
  {
    because: "other places this app is linked to",
    routes: [
    ],
  },
  {
    because: "whether this device may sleep",
    routes: [
      "POST /api/routines/wake", "GET /api/routines/wake",
    ],
  },
  {
    because: "the key this device opens",
    routes: [
      "GET /api/seal-key",
    ],
  },
  {
    because: "the same on every device",
    routes: [
      "GET /api/kept-values", "POST /api/kept-values/([\\w-]{1,64})(/use)?", "DELETE /api/kept-values/([\\w-]{1,64})(/use)?",
    ],
  },
  {
    because: "carries settings between places",
    routes: [
      "GET /api/settings-sync/ui", "PUT /api/settings-sync/ui",
      "GET /api/settings/custom-domain", "POST /api/settings/custom-domain", "DELETE /api/settings/custom-domain",
    ],
  },
  {
    because: "reads files on this device",
    whyNamedIdsStayHere: "the setup it reads is on this device's disk, so only a bot here can take it",
    routes: [
      "GET /api/setup-import", "POST /api/setup-import", "GET /api/setup-import/bots", "POST /api/setup-import/bots", "POST /api/setup-import/channels",
      "GET /api/setup-import/channels", "GET /api/setup-import/grok", "POST /api/setup-import/grok", "GET /api/setup-import/notes", "POST /api/setup-import/notes",
    ],
  },
  {
    because: "this device's data",
    routes: [
      "POST /api/start-fresh", "GET /api/workspace-backup", "POST /api/workspace-backup", "GET /api/workspace-backup/", "POST /api/workspace-backup/",
      "POST /api/workspace-backup/client-state", "GET /api/workspace-backup/download/([\\w-]+)", "POST /api/workspace-backup/download/([\\w-]+)",
      "POST /api/workspace-backup/export", "POST /api/workspace-backup/preview", "POST /api/workspace-backup/restore", "GET /api/workspace-backup/status",
      "POST /api/workspace-backup/upload", "GET /api/workspace/banner", "PUT /api/workspace/banner", "DELETE /api/workspace/banner",
    ],
  },
  {
    because: "this device's shared folders",
    routes: [
      "GET /api/sync/changes", "POST /api/sync/changes",
    ],
  },
  {
    because: "public setups from the internet",
    routes: [
      "POST /api/team-library/github", "POST /api/team-library/grok",
    ],
  },
  {
    because: "makes new bots here, or reads a folder here",
    whyNamedIdsStayHere: "the bot it names is in the setup being added",
    routes: [
      "POST /api/teams/import", "GET /api/teams/scout", "GET /api/teams/scout/directory",
    ],
  },
  {
    because: "the clock this device uses",
    routes: [
      "PUT /api/time-zone",
    ],
  },
  {
    because: "speech is made and heard here",
    whyNamedIdsStayHere: "the bot only picks the voice",
    routes: [
      "POST /api/tts/prepare", "POST /api/tts/speak", "POST /api/tts/transcribe", "GET /api/tts/voices", "POST /api/tts/voices/add",
    ],
  },
  {
    because: "the weekly allowance is kept per device",
    routes: [
      "GET /api/usage/allowance", "PUT /api/usage/allowance", "PUT /api/usage/allowance/auto", "POST /api/usage/allowance/dismiss", "GET /api/usage/allowance/notice",
      "POST /api/usage/allowance/notice/seen", "POST /api/usage/allowance/saver", "POST /api/usage/allowance/top-up",
    ],
  },
  {
    because: "a copy sealed for another place",
    whyNamedIdsStayHere: "it copies the vault's items, not a bot",
    routes: [
      "POST /api/vault-copy/export",
    ],
  },
  {
    because: "the voices a person made are on the server they made them on",
    routes: [
      "GET /api/voice/own", "POST /api/voice/own/works",
      String.raw`GET /api/voice/own/works/([\w-]{1,80})`,
      String.raw`DELETE /api/voice/own/works/([\w-]{1,80})`,
      String.raw`PUT /api/voice/own/works/([\w-]{1,80})/recording`,
      String.raw`GET /api/voice/own/works/([\w-]{1,80})/sound`,
      String.raw`POST /api/voice/own/works/([\w-]{1,80})/make`,
      String.raw`POST /api/voice/own/works/([\w-]{1,80})/dictation`,
      String.raw`POST /api/voice/own/works/([\w-]{1,80})/words`,
      String.raw`POST /api/voice/own/works/([\w-]{1,80})/again`,
      "POST /api/voice/own/works/from-chat",
      String.raw`POST /api/voice/own/([\w-]{1,80})/show`,
      String.raw`GET /api/voice/own/([\w-]{1,80})/work`,
      String.raw`PATCH /api/voice/own/([\w-]{1,80})`,
      String.raw`DELETE /api/voice/own/([\w-]{1,80})`,
      String.raw`POST /api/voice/own/([\w-]{1,80})/again`,
    ],
  },
  {
    because: "this device's microphone and speaker",
    routes: [
      "POST /api/voice/clean", "GET /api/voice/local", "DELETE /api/voice/local", "POST /api/voice/local/cancel", "POST /api/voice/local/(?:prepare|speak|transcribe)",
      "POST /api/voice/local/prepare", "POST /api/voice/local/speak", "PUT /api/voice/local/runs-on",
      "POST /api/voice/local/transcribe",
    ],
  },
  {
    because: "not a route: the check reads the method of the route written next to it",
    routes: [
      "PATCH /api/bots", "POST /api/connectors/account-choices", "DELETE /api/storage/bot-files", "POST /api/usage/traces",
    ],
  },
];
