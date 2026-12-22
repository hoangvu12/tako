import type { AnswerName } from "./answers.ts";

export type Subject = "bot" | "room" | "thread" | "routine" | "run" | "wait" | "webhook";
export interface Named { subject: Subject; in: "path" | "query" | "body"; field: string; onlyWhenBody?: { field: string; is: string } }

export type RoutePolicy =
  | { to: "owner"; by: readonly Named[]; mustShareHolderWith?: readonly Named[]; otherwise?: AnswerName }
  | { to: "several"; answer: AnswerName | RoutesAnswer }
  | { to: "home-for-bots-elsewhere" };
type RoutesAnswer = "automations" | "seen-all" | "chat" | "transcripts" | "inbox" | "inbox-line" | "notifications" | "notification" | "read-all" | "needs-you" | "order" | "attachment";

const named = (where: Named["in"]) => (subject: Subject, field: string, onlyWhenBody?: Named["onlyWhenBody"]): Named => ({ subject, in: where, field, ...(onlyWhenBody ? { onlyWhenBody } : {}) });
const path = named("path");
const body = named("body");
const query = named("query");
const several = (answer: Extract<RoutePolicy, { to: "several" }>["answer"]): RoutePolicy => ({ to: "several", answer });
const owner = (...by: Named[]): RoutePolicy => ({ to: "owner", by });
const routine = path("routine", "id");
const webhook = path("webhook", "id");
const TARGET = [body("room", "groupId"), body("bot", "botId")];

export const FIRST_MATCHING_POLICY: ReadonlyArray<readonly [route: string, policy: RoutePolicy]> = [
  ["GET /api/bots", several("chat")],
  ["PUT /api/bots/order", several("order")],
  ["* /api/bots/:id", owner(path("bot", "id"))],
  ["* /api/bots/:id/*", owner(path("bot", "id"))],
  ["* /api/groups/:id", owner(path("room", "id"))],
  ["* /api/groups/:id/*", owner(path("room", "id"))],
  ["* /api/threads/:id/*", owner(path("thread", "id"))],
  ["GET /api/transcripts", several("transcripts")],
  ["GET /api/search", { to: "owner", by: [query("thread", "threadId")], otherwise: "search" }],
  ["* /api/attachments", several("attachment")],
  ["* /api/attachments/:name", several("attachment")],
  ["* /api/files", several("attachment")],
  ["GET /api/inbox", several("inbox")],
  ["GET /api/inbox/count", several("inbox")],
  ["POST /api/inbox/:id/read", several("inbox-line")],
  ["POST /api/inbox/:id/done", several("inbox-line")],
  ["GET /api/notifications", several("notifications")],
  ["POST /api/notifications/read-all", several("read-all")],
  ["POST /api/notifications/:id/read", several("notification")],
  ["GET /api/needs-you", several("needs-you")],
  ["GET /api/today", several("needs-you")],
  ["POST /api/presence/active", several("presence")],

  ["GET /api/routines", several("automations")],
  ["POST /api/routines", owner(...TARGET)],
  ["PATCH /api/routines/:id", { to: "owner", by: [routine], mustShareHolderWith: TARGET }],
  ["DELETE /api/routines/:id", owner(routine)],
  ["POST /api/routines/:id/run", owner(routine)],
  ["GET /api/routines/:id/forecast", owner(routine)],
  ["POST /api/routine-runs/seen-all", several("seen-all")],
  ["POST /api/routine-runs/:id/cancel", owner(path("run", "id"))],
  ["POST /api/routine-runs/:id/seen", owner(path("run", "id"))],
  ["GET /api/waits", several("automations")],
  ["POST /api/waits/:id/cancel", owner(path("wait", "id"))],
  ["GET /api/webhooks", several("automations")],
  ["POST /api/webhooks", owner(body("routine", "routineId"), ...TARGET)],
  ["PATCH /api/webhooks/:id", { to: "owner", by: [webhook], mustShareHolderWith: TARGET }],
  ["* /api/webhooks/:id", owner(webhook)],
  ["* /api/webhooks/:id/*", owner(webhook)],
  ["POST /api/limit-resets/continue", owner(body("thread", "threadId"), body("bot", "botId"))],
  ["POST /api/limit-resets/after-reset", owner(body("routine", "routineId"))],
  ["POST /api/proactive/stop", owner(body("thread", "threadId"))],
  ["POST /api/offers/answer", owner(body("thread", "threadId"))],
  ["POST /api/helpers/suggestion/not-now", owner(body("thread", "threadId"))],
  ["POST /api/watch/suggestion", owner(body("thread", "threadId"))],

  ["GET /api/connectors/account-choices", several("account-choices")],
  ["PUT /api/connectors/:slug/account-choice", several("account-choice")],
  ["GET /api/browser-sites", owner(query("bot", "bot"))],
  ["POST /api/browser-sites/sign-out", owner(body("bot", "bot"))],
  ["* /api/device-moves/:botId", several("device-move")],
  ["GET /api/device-moves/:botId/plan", owner(path("bot", "botId"))],
  ["POST /api/sidebar-sections", several("sections")],
  ["PUT /api/sidebar-sections", several("sections")],
  ["POST /api/teams/export", several("team-export")],

  ["GET /api/usage", several("usage")],
  ["GET /api/usage.csv", several("usage-csv")],
  ["GET /api/usage/battery", several("battery")],
  ["GET /api/usage/daily", several("daily")],
  ["GET /api/usage/traces", several("traces")],
  ["GET /api/usage/traces/:id", several("trace")],
  ["PUT /api/usage/caps", owner(body("bot", "id", { field: "kind", is: "bot" }), body("routine", "id", { field: "kind", is: "routine" }))],
  ["GET /api/storage/bot-files", several("bot-files")],
  ["DELETE /api/storage/bot-files/:bot/:thread", owner(path("thread", "thread"), path("bot", "bot"))],

  ["POST /api/saved-secrets", { to: "home-for-bots-elsewhere" }],
  ["POST /api/logins", { to: "home-for-bots-elsewhere" }],
  ["PATCH /api/logins/:id", { to: "home-for-bots-elsewhere" }],
  ["PATCH /api/logins/1password/vaults/:vaultId", { to: "home-for-bots-elsewhere" }],
];

export const HERE_ONLY: readonly ({ route: string; because: string; whyNamedIdsStayHere?: string } | { prefix: string; because: string; whyNamedIdsStayHere?: string })[] = [
  { route: "/api/boot", because: "it reads the other routes, which each have a policy" },
  { route: "/api/events", because: "other devices' frames are relayed into it" },
  { route: "/api/groups", because: "a new room is made here", whyNamedIdsStayHere: "a room with bots from two devices can't be made yet" },
  { prefix: "/api/live/", because: "the call uses this device's microphone", whyNamedIdsStayHere: "a call to a bot on another device can't be made yet" },
  { route: "/api/routines/wake", because: "whether this device may sleep" },
  { route: "/api/limit-resets", because: "this device's engine accounts" },
  { prefix: "/api/usage/allowance", because: "the weekly allowance is kept per device" },
  { route: "/api/team-map", because: "this device's own history, which no screen shows" },
  { prefix: "/api/admin-activity", because: "this device's own log" },
  { prefix: "/api/decisions", because: "this device's own log" },
  { route: "/api/storage", because: "this device's disk" },
  { route: "/api/storage/clean", because: "this device's disk" },
  { prefix: "/api/attachment-storage", because: "this device's disk" },
  { prefix: "/api/computers", because: "the list is shared by its own module, frames and use are this device's" },
  { prefix: "/api/computer/egress", because: "this device's connection" },
  { prefix: "/api/team-computers", because: "computers this device runs" },
  { prefix: "/api/local-computer", because: "this device's computer" },
  { route: "/api/(?:bots/[\\w-]+/)?local-computer", because: "a bot's is routed with the bot, the rest is this device's" },
  { prefix: "/api/desktop-viewer/", because: "a stream this device opened" },
  { prefix: "/api/browser-engine/", because: "this device's browser" },
  { prefix: "/api/devices", because: "each device lists the others itself" },
  { prefix: "/api/engines", because: "this device's engines" },
  { prefix: "/api/instances", because: "this device's engines" },
  { prefix: "/api/cli-", because: "this device's engines" },
  { route: "/api/plan-usage", because: "this device's engine accounts" },
  { prefix: "/api/model-providers", because: "this device's engines" },
  { prefix: "/api/keys/", because: "tries a key from here" },
  { prefix: "/api/decider/", because: "this device's settings" },
  { route: "/api/config", because: "this device's settings" },
  { route: "/api/app-settings", because: "read from and saved on Home by its own module" },
  { prefix: "/api/settings", because: "carries settings between places" },
  { route: "/api/home", because: "which device is Home" },
  { prefix: "/api/places/", because: "other places this app is linked to" },
  { prefix: "/api/logins", because: "read from Home by the vault" },
  { prefix: "/api/saved-secrets", because: "read from Home by the vault" },
  { prefix: "/api/vault/", because: "read from Home by the vault" },
  { route: "/api/vault-copy/export", because: "a copy sealed for another place", whyNamedIdsStayHere: "it copies the vault's items, not a bot" },
  { route: "/api/seal-key", because: "the key this device opens" },
  { prefix: "/api/connectors", because: "the app accounts set up here" },
  { prefix: "/api/connector-sync", because: "sign-ins lent between places" },
  { prefix: "/api/app-tokens", because: "the app accounts set up here" },
  { prefix: "/api/mcp/servers", because: "tool servers run on their own device" },
  { prefix: "/api/email", because: "mail accounts set up here" },
  { prefix: "/api/skills-library", because: "this device's skill files" },
  { prefix: "/api/bot-presets", because: "this device's saved setups" },
  { prefix: "/api/bot-defaults", because: "this device's settings for new bots" },
  { prefix: "/api/profile/", because: "this device's notes about the person" },
  { prefix: "/api/setup-import", because: "reads files on this device", whyNamedIdsStayHere: "the setup it reads is on this device's disk, so only a bot here can take it" },
  { prefix: "/api/teams/", because: "makes new bots here, or reads a folder here", whyNamedIdsStayHere: "the bot or room it names is in the setup being added" },
  { prefix: "/api/team-library/", because: "public setups from the internet" },
  { prefix: "/api/team/", because: "a Team Cloud's people, which has no linked devices" },
  { prefix: "/api/team-move-in", because: "a bot arriving from another place" },
  { prefix: "/api/cloud", because: "a dusk cloud's own jobs, and moving to one", whyNamedIdsStayHere: "the bot is being sent from this device" },
  { prefix: "/api/move/", because: "a move this device is part of" },
  { prefix: "/api/sync/", because: "this device's shared folders" },
  { prefix: "/api/workspace", because: "this device's data" },
  { route: "/api/start-fresh", because: "this device's data" },
  { prefix: "/api/tts/", because: "speech is made and heard here", whyNamedIdsStayHere: "the bot only picks the voice" },
  { prefix: "/api/voice/", because: "this device's microphone and speaker" },
  { prefix: "/api/updates/", because: "this device's app" },
  { prefix: "/api/desktop-app/", because: "this device's app" },
  { prefix: "/api/phones", because: "phones linked to this device" },
  { prefix: "/api/mobile/", because: "phones linked to this device" },
  { prefix: "/api/mac", because: "the Mac app's own jobs" },
  { prefix: "/api/auth/", because: "who is signed in to this device" },
  { route: "/api/pair", because: "who is signed in to this device" },
  { route: "/api/session", because: "who is signed in to this device" },
  { route: "/api/me", because: "a Team Cloud person's own profile" },
  { route: "/api/time-zone", because: "the clock this device uses" },
  { route: "/api/health", because: "this device's server" },
  { route: "/api/version", because: "this device's server" },
  { route: "/api/stop-line", because: "it only reads the words sent to it" },
  { prefix: "/api/link-preview", because: "fetched for this app" },
  { route: "/api/site-icon", because: "fetched for this app" },
  { prefix: "/api/web-panels/", because: "fetched for this app" },
  { prefix: "/api/page-files/", because: "a page published from this device" },
  { prefix: "/api/internal/", because: "a bot's own tools" },
  { prefix: "/api/testing/", because: "exists only in tests" },
  { prefix: "/api/v1/", because: "an outside service's API, called by the server" },
  { prefix: "/api/opencode/", because: "an outside service's API, called by the server" },
  { route: "/api/repo/status", because: "an outside service's API, called by the server" },
  { route: "/api/command", because: "an outside service's API, called by the server" },
];

const compiled = FIRST_MATCHING_POLICY.map(([route, policy]) => {
  const [method, pattern] = route.split(" ") as [string, string];
  return { method, matches: new RegExp(`^${pattern.replace(/\./g, "\\.").replace(/\*$/, ".+").replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), policy };
});

export function policyFor(method: string, asked: string): { policy: RoutePolicy; params: Record<string, string> } | null {
  for (const one of compiled) {
    const match = one.method === method || one.method === "*" ? one.matches.exec(asked) : null;
    if (match) return { policy: one.policy, params: match.groups ?? {} };
  }
  return null;
}
