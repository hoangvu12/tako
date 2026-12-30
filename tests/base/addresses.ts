export interface Address { method: string; path: string }

const listed = (lines: string): Address[] => lines.trim().split("\n").flatMap((line) => {
  const [path, ...methods] = line.trim().split(" ");
  return methods.map((method) => ({ method, path: path! }));
});

const AT_ONCE = 50;

export async function letsIn(server: string, caller: Record<string, string>, addresses: readonly Address[]): Promise<Record<string, unknown>> {
  const answers: Record<string, unknown> = {};
  const asks = async ({ method, path }: Address) => {
    const response = await fetch(server + path, { method, headers: { "content-type": "application/json", ...caller }, ...(method === "GET" ? {} : { body: "{}" }) });
    const isALiveView = response.headers.get("content-type") === "text/event-stream";
    const said = isALiveView ? await response.body!.cancel().then(() => "a live view") : await response.text();
    if (!/"error":"(?:unauthorized|forbidden): /.test(said)) answers[`${method} ${path}`] = response.ok ? said : response.status;
  };
  for (let next = 0; next < addresses.length; next += AT_ONCE) await Promise.all(addresses.slice(next, next + AT_ONCE).map(asks));
  return answers;
}

export const FOR_EVERYBODY = listed(`
  /api/health GET
  /api/auth/pair POST
  /api/pair POST
  /api/mobile/redeem POST
  /api/app-tokens/callback GET POST
  /api/connectors/sign-in-page/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx GET POST
`);

export const FOR_CHATS_ONLY = listed(`
  /api/attachments POST
  /api/attachments/xx GET DELETE
  /api/auth/logout POST
  /api/auth/session GET
  /api/auth/stream-ticket POST
  /api/boot GET
  /api/bots GET
  /api/bots/order PUT
  /api/bots/xx PATCH
  /api/bots/xx/active-branch POST
  /api/bots/xx/apps/xx/context POST
  /api/bots/xx/apps/xx/rpc POST
  /api/bots/xx/bot-jobs/xx/stop POST
  /api/bots/xx/browser/action POST
  /api/bots/xx/browser/download/xx GET
  /api/bots/xx/browser/live GET
  /api/bots/xx/browser/stream GET
  /api/bots/xx/browser/upload POST
  /api/bots/xx/cancel-tool POST
  /api/bots/xx/cards/xx PATCH
  /api/bots/xx/clear POST
  /api/bots/xx/connector-cards/xx/authorize POST
  /api/bots/xx/connector-cards/xx/dismiss POST
  /api/bots/xx/connector-cards/xx/resume POST
  /api/bots/xx/connector-cards/xx/status GET
  /api/bots/xx/helper-followup POST
  /api/bots/xx/import-note POST
  /api/bots/xx/interrupt POST
  /api/bots/xx/messages POST
  /api/bots/xx/messages/xx/edit POST
  /api/bots/xx/messages/xx/truncate POST
  /api/bots/xx/profile PATCH
  /api/bots/xx/queue/xx DELETE
  /api/bots/xx/queue/xx/steer POST
  /api/bots/xx/read POST
  /api/bots/xx/respond POST
  /api/bots/xx/secret-cards/xx/dismiss POST
  /api/bots/xx/secret-cards/xx/resume POST
  /api/bots/xx/secret-cards/xx/save POST
  /api/bots/xx/setup-request POST DELETE
  /api/bots/xx/sign-in-cards/xx/cancel POST
  /api/bots/xx/sign-in-cards/xx/done POST
  /api/bots/xx/sign-in-cards/xx/save-login GET POST
  /api/bots/xx/tasks POST
  /api/bots/xx/tasks/delete POST
  /api/bots/xx/tasks/xx POST PATCH DELETE
  /api/bots/xx/tasks/xx/title POST
  /api/bots/xx/ui-input POST
  /api/config GET
  /api/events GET
  /api/files POST
  /api/inbox GET
  /api/inbox/count GET
  /api/inbox/xx/done POST
  /api/inbox/xx/read POST
  /api/link-preview GET
  /api/link-preview/image/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GET
  /api/mobile/device GET
  /api/mobile/devices/xx DELETE
  /api/mobile/push PUT DELETE
  /api/needs-you GET
  /api/notifications GET
  /api/notifications/read-all POST
  /api/notifications/xx/read POST
  /api/presence/active POST
  /api/routine-runs/seen-all POST
  /api/routine-runs/xx/cancel POST
  /api/routine-runs/xx/seen POST
  /api/routines GET POST
  /api/routines/xx PATCH DELETE
  /api/routines/xx/run POST
  /api/seal-key GET
  /api/search GET
  /api/threads/xx/evidence GET
  /api/threads/xx/evidence.tar GET
  /api/threads/xx/evidence/aaaaaaaa/step-111111.jpg GET
  /api/threads/xx/export GET
  /api/threads/xx/job GET
  /api/threads/xx/messages GET
  /api/threads/xx/messages/xx/app GET
  /api/threads/xx/messages/xx/file GET POST
  /api/threads/xx/messages/xx/image GET
  /api/threads/xx/messages/xx/pull-request GET
  /api/threads/xx/messages/xx/reactions POST
  /api/threads/xx/messages/xx/tool GET
  /api/threads/xx/respond POST
  /api/threads/xx/undo POST
  /api/today GET
  /api/tts/prepare POST
  /api/tts/speak POST
  /api/tts/voices GET
  /api/updates/changelog GET
  /api/updates/check GET
  /api/voice/clean POST
  /api/voice/local GET
  /api/voice/local/prepare POST
  /api/voice/local/speak POST
  /api/voice/local/transcribe POST
  /api/webhooks GET
  /api/workspace/banner GET
`);

export const FOR_THE_OWNER = listed(`
  /api/app-tokens GET
  /api/app-tokens/aa GET POST DELETE
  /api/app-tokens/aa/device GET POST DELETE
  /api/app-tokens/accounts/aaaaaaaaaaaaaaaa GET POST DELETE
  /api/app-tokens/device/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GET POST DELETE
  /api/attachment-storage GET POST
  /api/attachments GET DELETE
  /api/attachments/ GET POST PUT PATCH DELETE
  /api/attachments/xx POST
  /api/auth/pairing GET POST
  /api/auth/pairing/xx DELETE
  /api/auth/sessions GET
  /api/auth/sessions/xx DELETE
  /api/bot-defaults GET
  /api/bot-presets GET
  /api/bot-presets/xx DELETE
  /api/bots POST PATCH
  /api/bots/xx GET DELETE
  /api/bots/xx/bot-jobs/xx/stop GET PUT PATCH DELETE
  /api/bots/xx/browser/action GET
  /api/bots/xx/browser/close GET POST
  /api/bots/xx/browser/live POST
  /api/bots/xx/browser/recent GET POST
  /api/bots/xx/browser/recent/11 GET POST
  /api/bots/xx/compact POST
  /api/bots/xx/computer GET
  /api/bots/xx/computer-use GET
  /api/bots/xx/computer-use/picture POST
  /api/bots/xx/computer/control GET POST
  /api/bots/xx/computer/exec POST
  /api/bots/xx/computer/join POST
  /api/bots/xx/computer/provision POST
  /api/bots/xx/computer/remove POST
  /api/bots/xx/computer/screenshot POST
  /api/bots/xx/computer/sleep POST
  /api/bots/xx/computer/viewer-close POST
  /api/bots/xx/connector-cards/xx/authorize GET
  /api/bots/xx/connector-cards/xx/dismiss GET
  /api/bots/xx/connector-cards/xx/resume GET
  /api/bots/xx/connector-cards/xx/status POST
  /api/bots/xx/designs GET PATCH DELETE
  /api/bots/xx/designs/files/xx GET
  /api/bots/xx/designs/pictures/xx GET PATCH DELETE
  /api/bots/xx/designs/xx GET PATCH DELETE
  /api/bots/xx/designs/xx/exports GET POST DELETE
  /api/bots/xx/designs/xx/exports/xx/file GET POST DELETE
  /api/bots/xx/device-threads GET POST
  /api/bots/xx/devices GET POST
  /api/bots/xx/documents GET POST PATCH DELETE
  /api/bots/xx/documents/d_aaaaaaaaaaaa/restore GET POST PATCH DELETE
  /api/bots/xx/history GET
  /api/bots/xx/history/rollback POST
  /api/bots/xx/intro POST
  /api/bots/xx/known-jobs GET DELETE
  /api/bots/xx/known-jobs/aa GET DELETE
  /api/bots/xx/library GET POST PATCH DELETE
  /api/bots/xx/library/facts/xx/keep GET POST PATCH DELETE
  /api/bots/xx/library/forget/xx/keep GET POST PATCH DELETE
  /api/bots/xx/library/held/xx/keep GET POST PATCH DELETE
  /api/bots/xx/library/notes/xx/keep GET POST PATCH DELETE
  /api/bots/xx/library/search/xx/keep GET POST PATCH DELETE
  /api/bots/xx/library/seen/xx/keep GET POST PATCH DELETE
  /api/bots/xx/library/undo/xx/keep GET POST PATCH DELETE
  /api/bots/xx/mcp-servers GET
  /api/bots/xx/messengers GET POST PUT DELETE
  /api/bots/xx/messengers/discord/allowed/xx GET POST PUT DELETE
  /api/bots/xx/messengers/telegram/allowed/xx GET POST PUT DELETE
  /api/bots/xx/model PATCH
  /api/bots/xx/overview GET
  /api/bots/xx/requests/aaaaaaaaaaaaaaaa GET POST
  /api/bots/xx/requests/aaaaaaaaaaaaaaaa/interrupt GET POST
  /api/bots/xx/requests/xx GET
  /api/bots/xx/requests/xx/interrupt POST
  /api/bots/xx/secret-cards/xx/provide POST
  /api/bots/xx/secret-cards/xx/provided POST
  /api/bots/xx/sent GET
  /api/bots/xx/sent/pin PUT
  /api/bots/xx/sign-in-cards/xx/cancel GET
  /api/bots/xx/sign-in-cards/xx/done GET
  /api/bots/xx/skill-template POST
  /api/bots/xx/skills GET POST
  /api/bots/xx/skills/aa GET PATCH DELETE
  /api/bots/xx/skills/aa/changes GET
  /api/bots/xx/skills/aa/file PUT
  /api/bots/xx/skills/aa/roll-back POST
  /api/bots/xx/soul GET
  /api/bots/xx/soul/apply-file POST
  /api/bots/xx/soul/discard-file POST
  /api/bots/xx/system-prompt GET
  /api/bots/xx/tasks/xx/device POST
  /api/bots/xx/tasks/xx/worktree POST
  /api/bots/xx/threads/follow-model POST
  /api/bots/xx/tool-budget GET
  /api/bots/xx/tracked-tasks/AA-11/finish POST
  /api/bots/xx/xx GET
  /api/browser-engine/install POST
  /api/browser-sites GET
  /api/browser-sites/sign-out POST
  /api/chat-backup POST
  /api/chat-backup/xx GET
  /api/check-in GET PATCH
  /api/check-in/tell-me POST DELETE
  /api/cli-candidates GET
  /api/cli-test POST
  /api/cloud-send GET
  /api/cloud-send/chats GET POST
  /api/cloud-send/chats/ GET POST
  /api/cloud-send/chats/attachment/ GET POST PUT PATCH DELETE
  /api/cloud-send/chats/attachment/aa.aa POST
  /api/cloud-send/chats/attachment/xx GET POST
  /api/cloud-send/chats/attachments POST
  /api/cloud-send/chats/ids GET
  /api/cloud-send/chats/rows GET
  /api/cloud-send/chats/settings POST
  /api/cloud-send/chats/verify POST
  /api/cloud-send/files GET POST
  /api/cloud-send/kind GET PUT
  /api/cloud-send/manifest GET
  /api/cloud-send/memory GET POST
  /api/command POST
  /api/computer-use/xx GET PUT
  /api/computers GET POST
  /api/computers/aaaaaaaaaaaa DELETE
  /api/computers/frames GET
  /api/computers/usage GET
  /api/computers/vps GET
  /api/computers/vps/xx/remove POST
  /api/computers/vps/xx/restart POST
  /api/config PUT PATCH
  /api/connector-sync GET
  /api/connector-sync/servers/aaa GET POST PUT DELETE
  /api/connector-sync/servers/aaa/definition GET POST PUT DELETE
  /api/connector-sync/servers/aaa/lend GET POST PUT DELETE
  /api/connector-sync/servers/aaa/lent GET POST PUT DELETE
  /api/connector-sync/servers/aaa/release GET POST PUT DELETE
  /api/connector-sync/servers/aaa/sign-in GET POST PUT DELETE
  /api/connector-sync/servers/aaa/sign-out GET POST PUT DELETE
  /api/connector-sync/servers/aaa/take GET POST PUT DELETE
  /api/connectors/aaa/account-choice PUT
  /api/connectors/account-choices GET POST
  /api/connectors/accounts GET
  /api/connectors/accounts/aaaaaaaaaaaaaaaa DELETE
  /api/connectors/apps GET
  /api/connectors/apps/xx/actions GET
  /api/connectors/apps/xx/key POST
  /api/connectors/apps/xx/sign-in POST
  /api/connectors/directory GET
  /api/connectors/sign-ins/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GET POST
  /api/connectors/tools GET
  /api/decisions GET
  /api/desktop-app/app-menu-entry PUT
  /api/desktop-app/app-update/download POST
  /api/desktop-app/app-update/restart POST
  /api/desktop-app/firewall/check POST
  /api/desktop-app/firewall/fix POST
  /api/desktop-app/island-and-dock PUT
  /api/desktop-app/keep-awake PUT
  /api/desktop-app/open-at-login PUT
  /api/desktop-app/phone-access/off POST
  /api/desktop-app/phone-access/on POST
  /api/desktop-app/phone-access/phone-may POST
  /api/desktop-app/phone-access/remove-phone POST
  /api/desktop-app/phone-access/state POST
  /api/desktop-app/phone-keep-awake PUT
  /api/desktop-app/point-shortcut PUT
  /api/desktop-app/shared-files/deletes POST
  /api/desktop-app/shared-files/outputs PUT
  /api/desktop-app/talk-shortcut PUT
  /api/desktop-app/workspaces/add POST
  /api/desktop-app/workspaces/color PUT
  /api/desktop-app/workspaces/list POST
  /api/desktop-app/workspaces/open POST
  /api/desktop-app/workspaces/recolor POST
  /api/desktop-app/workspaces/remove POST
  /api/desktop-viewer/transport GET POST
  /api/desktop-viewer/vps/xx GET POST
  /api/desktop-viewer/vps/xx/direct GET POST
  /api/desktop-viewer/vps/xx/websockify GET POST
  /api/device-moves/xx GET POST
  /api/device-moves/xx/plan GET POST
  /api/devices GET
  /api/devices/xx POST PATCH
  /api/email GET
  /api/email/accounts POST DELETE
  /api/email/accounts/xxx DELETE
  /api/engines GET
  /api/engines/xx/models GET
  /api/events POST
  /api/files GET DELETE
  /api/health POST
  /api/home GET PUT
  /api/home/plan GET
  /api/instances GET
  /api/instances/antigravity-accounts POST
  /api/instances/chatgpt-accounts POST
  /api/instances/claude-accounts POST
  /api/instances/hidden GET
  /api/instances/openai-compat POST
  /api/instances/refresh-models POST
  /api/instances/xx PATCH DELETE
  /api/instances/xx/auth/cancel POST
  /api/instances/xx/auth/complete POST
  /api/instances/xx/auth/sign-out POST
  /api/instances/xx/auth/start POST
  /api/instances/xx/auth/status GET
  /api/instances/xx/check POST
  /api/instances/xx/claude-update POST
  /api/instances/xx/icon PATCH
  /api/instances/xx/install GET POST
  /api/instances/xx/leftover-files GET POST
  /api/instances/xx/leftover-files/remove GET POST
  /api/instances/xx/refresh-models POST
  /api/instant-events GET PUT
  /api/internal/agents GET
  /api/internal/ai-keys POST
  /api/internal/app-settings POST
  /api/internal/assignment-control POST
  /api/internal/assignment-status GET
  /api/internal/attach-file POST
  /api/internal/blocked-steps/ask POST
  /api/internal/bot GET POST PUT PATCH DELETE
  /api/internal/bot-deletion-requests POST
  /api/internal/bot-skills GET POST PUT PATCH DELETE
  /api/internal/browser/mcp POST
  /api/internal/check-in/hand-in GET POST PUT PATCH DELETE
  /api/internal/check-in/list GET POST PUT PATCH DELETE
  /api/internal/check-in/message POST
  /api/internal/check-in/read GET POST PUT PATCH DELETE
  /api/internal/checklist POST
  /api/internal/computer/choice GET POST
  /api/internal/computer/mcp POST
  /api/internal/computer/select GET POST
  /api/internal/connectors/mcp POST
  /api/internal/coordinate-bots POST
  /api/internal/create-bot POST
  /api/internal/designs POST
  /api/internal/devices GET
  /api/internal/document-text POST
  /api/internal/documents POST
  /api/internal/email/mcp GET POST PUT PATCH DELETE
  /api/internal/engine-limits GET
  /api/internal/engines GET
  /api/internal/fill-login POST
  /api/internal/hook POST
  /api/internal/jobs POST
  /api/internal/jobs/notify GET POST PUT PATCH DELETE
  /api/internal/mcp-servers GET POST
  /api/internal/memory POST
  /api/internal/memory/recall GET POST
  /api/internal/messengers GET POST PUT PATCH DELETE
  /api/internal/model-requests GET POST
  /api/internal/notifications GET POST
  /api/internal/notifications/read GET POST
  /api/internal/options-card POST
  /api/internal/own-tool-step GET POST PUT PATCH DELETE
  /api/internal/people/message POST
  /api/internal/proactive POST
  /api/internal/profile-requests GET POST
  /api/internal/purchase/confirm POST
  /api/internal/react POST
  /api/internal/read-file GET
  /api/internal/remote-threads GET POST
  /api/internal/request-credential POST
  /api/internal/request-sign-in POST
  /api/internal/research/web-search-many POST
  /api/internal/retry-thread POST
  /api/internal/run-command POST
  /api/internal/secret-run POST
  /api/internal/send-message POST
  /api/internal/session-read GET
  /api/internal/session-search GET POST
  /api/internal/skills GET POST
  /api/internal/skills/read GET POST
  /api/internal/skills/stage POST
  /api/internal/submit-output POST
  /api/internal/tako-action GET POST PUT PATCH DELETE
  /api/internal/tako-manage GET POST PUT PATCH DELETE
  /api/internal/tako-script POST
  /api/internal/team-library GET POST
  /api/internal/team-setup-catalog GET POST
  /api/internal/team-setup-requests POST
  /api/internal/thread-messages GET POST
  /api/internal/threads GET POST
  /api/internal/threads/xx/close GET POST PUT PATCH DELETE
  /api/internal/tool-output POST
  /api/internal/tool-timing POST
  /api/internal/tracked-tasks GET POST
  /api/internal/trigger-requests GET POST
  /api/internal/trigger-usage GET
  /api/internal/triggers GET POST
  /api/internal/use-secret POST
  /api/internal/vault/contact POST
  /api/internal/vm-exec POST
  /api/internal/voice-note POST
  /api/internal/waits GET POST
  /api/internal/waits/all GET
  /api/internal/waits/cancel POST
  /api/internal/worker-threads GET POST
  /api/kept-values GET
  /api/kept-values/xx POST DELETE
  /api/kept-values/xx/use POST DELETE
  /api/keys/test POST
  /api/limit-resets GET
  /api/limit-resets/after-reset POST
  /api/limit-resets/continue POST
  /api/link-preview POST PUT PATCH DELETE
  /api/local-computer/interrupt POST
  /api/logins GET POST
  /api/logins/ POST PATCH DELETE
  /api/logins/1password POST DELETE
  /api/logins/1password/ GET POST PUT PATCH DELETE
  /api/logins/1password/refresh POST
  /api/logins/1password/vaults/xx PATCH
  /api/main-bot GET PUT
  /api/mcp/servers GET POST
  /api/mcp/servers/aaa PUT PATCH DELETE
  /api/mcp/servers/aaa/sign-in GET POST DELETE
  /api/mcp/servers/aaa/sign-in/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GET POST DELETE
  /api/mcp/servers/aaa/sign-out GET POST DELETE
  /api/mcp/servers/aaa/sign-out/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GET POST DELETE
  /api/mcp/servers/aaa/test POST
  /api/mcp/servers/import POST
  /api/mobile/activity PUT DELETE
  /api/mobile/activity-start PUT DELETE
  /api/mobile/desktop PUT
  /api/mobile/device POST
  /api/mobile/devices GET
  /api/mobile/pairing POST
  /api/mobile/presence PUT
  /api/mobile/push GET POST
  /api/mobile/push/test POST
  /api/mobile/routes GET
  /api/model-providers GET
  /api/model-providers/connect POST
  /api/model-providers/models POST
  /api/model-providers/search GET
  /api/notifications/xx/read GET PUT PATCH DELETE
  /api/opencode/models POST
  /api/opencode/run GET POST PUT PATCH DELETE
  /api/permission-rules POST PATCH
  /api/plan-usage GET
  /api/proactive/stop POST
  /api/projects GET POST
  /api/projects/look GET
  /api/projects/xx PATCH DELETE
  /api/repo/status POST
  /api/routines/wake GET POST
  /api/routines/xx/event-choices GET
  /api/routines/xx/forecast GET
  /api/saved-secrets GET POST
  /api/saved-secrets/xx POST DELETE
  /api/screens/xx/open GET POST
  /api/screens/xx/sharing GET POST
  /api/screens/xx/still GET POST
  /api/screens/xx/stop GET POST
  /api/screens/xx/watch GET POST
  /api/session GET POST
  /api/settings-sync/ui GET PUT
  /api/settings/custom-domain GET POST DELETE
  /api/setup-import GET POST
  /api/setup-import/bots GET POST
  /api/setup-import/channels GET POST
  /api/setup-import/grok GET POST
  /api/setup-import/notes GET POST
  /api/sidebar-sections GET POST PUT PATCH DELETE
  /api/start-fresh POST
  /api/storage GET
  /api/storage/bot-files GET DELETE
  /api/storage/bot-files/xx/xx GET POST PUT PATCH DELETE
  /api/storage/clean POST
  /api/sync/changes GET POST
  /api/team-library/github POST
  /api/team-library/grok POST
  /api/teams/export POST
  /api/teams/import POST
  /api/teams/scout GET
  /api/teams/scout/directory GET
  /api/testing/internal-capability POST
  /api/threads/xx/call-voice GET POST DELETE
  /api/threads/xx/card-rule POST
  /api/threads/xx/commands/xx/output GET POST
  /api/threads/xx/commands/xx/stop GET POST
  /api/threads/xx/evidence POST PUT PATCH DELETE
  /api/threads/xx/evidence.tar POST PUT PATCH DELETE
  /api/threads/xx/evidence/aaaaaaaa/step-111111.jpg POST PUT PATCH DELETE
  /api/threads/xx/job-offers/xx/xx/skip POST
  /api/threads/xx/job-offers/xx/xx/start POST
  /api/threads/xx/messages/xx/app POST
  /api/threads/xx/messages/xx/forward POST
  /api/threads/xx/own-voice/xx/record-again POST
  /api/threads/xx/own-voice/xx/use POST
  /api/threads/xx/reference-files GET
  /api/threads/xx/voice-sample GET POST PUT PATCH DELETE
  /api/time-zone PUT
  /api/to-do GET POST
  /api/to-do/archive GET
  /api/to-do/xx PATCH DELETE
  /api/tracked-tasks GET
  /api/transcripts GET
  /api/tts/transcribe POST
  /api/tts/voices/add POST
  /api/updates/busy GET POST
  /api/updates/digest GET POST
  /api/updates/digest/seen GET POST
  /api/usage GET
  /api/usage/allowance GET PUT
  /api/usage/allowance/auto PUT
  /api/usage/allowance/dismiss POST
  /api/usage/allowance/notice GET
  /api/usage/allowance/notice/seen POST
  /api/usage/allowance/saver POST
  /api/usage/allowance/top-up POST
  /api/usage/battery GET
  /api/usage/caps PUT
  /api/usage/daily GET
  /api/usage/traces GET POST
  /api/usage/traces/xx GET
  /api/usagexcsv GET
  /api/v1/key GET POST PUT PATCH DELETE
  /api/v1/models GET POST PUT PATCH DELETE
  /api/vault-copy/export POST
  /api/vault/contacts GET POST PUT DELETE
  /api/vault/contacts/ GET POST PUT DELETE
  /api/vault/contacts/xx PUT DELETE
  /api/version GET POST PUT PATCH DELETE
  /api/voice/call GET
  /api/voice/call/end POST
  /api/voice/call/start POST
  /api/voice/call/xx/sound GET
  /api/voice/call/xx/words GET
  /api/voice/device-revoked POST
  /api/voice/dictation GET
  /api/voice/elevenlabs/agent GET PUT DELETE
  /api/voice/elevenlabs/agents GET
  /api/voice/elevenlabs/tako-agent DELETE
  /api/voice/local DELETE
  /api/voice/local/cancel POST
  /api/voice/local/runs-on PUT
  /api/voice/own GET
  /api/voice/own/works POST
  /api/voice/own/works/from-chat POST
  /api/voice/own/works/xx GET DELETE
  /api/voice/own/works/xx/again POST
  /api/voice/own/works/xx/dictation POST
  /api/voice/own/works/xx/make POST
  /api/voice/own/works/xx/recording PUT
  /api/voice/own/works/xx/sound GET
  /api/voice/own/works/xx/words POST
  /api/voice/own/xx PATCH DELETE
  /api/voice/own/xx/again POST
  /api/voice/own/xx/show POST
  /api/voice/own/xx/work GET
  /api/voice/parts GET
  /api/voice/presets GET POST
  /api/voice/presets/in-use PUT
  /api/voice/presets/in-use/voices GET
  /api/voice/presets/xx PATCH DELETE
  /api/voice/samples POST
  /api/voice/services GET
  /api/voice/services/xx/check POST
  /api/voice/services/xx/models/xx GET
  /api/voice/services/xx/voices GET
  /api/voice/settings PATCH
  /api/waits GET
  /api/waits/xx/cancel GET POST PUT PATCH DELETE
  /api/web-panels/framing GET
  /api/webhooks POST
  /api/webhooks/xx GET POST PATCH DELETE
  /api/webhooks/xx/address GET POST PUT PATCH DELETE
  /api/webhooks/xx/rotate GET POST PATCH DELETE
  /api/webhooks/xx/signing GET POST PATCH DELETE
  /api/webhooks/xx/test GET POST PATCH DELETE
  /api/workspace-backup GET POST
  /api/workspace-backup/ GET POST
  /api/workspace-backup/client-state POST
  /api/workspace-backup/download/xx GET POST
  /api/workspace-backup/export POST
  /api/workspace-backup/preview POST
  /api/workspace-backup/restore POST
  /api/workspace-backup/status GET
  /api/workspace-backup/upload POST
  /api/workspace/banner PUT DELETE
`);
