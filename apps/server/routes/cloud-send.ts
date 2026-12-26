import { botAvatarUrlSchema } from "../../../packages/shared/bot-avatar.ts";
import { readAttachment } from "../attachments.ts";
import { moveFilesRoute } from "../cloud-send-files.ts";
import { moveBotParts, moveItems, moveKindsRoute, type MoveKindsDeps } from "../cloud-send-kinds.ts";
import { cloudSendManifest } from "../cloud-send-manifest.ts";
import { moveMemoryRoute, type MoveMemoryDeps } from "../cloud-send-memory.ts";
import { cloudSendSummary, partHash, type CloudSendSources } from "../cloud-send.ts";
import { cloudSendChatsRoute, type CloudSendChatsDeps } from "../cloud-send-chats.ts";
import { threadHeads } from "../message-db.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

const NAME_THE_BOT = "Name the bot to move with ?bot=.";

export interface CloudSendRouteDeps extends Pick<CloudSendSources, "appVersion" | "bots"> {
  chats?: CloudSendChatsDeps;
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
    picture: (avatarUrl) => botAvatarUrlSchema.safeParse(avatarUrl).success ? readAttachment(avatarUrl.slice("/api/attachments/".length))?.bytes ?? null : null,
    ...(deps.move ? { move: { items: (bot: BotRecord) => moveItems(deps.move!, bot.id), botParts: (bot: BotRecord) => moveBotParts(bot, partHash) } } : {}),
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
      if (!bot) return json(res, 400, { error: NAME_THE_BOT });
      res.setHeader("cache-control", "no-store");
      return json(res, 200, await cloudSendManifest({ summary: () => cloudSendSummary(sources, bot), store: deps.chats.store, dataDir: deps.chats.dataDir,
        heads: threadHeads, ...(move ? { kinds: move } : {}), bot }));
    }
    if (path !== "/api/cloud-send") return PASS;
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    if (!bot) return json(res, 400, { error: NAME_THE_BOT });
    res.setHeader("cache-control", "no-store");
    const summary = cloudSendSummary(sources, bot);
    const item = url.searchParams.get("item");
    const items = item === null ? summary.items : summary.items.filter((entry) => entry.key === item);
    // `chats: 1`: this server takes chats by row.
    return json(res, 200, { ...summary, items, ...(deps.chats ? { chats: 1 } : {}) });
  };
}
