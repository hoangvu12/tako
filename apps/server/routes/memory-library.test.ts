import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { botScope, factsIn, insertFact, libraryFactRows, userScope } from "../memory-library.ts";
import { closeMessageDb } from "../message-db.ts";
import { WORKSPACES_DIR } from "../workspace.ts";
import { createMemoryLibraryRoutes } from "./memory-library.ts";
import type { RouteContext } from "./table.ts";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  rmSync(WORKSPACES_DIR, { recursive: true, force: true });
});

const OWNER = "about";
const routes = createMemoryLibraryRoutes({
  bot: (id) => (id === "ghost" ? null : { id, name: id }), owner: () => OWNER, today: () => "2026-12-25", changed: () => undefined, seenLearnings: () => undefined,
});

const FROM_THE_PAGE = { "sec-fetch-site": "same-origin" };

async function call(method: string, path: string, sent?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const answer = { status: 0, body: {} as Record<string, unknown> };
  await routes({
    req: { headers } as IncomingMessage, auth: { kind: "loopback", scopes: ["admin", "client"] }, res: {} as ServerResponse, url: new URL(`http://x${path}`), path, method,
    json: (_res: ServerResponse, status: number, data: unknown) => { answer.status = status; answer.body = data as Record<string, unknown>; }, readBody: async () => sent ?? null,
  } as unknown as RouteContext);
  return answer;
}

const DAY = Date.UTC(2026, 11, 11, 12);
const scout = botScope("scout");
const remember = (text: string, scope = scout) => insertFact(scope, { type: scope === scout ? "behavior" : "user_profile", meta: {}, text, writer: null, learnedAt: DAY }).id;
const words = (scope = scout) => factsIn([scope]).map((fact) => fact.text).sort();

it("saves what the person types on the page as typed, contact details too, and keeps the rule for a bot", async () => {
  const typed = { type: "behavior", fact: "Reach Mira at mira@example.com or 12 Harbour Road, Porto." };
  expect((await call("POST", "/api/bots/scout/library/facts", typed)).status).toBe(400);
  expect(words()).toEqual([]);
  expect((await call("POST", "/api/bots/scout/library/facts", typed, FROM_THE_PAGE)).status).toBe(200);
  expect(words()).toEqual([typed.fact]);
});

it("changes the words of one memory and keeps its day", async () => {
  const id = remember("The train to Porto leaves Friday at 9:10.");
  const changed = await call("PATCH", `/api/bots/scout/library/facts/${id}`, { text: "  The train to Porto leaves Friday at 9:40.  " });
  expect(changed).toMatchObject({ status: 200, body: { fact: { id, text: "The train to Porto leaves Friday at 9:40.", learnedAt: DAY } } });
  expect(factsIn([scout]).map((fact) => [fact.id, fact.text, fact.learnedAt])).toEqual([[id, "The train to Porto leaves Friday at 9:40.", DAY]]);
});

it("changes a shared memory for every bot", async () => {
  const id = remember("Lives in Lisbon.", userScope(OWNER));
  expect((await call("PATCH", `/api/bots/scout/library/facts/${id}`, { text: "Lives in Porto." })).status).toBe(200);
  const seenByAnother = (await call("GET", "/api/bots/quill/library")).body.shared as Array<{ text: string }>;
  expect(seenByAnother.map((fact) => fact.text)).toEqual(["Lives in Porto."]);
});

it("refuses to change a memory into nothing, into too many words, or one of another bot", async () => {
  const id = remember("Ask before sending anything to a customer.");
  expect((await call("PATCH", `/api/bots/scout/library/facts/${id}`, { text: "   " })).status).toBe(400);
  expect((await call("PATCH", `/api/bots/scout/library/facts/${id}`, { text: "x".repeat(1_001) })).status).toBe(400);
  expect((await call("PATCH", `/api/bots/quill/library/facts/${id}`, { text: "Never ask." })).status).toBe(404);
  expect(words()).toEqual(["Ask before sending anything to a customer."]);
});

it("forgets many memories at once, leaves the rest, and skips ones that are not this bot's", async () => {
  const [train, , studio] = ["The train leaves at 9:10.", "Ana Reyes is allergic to peanuts.", "Harrow Studio is at 14 Quay Street."].map((text) => remember(text));
  const shared = remember("Lives in Lisbon.", userScope(OWNER));
  const others = insertFact(botScope("quill"), { type: "behavior", meta: {}, text: "Quill keeps this.", writer: null }).id;
  expect(await call("POST", "/api/bots/scout/library/forget", { ids: [train, studio, shared, others, "gone-already"] })).toEqual({ status: 200, body: { forgotten: 3 } });
  expect(words()).toEqual(["Ana Reyes is allergic to peanuts."]);
  expect(words(userScope(OWNER))).toEqual([]);
  expect(words(botScope("quill"))).toEqual(["Quill keeps this."]);
});

it("puts the forgotten memory itself back with Undo, also when another memory says the same", async () => {
  const other = remember("Tea is at five.");
  const id = remember("Tea is at four.");
  await call("PATCH", `/api/bots/scout/library/facts/${id}`, { text: "Tea is at five." });
  const gone = await call("DELETE", `/api/bots/scout/library/facts/${id}`);
  expect(factsIn([scout]).map((fact) => fact.id)).toEqual([other]);

  expect(await call("POST", `/api/bots/scout/library/undo/${String(gone.body.undo)}`)).toMatchObject({ status: 200, body: { fact: { id, text: "Tea is at five.", learnedAt: DAY } } });
  expect(factsIn([scout]).map((fact) => [fact.id, fact.text, fact.learnedAt]).sort()).toEqual([[id, "Tea is at five.", DAY], [other, "Tea is at five.", DAY]].sort());
});

it("keeps where a memory came from through a forget and its Undo", async () => {
  const id = insertFact(scout, { type: "journal", meta: {}, text: "Deployed the site", writer: { id: "scout", name: "Scout" }, learnedAt: DAY, source: "import", importKey: "bot:scout|memory/log/2026-11-02.md|abc|0", messageId: "msg-7" }).id;
  const gone = await call("DELETE", `/api/bots/scout/library/facts/${id}`);
  await call("POST", `/api/bots/scout/library/undo/${String(gone.body.undo)}`);
  expect(libraryFactRows([id])).toMatchObject([{ id, text: "Deployed the site", learned_at: DAY, writer: "scout", writer_name: "Scout", source: "import", import_key: "bot:scout|memory/log/2026-11-02.md|abc|0", message_id: "msg-7", state: "live" }]);
});

it("refuses a forget that names no memory", async () => {
  remember("The train leaves at 9:10.");
  expect((await call("POST", "/api/bots/scout/library/forget", { ids: [] })).status).toBe(400);
  expect((await call("POST", "/api/bots/scout/library/forget", {})).status).toBe(400);
  expect(words()).toEqual(["The train leaves at 9:10."]);
});

it("keeps a memory typed on the bot's page for that bot, and one typed on the shared page for all of them", async () => {
  expect((await call("POST", "/api/bots/scout/library/facts", { type: "behavior", fact: "Mira prefers calls after 3 PM" })).status).toBe(200);
  expect((await call("POST", "/api/bots/scout/library/facts", { type: "user_profile", fact: "Works Monday to Thursday" })).status).toBe(200);
  const mine = (await call("GET", "/api/bots/scout/library")).body as { facts: Array<{ text: string }>; shared: Array<{ text: string }> };
  const another = (await call("GET", "/api/bots/quill/library")).body as typeof mine;
  expect([mine.facts.map((fact) => fact.text), mine.shared.map((fact) => fact.text)]).toEqual([["Mira prefers calls after 3 PM"], ["Works Monday to Thursday"]]);
  expect([another.facts, another.shared.map((fact) => fact.text)]).toEqual([[], ["Works Monday to Thursday"]]);
});
