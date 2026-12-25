import { UPLOAD_THREAD_PARAM } from "../../../packages/shared/device-link.ts";
import type { AnswerName } from "./answers.ts";
import { EXPORTS_CHOSEN_BOTS, KEEPS_DESIGNS } from "./serve.ts";

export type Subject = "bot" | "thread" | "routine" | "run" | "wait" | "webhook";
export interface Named { subject: Subject; in: "path" | "query" | "body"; field: string; onlyWhenBody?: { field: string; is: string } }

export type MergedAnswer = AnswerName | RoutesAnswer;
export interface NeededThere { feature: string; olderOnes: string }

export type RoutePolicy =
  | { to: "owner"; by: readonly Named[]; mustShareHolderWith?: readonly Named[]; otherwise?: AnswerName; onDeviceDecides?: true; whenNotFound?: NeededThere }
  | { to: "several"; answer: MergedAnswer; names?: readonly Named[]; needs?: NeededThere & { whenBodyHas: string } }
  | { to: "home-for-bots-elsewhere" };
type RoutesAnswer = "automations" | "seen-all" | "chat" | "transcripts" | "inbox" | "inbox-line" | "notifications" | "notification" | "read-all" | "needs-you" | "order" | "attachment" | "tracked-tasks";

const named = (where: Named["in"]) => (subject: Subject, field: string, onlyWhenBody?: Named["onlyWhenBody"]): Named => ({ subject, in: where, field, ...(onlyWhenBody ? { onlyWhenBody } : {}) });
const path = named("path");
const body = named("body");
const query = named("query");
const several = (answer: MergedAnswer, ...names: Named[]): RoutePolicy => ({ to: "several", answer, names });
const owner = (...by: Named[]): RoutePolicy => ({ to: "owner", by });
const routine = path("routine", "id");
const webhook = path("webhook", "id");
const designs: RoutePolicy = { to: "owner", by: [path("bot", "id")], whenNotFound: { feature: KEEPS_DESIGNS, olderOnes: "has no Designs. Update it there, then open them again." } };

export const FIRST_MATCHING_POLICY: ReadonlyArray<readonly [route: string, policy: RoutePolicy]> = [
  ["GET /api/bots", several("chat")],
  ["PUT /api/bots/order", several("order")],
  ["* /api/bots/:id", owner(path("bot", "id"))],
  ["* /api/bots/:id/designs", designs],
  ["* /api/bots/:id/designs/*", designs],
  ["* /api/bots/:id/*", owner(path("bot", "id"))],
  ["* /api/threads/:id/*", owner(path("thread", "id"))],
  ["GET /api/transcripts", several("transcripts")],
  ["GET /api/search", { to: "owner", by: [query("thread", "threadId")], otherwise: "search" }],
  ["* /api/attachments", several("attachment", query("thread", UPLOAD_THREAD_PARAM))],
  ["* /api/attachments/:name", several("attachment", query("thread", UPLOAD_THREAD_PARAM))],
  ["* /api/files", several("attachment", query("thread", UPLOAD_THREAD_PARAM))],
  ["GET /api/inbox", several("inbox")],
  ["GET /api/inbox/count", several("inbox")],
  ["POST /api/inbox/:id/read", several("inbox-line")],
  ["POST /api/inbox/:id/done", several("inbox-line")],
  ["GET /api/notifications", several("notifications")],
  ["POST /api/notifications/read-all", several("read-all")],
  ["* /api/notifications/:id/read", several("notification")],
  ["GET /api/needs-you", several("needs-you")],
  ["GET /api/today", several("needs-you")],
  ["GET /api/tracked-tasks", several("tracked-tasks")],
  ["POST /api/presence/active", several("presence")],

  ["GET /api/routines", several("automations")],
  ["POST /api/routines", owner(body("bot", "botId"))],
  ["PATCH /api/routines/:id", { to: "owner", by: [routine], mustShareHolderWith: [body("bot", "botId")] }],
  ["DELETE /api/routines/:id", owner(routine)],
  ["POST /api/routines/:id/run", owner(routine)],
  ["GET /api/routines/:id/forecast", owner(routine)],
  ["GET /api/routines/:id/event-choices", owner(routine)],
  ["POST /api/routine-runs/seen-all", several("seen-all")],
  ["POST /api/routine-runs/:id/cancel", owner(path("run", "id"))],
  ["* /api/routine-runs/:id/seen", owner(path("run", "id"))],
  ["GET /api/waits", several("automations")],
  ["* /api/waits/:id/cancel", owner(path("wait", "id"))],
  ["GET /api/webhooks", several("automations")],
  ["POST /api/webhooks", owner(body("routine", "routineId"), body("bot", "botId"))],
  ["PATCH /api/webhooks/:id", { to: "owner", by: [webhook], mustShareHolderWith: [body("bot", "botId")] }],
  ["* /api/webhooks/:id", owner(webhook)],
  ["* /api/webhooks/:id/*", owner(webhook)],
  ["POST /api/limit-resets/continue", owner(body("thread", "threadId"), body("bot", "botId"))],
  ["POST /api/limit-resets/after-reset", owner(body("routine", "routineId"))],
  ["POST /api/proactive/stop", owner(body("thread", "threadId"))],
  ["POST /api/offers/answer", owner(body("thread", "threadId"))],
  ["POST /api/watch/suggestion", owner(body("thread", "threadId"))],

  ["POST /api/chat-backup", owner(body("thread", "threadId"), body("bot", "botId"))],
  ["GET /api/chat-backup/:id", owner(query("thread", "threadId"))],

  ["GET /api/connectors/account-choices", several("account-choices")],
  ["PUT /api/connectors/:slug/account-choice", several("account-choice", body("bot", "botId"))],
  ["POST /api/mcp/servers", owner(body("bot", "bot"))],
  ["GET /api/browser-sites", owner(query("bot", "bot"))],
  ["POST /api/browser-sites/sign-out", owner(body("bot", "bot"))],
  ["GET /api/device-moves/:botId/plan", owner(path("bot", "botId"))],
  ["GET /api/device-moves/:botId", several("device-move")],
  ["POST /api/device-moves/:botId", several("device-move", path("bot", "botId"))],
  ["POST /api/sidebar-sections", several("sections", body("bot", "botIds"))],
  ["PUT /api/sidebar-sections", several("sections", body("bot", "addBotIds"), body("bot", "removeBotIds"))],
  ["POST /api/teams/export", { to: "several", answer: "team-export", names: [body("bot", "botIds")], needs: { feature: EXPORTS_CHOSEN_BOTS, whenBodyHas: "botIds", olderOnes: "can only export all of its bots. Update it, then export again." } }],

  ["GET /api/usage", several("usage")],
  ["GET /api/usage.csv", several("usage-csv")],
  ["GET /api/usage/battery", several("battery")],
  ["GET /api/usage/daily", several("daily")],
  ["GET /api/usage/traces", several("traces")],
  ["GET /api/usage/traces/:id", several("trace")],
  ["PUT /api/usage/caps", owner(body("bot", "id", { field: "kind", is: "bot" }), body("routine", "id", { field: "kind", is: "routine" }))],
  ["GET /api/storage/bot-files", several("bot-files")],
  ["* /api/storage/bot-files/:bot/:thread", { to: "owner", by: [path("thread", "thread"), path("bot", "bot")], onDeviceDecides: true }],

  ["GET /api/computers/vps", several("bot-desktops")],
  ["POST /api/computers/vps/:name/*", several("bot-desktop")],

  ["POST /api/saved-secrets", { to: "home-for-bots-elsewhere" }],
  ["POST /api/logins", { to: "home-for-bots-elsewhere" }],
  ["PATCH /api/logins/:id", { to: "home-for-bots-elsewhere" }],
  ["PATCH /api/logins/1password/vaults/:vaultId", { to: "home-for-bots-elsewhere" }],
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
