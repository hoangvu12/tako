import type { IncomingMessage } from "node:http";

import { assertBotHere, botMoveRefusal } from "../bot-moves.ts";
import { MOVE_SESSION_LABEL } from "../device-move/self-api.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { RouteContext } from "../routes/table.ts";
import { sectionKey, type BotRecord } from "../store.ts";
import { bodyOf } from "./answers.ts";
import { isRead } from "./places.ts";
import { policyFor, type Named, type Subject } from "./policy.ts";

const NAMED_BODY_BYTES = 8 * 1024 * 1024;
const CHANGES_BOTS_IT_DOES_NOT_NAME = /^\/api\/(?:skills-library\/|connectors\/[^/]+\/accounts\/|workspace-backup\/restore)/;
const MOVES_A_BOT = /^\/api\/device-moves\//;

type Write = Pick<RouteContext, "req" | "url" | "method" | "path" | "auth">;
const madeByTheMove = (auth: RequestAuth) => auth.kind === "session" && auth.session.label === MOVE_SESSION_LABEL;

export type MovingBot = Pick<BotRecord, "id" | "name" | "movedTo" | "section"> & { things: readonly string[] };

export function createMovingBots(deps: {
  bots(): readonly BotRecord[];
  leaving(): readonly MovingBot[];
  botOfThread(threadId: string): string | undefined;
  botOfAutomation(subject: Exclude<Subject, "bot" | "thread">, id: string): string | undefined;
}) {
  const underWay = new Map<string, number>();
  const all = (): MovingBot[] => {
    const leaving = deps.leaving();
    const here = deps.bots().filter(({ id, movedTo }) => movedTo?.state === "moving" && !leaving.some((bot) => bot.id === id));
    return [...leaving, ...here.map((bot) => ({ ...bot, things: (bot.tasks ?? []).map((task) => task.threadId) }))];
  };
  const moving = (id: string) => all().find((bot) => bot.id === id || bot.things.includes(id));

  function assertStays(botId: string): void {
    assertBotHere(all().find((bot) => bot.id === botId));
  }

  function begin(botIds: Iterable<string>): () => void {
    const ids = [...new Set(botIds)];
    ids.forEach(assertStays);
    for (const id of ids) underWay.set(id, (underWay.get(id) ?? 0) + 1);
    return () => {
      for (const id of ids.splice(0)) {
        const left = underWay.get(id)! - 1;
        if (left) underWay.set(id, left);
        else underWay.delete(id);
      }
    };
  }

  function ownerOf({ subject }: Named, id: string): string | undefined {
    if (subject === "bot") return id;
    return (subject === "thread" ? deps.botOfThread(id) : deps.botOfAutomation(subject, id)) ?? moving(id)?.id;
  }

  async function namedByPolicy({ req, url, method, path }: Write): Promise<string[] | null> {
    const found = policyFor(method, path);
    if (!found || found.policy.to === "home-for-bots-elsewhere") return null;
    const { policy, params } = found;
    const fields = policy.to === "owner" ? [...policy.by, ...policy.mustShareHolderWith ?? []] : policy.names ?? [];
    const body = fields.some((field) => field.in === "body") ? await bodyOf(req, NAMED_BODY_BYTES) : {};
    return fields.flatMap((field) => {
      if (field.onlyWhenBody && body[field.onlyWhenBody.field] !== field.onlyWhenBody.is) return [];
      const named = field.in === "path" ? decodeURIComponent(params[field.field]!) : field.in === "query" ? url.searchParams.get(field.field) : body[field.field];
      return [named].flat().flatMap((id) => (typeof id === "string" ? ownerOf(field, id) ?? [] : []));
    });
  }

  async function movingInBody(req: IncomingMessage, byName = false): Promise<string[]> {
    const candidates = all();
    const length = Number(req.headers["content-length"] ?? 0);
    if (!candidates.length || !length || length > NAMED_BODY_BYTES) return [];
    const said = new Set(Object.values(await bodyOf(req, NAMED_BODY_BYTES)).flat());
    return candidates.filter((bot) => [bot.id, ...(byName ? [bot.name] : []), ...bot.things].some((name) => said.has(name))).map((bot) => bot.id);
  }

  function movingInSection({ url, method, path }: Write): string[] {
    if (path !== "/api/sidebar-sections" || (method !== "PATCH" && method !== "DELETE")) return [];
    const section = sectionKey(url.searchParams.get("section"));
    return all().filter((bot) => sectionKey(bot.section) === section).map((bot) => bot.id);
  }

  return {
    holds: (botId: string) => all().some((bot) => bot.id === botId),
    refusalFor: (ids: readonly string[]) => ids.map((id) => botMoveRefusal(moving(id))).find((refusal) => refusal !== null) ?? null,
    any: () => all().length > 0,
    assertStays,
    changing: (botId: string) => underWay.has(botId),
    async during<T>(botId: string, work: () => Promise<T>): Promise<T> {
      const done = begin([botId]);
      try { return await work(); } finally { done(); }
    },
    async beginRequest(write: Write): Promise<() => void> {
      const { method, path, auth } = write;
      if (isRead(method) || madeByTheMove(auth) || !path.startsWith("/api/") || MOVES_A_BOT.test(path)) return () => {};
      const named = await namedByPolicy(write) ?? await movingInBody(write.req);
      const unnamed = CHANGES_BOTS_IT_DOES_NOT_NAME.test(path) ? all().map((bot) => bot.id) : movingInSection(write);
      return begin([...named, ...unnamed]);
    },
    async beginTurnRequest(botId: string, { req, method }: Pick<Write, "req" | "method">): Promise<() => void> {
      return begin(isRead(method) ? [] : [botId, ...await movingInBody(req, true)]);
    },
  };
}
