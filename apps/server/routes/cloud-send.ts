import { botAvatarUrlSchema } from "../../../packages/shared/bot-avatar.ts";
import { readAttachment } from "../attachments.ts";
import { moveFilesRoute } from "../cloud-send-files.ts";
import { automatedBot, moveBotParts, moveItems, moveKindsRoute, type MoveKindsDeps } from "../cloud-send-kinds.ts";
import { cloudSendManifest } from "../cloud-send-manifest.ts";
import { libraryRows, memoryFiles, moveMemoryRoute, type MoveMemoryDeps } from "../cloud-send-memory.ts";
import { botScope } from "../memory-library.ts";
import { cloudSendSummary, partHash, type CloudSendSources } from "../cloud-send.ts";
import { cloudSendChatsRoute, type CloudSendChatsDeps } from "../cloud-send-chats.ts";
import { threadHeads, threadsWithPersonMessage } from "../message-db.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface CloudSendRouteDeps extends Pick<CloudSendSources, "appVersion" | "bots" | "skills"> {
  messagesTail(threadId: string, limit: number): { messages: ReadonlyArray<{ role: string; text?: string }>; hasMore: boolean };
  chats?: CloudSendChatsDeps;
  /** What only a move carries: automations, skill extras and bot fields, memory, and bot files. */
  move?: MoveKindsDeps & Omit<MoveMemoryDeps, "bot" | "owner">;
  /** A team's server: nothing of one person's computer moves in, and every send or move route answers this but to a
   * sign-in that moves one bot in (`scope`). */
  refusal?: string;
  /** The one bot a request's sign-in moves into this team, which every read here is kept to; null for any other. */
  scope?(auth: RequestAuth): string | null;
}

export function createCloudSendRoutes(deps: CloudSendRouteDeps): RouteHandler {
  const sources: CloudSendSources = {
    appVersion: deps.appVersion,
    bots: deps.bots,
    greetingOnly: (threadId, name) => {
      const tail = deps.messagesTail(threadId, 2);
      return !tail.hasMore && tail.messages.length === 1 && tail.messages[0]!.role === "bot" && Boolean(tail.messages[0]!.text?.includes(name));
    },
    automated: (botId) => Boolean(deps.move && automatedBot(deps.move, botId)),
    remembers: (botId) => memoryFiles(botId).length > 0 || libraryRows(botScope(botId)).length > 0,
    talked: (bot) => threadsWithPersonMessage([...new Set([bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)])]).size > 0,
    skills: deps.skills,
    picture: (avatarUrl) => botAvatarUrlSchema.safeParse(avatarUrl).success ? readAttachment(avatarUrl.slice("/api/attachments/".length))?.bytes ?? null : null,
    ...(deps.move ? { move: { items: (bots: ReadonlySet<string>, only?: BotRecord) => moveItems(deps.move!, bots, only), botParts: (bot: BotRecord) => moveBotParts(bot, partHash) } } : {}),
  };
  const move = deps.move;
  return async (ctx) => {
    const { req, res, path, method, url, json } = ctx;
    if (path !== "/api/cloud-send" && !path.startsWith("/api/cloud-send/")) return PASS;
    const scoped = deps.scope?.(ctx.auth) ?? null;
    if (deps.refusal && !scoped) { req.resume(); return json(res, 403, { error: deps.refusal }); }
    // A move of one bot into a team reads that bot only, on both sides.
    const bot = scoped ?? (/^[\w-]{1,128}$/u.test(url.searchParams.get("bot") ?? "") ? url.searchParams.get("bot")! : undefined);
    if (deps.chats && await cloudSendChatsRoute({ ...deps.chats, ...(bot ? { bot } : {}) }, ctx)) return;
    if (move && await moveKindsRoute(move, ctx)) return;
    if (move && await moveMemoryRoute({ ...move, bot: (id) => move.store.bot(id) ?? undefined }, ctx)) return;
    if (move && await moveFilesRoute({ dataDir: move.dataDir, bots: () => (bot ? move.store.bots.filter((entry) => entry.id === bot) : move.store.bots), owner: move.owner }, ctx)) return;
    if (path === "/api/cloud-send/manifest") {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      if (!deps.chats) return json(res, 404, { error: "not found" });
      res.setHeader("cache-control", "no-store");
      return json(res, 200, await cloudSendManifest({ summary: () => cloudSendSummary(sources, { move: true, ...(bot ? { bot } : {}) }), store: deps.chats.store, dataDir: deps.chats.dataDir,
        heads: threadHeads, ...(move ? { kinds: move, profile: move.profileScope() } : {}), ...(bot ? { bot } : {}) }));
    }
    if (path !== "/api/cloud-send") return PASS;
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    res.setHeader("cache-control", "no-store");
    const summary = cloudSendSummary(sources, { move: url.searchParams.get("move") === "1", ...(bot ? { bot } : {}) });
    const item = url.searchParams.get("item");
    const items = item === null ? summary.items : summary.items.filter((entry) => entry.key === item || (entry.kind === "skill" && item === `bot:${entry.bot}`));
    // `chats: 1`: this server takes chats by row.
    return json(res, 200, { ...summary, items, ...(deps.chats ? { chats: 1 } : {}) });
  };
}
