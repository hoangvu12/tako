import { action, answers, each, no, person, tool } from "./answers.ts";

export const API_ANSWERS = answers(
  [action("bot.set-model"), [String.raw`PATCH /api/bots/([\w-]+)/model`]],
  [action("storage.clean-chat"), [String.raw`ANY /api/storage/bot-files/([\w-]+)/([\w-]+)`]],
  [person({ spot: "phone-notifications" }, "the test is for the phone in the person's hand"), ["POST /api/mobile/push/test"]],
  [no("a developer tool; the installed app has no button for it"), ["POST /api/start-fresh"]],
  [no("a log that is only read; no page shows it"), ["GET /api/decisions"]],
  [action("bot-job.stop"), [String.raw`ANY /api/bots/([\w-]+)/bot-jobs/([\w-]+)/stop`]],
  [action("notification.read"), [String.raw`ANY /api/notifications/([\w-]+)/read`]],
  [action("notification.read-all"), ["ANY /api/notifications/read-all"]],
  [action("waits.cancel"), [String.raw`ANY /api/waits/([\w-]{1,128})/cancel`]],
  [action("evidence.list"), [String.raw`ANY /api/threads/([\w-]+)/evidence`]],
  [action("evidence.step"), each(String.raw`
    ANY /api/threads/([\w-]+)/evidence/([A-Za-z0-9-]{8,64})/(step-\d{6,12}\.jpg)
    ANY /api/threads/${"${threadId}"}/evidence/${"${step.generation}"}/${"${step.image}"}`)],
  [action("evidence.archive"), [String.raw`ANY /api/threads/([\w-]+)/evidence\.tar`]],
  [action("messenger.allow"), [String.raw`POST /api/bots/([\w-]{1,128})/messengers(?:/discord(?:/allowed(?:/([^/]{1,200}))?)?)?`]],
  [action("messenger.disconnect"), [String.raw`DELETE /api/bots/([\w-]{1,128})/messengers(?:/discord(?:/allowed(?:/([^/]{1,200}))?)?)?`]],
  [person({ place: "bot-chatApps" }, "a token the person types"), [String.raw`PUT /api/bots/([\w-]{1,128})/messengers(?:/discord(?:/allowed(?:/([^/]{1,200}))?)?)?`]],
  [action("section.set-members"), ["ANY /api/sidebar-sections"]],
  [tool("manage_bot_skills"), each(String.raw`
    DELETE /api/bots/([\w-]+)/skills/([a-z0-9-]+)
    GET /api/bots/([\w-]+)/skills
    PATCH /api/bots/([\w-]+)/skills/([a-z0-9-]+)
    POST /api/bots/([\w-]+)/skills
    POST /api/bots/([\w-]+)/skill-template`)],
  [tool("tell_me_about"), ["POST /api/check-in/tell-me"]],
  [tool("read_skill"), [String.raw`GET /api/bots/([\w-]+)/skills/([a-z0-9-]+)`]],
  [tool("export_design"), each(String.raw`
    DELETE /api/bots/([\w-]+)/designs/(\w+)/exports(?:/([\w-]+)(/file)?)?
    GET /api/bots/([\w-]+)/designs/(\w+)/exports(?:/([\w-]+)(/file)?)?
    POST /api/bots/([\w-]+)/designs/(\w+)/exports(?:/([\w-]+)(/file)?)?`)],
  [tool("trigger"), each(String.raw`
    GET /api/routines/([\w-]+)/event-choices
    POST /api/routines
    POST /api/routines/([\w-]+)/run`)],
  [tool("delete_trigger"), [String.raw`DELETE /api/routines/([\w-]+)`]],
  [tool("trigger_info"), ["GET /api/routines"]],
  [person({ place: "contacts" }, "personal contact details the person types in; a bot reads one field at a time with vault_contact"), each(String.raw`
    DELETE /api/vault/contacts
    DELETE /api/vault/contacts/
    DELETE /api/vault/contacts/([\w-]{1,128})
    GET /api/vault/contacts
    GET /api/vault/contacts/
    POST /api/vault/contacts
    POST /api/vault/contacts/
    PUT /api/vault/contacts
    PUT /api/vault/contacts/
    PUT /api/vault/contacts/([\w-]{1,128})`)],
  [person({ spot: "message-box" }, "a secret the person types; a bot asks for one with request_credential"), ["POST /api/saved-secrets"]],
  [person({ spot: "device-screens" }, "only the person may watch or control another device's screen"), [String.raw`GET /api/screens/([\w-]+)/(open|still|watch|stop|sharing)`, String.raw`POST /api/screens/([\w-]+)/(open|still|watch|stop|sharing)`]],
  [person({ place: "permissions" }, "what bots may do on a computer is the person's to choose, the same for every bot"), each(String.raw`
    GET /api/bots/[\w-]+/computer-use
    GET /api/computer-use/([\w-]+)
    PUT /api/computer-use/([\w-]+)`)],
  [person({ spot: "call-button" }, "a call needs the person's microphone"), [
    "POST /api/voice/call/start",
    String.raw`GET /api/voice/call/([\w-]{1,120})/sound`,
  ]],
  [person({ spot: "bot-voice" }, "the person picks or makes the recording, and hears it"), each(String.raw`
    POST /api/voice/own/works
    PUT /api/voice/own/works/([\w-]{1,80})/recording
    GET /api/voice/own/works/([\w-]{1,80})/sound
    GET /api/voice/own/([\w-]{1,80})/work`)],
  [action("voice.own-again"), each(String.raw`
    POST /api/voice/own/works/([\w-]{1,80})/again
    POST /api/voice/own/works/([\w-]{1,80})/words`)],
  [action("voice.own-copy"), [String.raw`POST /api/threads/([\w-]+)/own-voice/([\w-]+)/record-again`]],
  [action("bot.set-voice"), [String.raw`POST /api/threads/([\w-]+)/own-voice/([\w-]+)/use`]],
  [person({ spot: "message-box" }, "dictation needs the person's voice"), ["GET /api/voice/dictation"]],
  [person({ spot: "bot-voice" }, "only the person can hear how a voice sounds"), ["POST /api/voice/samples", String.raw`ANY /api/threads/([\w-]+)/voice-sample`]],
  [person({ place: "voice" }, "a key the person types"), [String.raw`POST /api/voice/services/([\w-]+)/check`]],
  [person({ place: "voice" }, "it makes, picks or removes an agent in the person's own ElevenLabs account"), each(`
    GET /api/voice/elevenlabs/agents
    GET /api/voice/elevenlabs/agent
    PUT /api/voice/elevenlabs/agent
    DELETE /api/voice/elevenlabs/agent
    DELETE /api/voice/elevenlabs/tako-agent`)],
  [person({ spot: "call-button" }, "what was said on a call is for people only, never for a bot"), [String.raw`GET /api/voice/call/([\w-]{1,120})/words`]],
  [person({ spot: "computer-live-desktop" }, "live screen control is the person's"), each(String.raw`
    GET /api/desktop-viewer/vps/[\w-]+/websockify
    GET /api/desktop-viewer/(vps/[\w-]+)(/websockify|/direct)?
    GET /api/desktop-viewer/transport
    POST /api/desktop-viewer/(vps/[\w-]+)(/websockify|/direct)?
    POST /api/desktop-viewer/transport`)],
  [no("signing in or out the browser, app or phone it is sent from"), each(String.raw`
    GET /api/auth/session
    POST /api/auth/logout
    POST /api/auth/pair
    POST /api/auth/stream-ticket
    POST /api/pair
    POST /api/mobile/redeem`)],
  [no("sent by the phone app or the desktop app about itself, with no button for it"), each(String.raw`
    DELETE /api/mobile/activity
    DELETE /api/mobile/activity-start
    DELETE /api/mobile/push
    GET /api/mobile/device
    GET /api/mobile/push
    GET /api/mobile/routes
    POST /api/voice/device-revoked
    POST /api/mobile/device
    PUT /api/mobile/activity
    PUT /api/mobile/activity-start
    PUT /api/mobile/desktop
    PUT /api/mobile/presence
    PUT /api/mobile/push
    POST /api/presence/active
    PUT /api/time-zone
    GET /api/routines/wake
    POST /api/routines/wake
    POST /api/instances/refresh-models`)],
  [no("two devices talking to each other while a bot moves or a sign-in is lent; the person starts it with an Action of its own"), each(String.raw`
    ANY /api/cloud-send/chats/attachment/
    GET /api/sync/changes
    POST /api/sync/changes
    GET /api/cloud-send/chats
    GET /api/cloud-send/chats/
    GET /api/cloud-send/chats/attachment/([^/]+)
    GET /api/cloud-send/chats/ids
    GET /api/cloud-send/chats/rows
    GET /api/cloud-send/files
    GET /api/cloud-send/kind
    GET /api/cloud-send/memory
    POST /api/cloud-send/chats
    POST /api/cloud-send/chats/
    POST /api/cloud-send/chats/attachment/([^/]+)
    POST /api/cloud-send/chats/attachments
    POST /api/cloud-send/chats/settings
    POST /api/cloud-send/chats/verify
    POST /api/cloud-send/files
    POST /api/cloud-send/memory
    PUT /api/cloud-send/kind
    DELETE /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?
    GET /api/connector-sync
    GET /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?
    POST /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?
    PUT /api/connector-sync/servers/([a-z][a-z0-9_-]{0,31})(?:/(lent|sign-in|sign-out|lend|definition|take|release))?`)],
  [no("the last step of an app's sign-in, in the browser page it opened"), each(String.raw`
    GET /api/app-tokens/callback
    GET /api/connectors/sign-in-page/([\w-]{43})
    POST /api/app-tokens/callback
    POST /api/connectors/sign-in-page/([\w-]{43})`)],
  [no("the app loading or drawing a page"), each(String.raw`
    ANY /api/link-preview
    ANY /api/version
    GET /api/boot
    GET /api/bots/([\w-]+)/designs/files/([\w.-]+)
    GET /api/events
    GET /api/health
    GET /api/page-files/${"${token}"}/
    GET /api/seal-key
    GET /api/threads/([\w-]+)/messages/([\w-]+)/app
    GET /api/threads/([\w-]+)/messages/([\w-]+)/pull-request
    POST /api/bots/([\w-]+)/apps/([\w-]+)/(rpc|context)
    POST /api/bots/([\w-]+)/computer-use/picture
    POST /api/threads/([\w-]+)/messages/([\w-]+)/app`)],
  [action("backup.make"), each(String.raw`
    GET /api/chat-backup/([\w-]+)
    GET /api/workspace-backup/download/([\w-]+)
    POST /api/workspace-backup/export`)],
  [person({ place: "import-backup" }, "it replaces everything here, so the person picks the file and confirms"), each(String.raw`
    POST /api/workspace-backup/preview
    POST /api/workspace-backup/restore
    POST /api/workspace-backup/upload`)],
  [no("the app handing its own layout to a backup it is about to make"), ["POST /api/workspace-backup/client-state"]],
  [no("the app itself, after a bot is made, brought in or given a key"), each(String.raw`
    POST /api/bots/([\w-]+)/helper-followup
    POST /api/bots/([\w-]+)/import-note
    POST /api/bots/([\w-]+)/intro`)],
  [no("the app, while the person types, dictates or sends"), each(String.raw`
    POST /api/bots/([\w-]+)/ui-input
    POST /api/tts/transcribe
    POST /api/voice/clean
    POST /api/voice/local/transcribe`)],
  [no("the app, when the person opens a run or the list of runs"), ["POST /api/routine-runs/seen-all", String.raw`POST /api/routine-runs/([\w-]+)/seen`]],
  [no("the updater on the server, not a person"), each(String.raw`
    GET /api/updates/busy
    POST /api/updates/busy`)],
  [no("another service's address, called by the server"), each(String.raw`
    ANY /api/opencode/run
    ANY /api/v1/key
    ANY /api/v1/models
    POST /api/command
    POST /api/opencode/models
    POST /api/repo/status`)],
  [no("the start of longer addresses, which are counted themselves"), each(String.raw`
    ANY /api/attachments/
    ANY /api/desktop-app/${"${string}"}
    ANY /api/logins/1password/
    GET /api/workspace-backup
    GET /api/workspace-backup/
    POST /api/workspace-backup/`)],
  [no("the server refuses this method, or answers it at the longer address beside it"), each(String.raw`
    DELETE /api/app-tokens/([a-z]{2,20})
    DELETE /api/app-tokens/([a-z]{2,20})/device
    DELETE /api/app-tokens/device/([a-f0-9]{32})
    DELETE /api/attachments
    DELETE /api/bots/([\w-]+)/library(?:/forget(?:/([\w-]+)(?:/(keep))?)?)?
    DELETE /api/bots/([\w-]+)/library(?:/held(?:/([\w-]+)(?:/(keep))?)?)?
    DELETE /api/bots/([\w-]+)/library(?:/notes(?:/([\w-]+)(?:/(keep))?)?)?
    DELETE /api/bots/([\w-]+)/library(?:/search(?:/([\w-]+)(?:/(keep))?)?)?
    DELETE /api/bots/([\w-]+)/library(?:/seen(?:/([\w-]+)(?:/(keep))?)?)?
    DELETE /api/bots/([\w-]+)/library(?:/undo(?:/([\w-]+)(?:/(keep))?)?)?
    DELETE /api/email/accounts
    DELETE /api/files
    DELETE /api/mcp/servers/([a-z][a-z0-9_-]{0,31})/sign-out(?:/([0-9a-f-]{36}))?
    DELETE /api/storage/bot-files
    GET /api/app-tokens
    PATCH /api/bots
    PATCH /api/bots/([\w-]+)/library(?:/forget(?:/([\w-]+)(?:/(keep))?)?)?
    PATCH /api/bots/([\w-]+)/library(?:/held(?:/([\w-]+)(?:/(keep))?)?)?
    PATCH /api/bots/([\w-]+)/library(?:/notes(?:/([\w-]+)(?:/(keep))?)?)?
    PATCH /api/bots/([\w-]+)/library(?:/search(?:/([\w-]+)(?:/(keep))?)?)?
    PATCH /api/bots/([\w-]+)/library(?:/seen(?:/([\w-]+)(?:/(keep))?)?)?
    PATCH /api/bots/([\w-]+)/library(?:/undo(?:/([\w-]+)(?:/(keep))?)?)?
    POST /api/app-tokens/accounts/([a-f0-9]{16})
    POST /api/app-tokens/device/([a-f0-9]{32})
    POST /api/attachments/([\w.-]+)
    POST /api/bots/([\w-]+)/browser/live
    POST /api/bots/([\w-]+)/computer/exec
    POST /api/bots/([\w-]+)/connector-cards/([\w-]+)/status
    POST /api/bots/([\w-]+)/library(?:/search(?:/([\w-]+)(?:/(keep))?)?)?
    POST /api/bots/([^/]+)/devices
    POST /api/connectors/account-choices
    POST /api/events
    POST /api/health
    POST /api/threads/([\w-]+)/commands/([\w-]+)/output
    POST /api/webhooks/([\w-]+)(?:/address)?
    POST /api/bots/([\w-]+)/browser/recent(?:/(\d{1,2}))?
    POST /api/devices/([\w-]+)
    POST /api/mobile/push
    POST /api/saved-secrets/([\w-]{1,128})
    POST /api/setup-import/bots
    POST /api/setup-import/grok
    POST /api/setup-import/notes
    POST /api/updates/digest
    POST /api/usage/traces
    POST /api/workspace-backup
    POST /api/workspace-backup/download/([\w-]+)`)],
);

export const OTHER_ANSWERS = answers(
  [no("a connected app telling of an event, at the secret address one routine gave it"), [String.raw`^/hooks/([0-9a-f]{64})$ in instant-events/receiver.ts`]],
  [action("webhook.test"), [String.raw`^/hooks/(wh_[A-Za-z0-9_-]+)(?:/([^/]+))?$ in webhook-ingress.ts`]],
  [no("the last step of a sign-in, in the browser page it opened"), each(`
    / in drivers/chatgpt-plan-auth.ts
    /auth/callback in drivers/chatgpt-plan-auth.ts
    /callback in drivers/claude-login-auth.ts
    /mcp-oauth/callback in index.ts`)],
  [no("other devices and services asking whether this server is there"), each(String.raw`
    /.well-known/ in index.ts
    /.well-known/tako/environment in index.ts
    ^/\.well-known/tako/domain-check/([a-f0-9]{64})$ in index.ts
    /health in webhook-ingress.ts`)],
  [no("part of a link being checked, not an address of this server"), each(`
    / in mobile/link.ts`)],
);
