import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  approvedSince, botScope, FACT_MAX_CHARS, factsIn, heldFacts, personForgets, personRevises, keepQuarantined, putBack, recallFacts, userScope,
  type ForgottenFact, type LibraryFact, type Scope,
} from "../memory-library.ts";
import { importDistillBody, keepImported } from "../import-distill.ts";
import { importMemoryText } from "../memory-library-import.ts";
import { memoryUpdate } from "../memory-library-tools.ts";
import { redactSecretsInText } from "../redact.ts";
import { pressedByPerson } from "../request-auth.ts";
import type { LearnedFrom, LibraryFactView, LibraryView } from "../../../packages/shared/memory-library.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface MemoryLibraryRouteDeps {
  bot(id: string): { id: string; name: string } | null | undefined;
  owner(): string | null;
  today(): string;
  changed(botId: string): void;
  seenLearnings(botId: string): void;
}

const UNDO_FOR_MS = 10 * 60_000;
const APPROVED_SHOWN_FOR_MS = 7 * 24 * 60 * 60_000;
const READ_FROM: readonly string[] = ["web", "other-bot", "tool"] satisfies LearnedFrom[];
const learnedFrom = (source: string | null): LearnedFrom => (source !== null && READ_FROM.includes(source) ? source as LearnedFrom : "import");
const changeBody = z.object({ text: z.string().trim().min(1).max(FACT_MAX_CHARS) }).strict();
const forgetBody = z.object({ ids: z.array(z.string().min(1)).min(1).max(10_000) }).strict();
const noteBody = z.object({ path: z.string().regex(/^(?:MEMORY\.md|memory\/[\w.-]{1,80}\.md)$/), text: z.string().max(200_000) }).strict();

const view = (fact: LibraryFact): LibraryFactView => ({
  id: fact.id, path: fact.path, type: fact.type, kind: fact.kind, name: fact.name, text: fact.text, learnedAt: fact.learnedAt,
  writerName: fact.writerName, state: fact.state,
});

export function createMemoryLibraryRoutes(deps: MemoryLibraryRouteDeps): RouteHandler {
  const removed = new Map<string, { botId: string; fact: ForgottenFact; until: number }>();
  return async ({ res, url, path, method, json, readBody, req, auth }) => {
    const m = /^\/api\/bots\/([\w-]+)\/library(?:\/(facts|search|forget|undo|notes|held|seen)(?:\/([\w-]+)(?:\/(keep))?)?)?$/.exec(path);
    if (!m) return PASS;
    const bot = deps.bot(m[1]!);
    if (!bot) return json(res, 404, { error: "no such bot" });
    const owner = deps.owner();
    const mine = botScope(bot.id);
    const scopes: Scope[] = owner ? [mine, userScope(owner)] : [mine];
    const [, , section, id, keep] = m;
    if (!section && method === "GET") {
      const body: LibraryView = {
        facts: factsIn([mine]).map(view),
        shared: owner ? factsIn([userScope(owner)]).map(view) : [],
        review: heldFacts(scopes).map(({ fact, source }) => ({ ...view(fact), from: learnedFrom(source) })),
        approved: approvedSince(scopes, Date.now() - APPROVED_SHOWN_FOR_MS).map(({ fact, approvedAt }) => ({ ...view(fact), approvedAt })),
      };
      return json(res, 200, body);
    }
    if (section === "search" && method === "GET") {
      const limit = url.searchParams.get("limit");
      const found = recallFacts(scopes, {
        ...Object.fromEntries((["query", "path", "within"] as const).flatMap((key) => url.searchParams.get(key) ? [[key, url.searchParams.get(key)!]] : [])),
        ...(limit ? { limit: Number(limit) } : {}),
      });
      return "error" in found ? json(res, 400, { error: found.error }) : json(res, 200, { facts: found.facts.map(view), mode: found.mode });
    }
    if (section === "facts" && !id && method === "POST") {
      const body = await readBody(req, 16_384);
      const shared = body?.type === "user_profile";
      if (shared && !owner) return json(res, 404, { error: "There is no shared profile on this server." });
      const result = memoryUpdate({ scope: mine, shared: owner ? userScope(owner) : mine, writer: { id: "", name: "" }, trust: { from: "person" }, personMessageId: "panel", typedByHand: pressedByPerson(auth, req, false), profileWrites: true },
        { ...(body && typeof body === "object" ? body : {}), action: "write" });
      if (result.ok) deps.changed(bot.id);
      return result.ok ? json(res, 200, result) : json(res, 400, { error: result.error });
    }
    if (section === "facts" && id && keep && method === "POST") {
      const kept = keepQuarantined(scopes, id);
      if (kept) deps.changed(bot.id);
      return kept ? json(res, 200, { fact: view(kept) }) : json(res, 404, { error: "That line is no longer waiting for review." });
    }
    if (section === "facts" && id && !keep && method === "DELETE") {
      const [gone] = personForgets(scopes, [id]);
      if (!gone) return json(res, 404, { error: "That fact was already removed." });
      deps.changed(bot.id);
      const now = Date.now();
      for (const [key, held] of removed) if (held.until < now) removed.delete(key);
      const undo = randomUUID();
      removed.set(undo, { botId: bot.id, fact: gone, until: now + UNDO_FOR_MS });
      return json(res, 200, { fact: view(gone), undo });
    }
    if (section === "facts" && id && !keep && method === "PATCH") {
      const parsed = changeBody.safeParse(await readBody(req, 16_384));
      if (!parsed.success) return json(res, 400, { error: `body is { text }, at most ${FACT_MAX_CHARS} characters` });
      const changed = personRevises(scopes, id, redactSecretsInText(parsed.data.text));
      if (!changed) return json(res, 404, { error: "That fact was already removed." });
      deps.changed(bot.id);
      return json(res, 200, { fact: view(changed) });
    }
    if (section === "forget" && !id && method === "POST") {
      const parsed = forgetBody.safeParse(await readBody(req, 1024 * 1024));
      if (!parsed.success) return json(res, 400, { error: "body is { ids }" });
      const gone = personForgets(scopes, parsed.data.ids);
      if (gone.length) deps.changed(bot.id);
      return json(res, 200, { forgotten: gone.length });
    }
    if (section === "undo" && id && method === "POST") {
      const held = removed.get(id);
      if (!held || held.botId !== bot.id || held.until < Date.now()) return json(res, 404, { error: "It is too late to undo that." });
      removed.delete(id);
      putBack(held.fact);
      deps.changed(bot.id);
      return json(res, 200, { fact: view(held.fact) });
    }
    if (section === "notes" && !id && method === "POST") {
      const parsed = noteBody.safeParse(await readBody(req, 256 * 1024));
      if (!parsed.success) return json(res, 400, { error: "body is { path: MEMORY.md or memory/<name>.md, text }" });
      const added = importMemoryText(bot.id, parsed.data.path, parsed.data.text, deps.today());
      if (added) deps.changed(bot.id);
      return json(res, 200, { added });
    }
    if (section === "seen" && !id && method === "POST") {
      deps.seenLearnings(bot.id);
      return json(res, 200, { ok: true });
    }
    if (section === "held" && !id && method === "POST") {
      const parsed = importDistillBody.safeParse(await readBody(req, 64 * 1024));
      if (!parsed.success) return json(res, 400, { error: "body is { from, chunks }" });
      const added = keepImported(bot.id, parsed.data.from, parsed.data.chunks);
      if (added) deps.changed(bot.id);
      return json(res, 200, { added });
    }
    return json(res, 405, { error: "method not allowed" });
  };
}
