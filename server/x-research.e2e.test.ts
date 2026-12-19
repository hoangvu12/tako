// End-to-end coverage for research through treg on a real server and a real agents proxy: which bots are shown the X
// and research tools, and where their calls go. A loopback stub stands in for treg (DUSK_TREG_URL). No external service
// is reached.
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDusk } from "../scripts/control-dusk.ts";
import { request } from "../scripts/mcp-server.ts";
import { recordsBody } from "./records-block.ts";

interface Seen { method: string; path: string; authorization: string | undefined; tregToken: string | undefined; idempotencyKey: string | undefined; body: unknown; startedAt: number; finishedAt?: number }
const OWN_KEY = "treg_e2e_own_key";
const RESEARCH_TOOLS = ["web_search_many", "x_search", "research_search", "research_endpoint", "research_call"];
// the scripted engine is a fake Claude Code, which searches the web on its own: the paid web_search_many is not mounted
// for it (4f5ccabd4, agents-turn.ts engineHasNativeWeb), so its research tools are the rest
const MOUNTED_RESEARCH_TOOLS = RESEARCH_TOOLS.filter((tool) => tool !== "web_search_many");
const POSTS = { output: { data: { items: [
  { id: "2107987482155561188", authorUsername: "maus", authorName: "Maus", createdUtc: 1791418354, text: "Dusk searched X", likeCount: 4, viewCount: 120 },
], nextCursor: "" } } };
const PEOPLE_ROW = { id: "apollo.people.search", name: "Find people", method: "GET", platform: "people", cost: { usd: 0.002, type: "per_call" }, input: { type: "object" } };

const ownFieldsAndRecords = (text: string) => {
  const start = text.indexOf("[Records from ");
  return { own: start > 0 ? JSON.parse(text.slice(0, start)) : {}, records: JSON.parse(recordsBody(text.slice(start))) };
};

/** treg with the person's own key (X-Treg-Token). Anything else is a 404. */
async function serveStub(seen: Seen[]): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => { raw += chunk; });
    req.on("end", () => {
      const path = req.url ?? "";
      seen.push({ method: req.method ?? "", path, authorization: req.headers.authorization, tregToken: req.headers["x-treg-token"] as string | undefined,
        idempotencyKey: req.headers["idempotency-key"] as string | undefined, body: raw ? JSON.parse(raw) : undefined, startedAt: performance.now() });
      const entry = seen.at(-1)!;
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        entry.finishedAt = performance.now();
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      const own = req.headers["x-treg-token"] === OWN_KEY;
      if (own && path === "/catalog/endpoints/perplexity.web.search.fast") return send(200, { endpoint: { id: "perplexity.web.search.fast", method: "POST" } });
      if (own && path === "/call/perplexity.web.search.fast") {
        const { query } = JSON.parse(raw);
        return void setTimeout(() => send(200, { results: [{ title: query, url: "https://example.com/", snippet: `Found ${query}` }] }), 100);
      }
      if (own && path === "/auth/me") return send(200, { org_id: "org-e2e" });
      if (own && path === "/orgs/org-e2e/balance?limit=1") return send(200, { balance_micro: 4_250_000 });
      if (own && path === "/call/anyapi.x.search.posts") return send(200, POSTS, { "x-treg-cost-micro": "750" });
      if (own && path === "/catalog/endpoints/apollo.people.search") return send(200, { endpoint: PEOPLE_ROW });
      if (own && path === "/call/apollo.people.search?q_organization_domains=dusk.bot") return send(200, { people: [{ name: "Maus" }] }, { "x-treg-cost-micro": "2000", "x-treg-call-id": "call-e2e" });
      send(404, { error: "not_found" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no stub port");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

async function withFixture(test: (f: any) => Promise<void>, options: { ownKey: boolean }) {
  const seen: Seen[] = [];
  const stub = await serveStub(seen);
  const session = await launchVerificationServer({ ...process.env, DUSK_TREG_URL: stub.url }, undefined, undefined, undefined, { scripted: true });
  const cli = (...args: string[]) => runControlDusk(args, { env: { DUSK_URL: session.info.url } }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") =>
    request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.info.url) as Promise<any>;
  const planPath = join(session.info.dataDir, "room-plan.json");
  const turnFor = (botId: string) => {
    const lines = existsSync(planPath + ".evidence.jsonl") ? readFileSync(planPath + ".evidence.jsonl", "utf8").trim().split("\n").filter(Boolean) : [];
    return lines.map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId).at(-1);
  };
  try {
    if (options.ownKey) await api("/api/config", { treg: { key: OWN_KEY } }, "PUT");
    await test({
      api,
      seen,
      /** Everything the bot's engine was started with in its latest turn: argv, environment, prompt, system prompt, tool servers. */
      engineLaunch: () => readFileSync(session.fixtureDumpPath, "utf8"),
      newBot: async (name: string) => (await cli("new-bot", "--name", name)).bot,
      /** Runs one turn of `bot` with these tool steps; answers its listed tools and each step's tool result. */
      turn: async (bot: any, steps: Array<{ tool: string; arguments: unknown }>, options: { failing?: boolean } = {}) => {
        writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Done." } }));
        await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Research this.");
        const settled = (await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status;
        if (!options.failing) expect(settled).toBe("settled");
        const evidence = turnFor(bot.id).evidence;
        return {
          evidence: JSON.stringify(evidence),
          tools: evidence[0].result.tools.map((tool: any) => tool.name) as string[],
          results: evidence.filter((entry: any) => entry.step).map((entry: any) => {
            if (options.failing) return entry.response.result.content[0].text;
            expect(entry.response.result.isError, entry.response.result.content?.[0]?.text).toBeFalsy();
            return ownFieldsAndRecords(entry.response.result.content[0].text);
          }),
        };
      },
    });
  } finally {
    stub.server.close();
    await session.close();
  }
}

const SEARCH = { tool: "x_search", arguments: { query: "dusk" } };
const PEOPLE = { tool: "research_call", arguments: { id: "apollo.people.search", params: { q_organization_domains: "dusk.bot" } } };

// The batch's concurrency, ordering and per-query payment are tested in web-search-many.test.ts and
// routes/x-research.test.ts; through this harness only its absence is visible.
it("gives an engine with its own web search no paid search batch, and spends nothing", async () => withFixture(async (f) => {
  const bot = await f.newBot("Batch search");
  const { tools } = await f.turn(bot, []);
  expect(tools).toEqual(expect.arrayContaining(MOUNTED_RESEARCH_TOOLS));
  expect(tools).not.toContain("web_search_many");
  expect(f.seen.filter((entry: Seen) => entry.path.endsWith("/call/perplexity.web.search.fast"))).toEqual([]);
}, { ownKey: true }), 90_000);

it("without a treg key, a bot switched on gets x_search (its free routes) and no paid research tools", async () => withFixture(async (f) => {
  const config = await f.api("/api/config", undefined, "GET");
  expect(config.treg).toEqual({ configured: false });
  const bot = await f.newBot("No research");
  await f.api("/api/bots/" + bot.id, { xResearch: true }, "PATCH");
  const { tools } = await f.turn(bot, []);
  expect(tools).toContain("x_search");
  for (const tool of RESEARCH_TOOLS.filter((name) => name !== "x_search")) expect(tools).not.toContain(tool);
  expect(f.seen).toEqual([]);
}, { ownKey: false }), 90_000);

it("with the person's own treg key, every bot has the tools by default, calls go straight to treg, and the key never reaches the bot", async () => withFixture(async (f) => {
  expect((await f.api("/api/config", undefined, "GET")).treg).toEqual({ configured: true, last4: OWN_KEY.slice(-4) });
  expect(await f.api("/api/keys/test", { provider: "treg" })).toEqual({ ok: true, check: "treg", balanceUsd: 4.25 });
  const bot = await f.newBot("Own key");
  expect(bot.xResearch).toBeUndefined();
  const { tools, results, evidence } = await f.turn(bot, [SEARCH, PEOPLE]);
  expect(tools).toEqual(expect.arrayContaining(MOUNTED_RESEARCH_TOOLS));
  expect(results[0].records.posts).toEqual([expect.objectContaining({ id: "2107987482155561188", author: "@maus", text: "Dusk searched X" })]);
  expect(results[1]).toEqual({ own: { cost: "$0.0020", callId: "call-e2e" }, records: { result: { people: [{ name: "Maus" }] } } });
  const calls = f.seen.filter((seen: Seen) => !seen.path.startsWith("/auth/") && !seen.path.startsWith("/orgs/"));
  expect(calls.map((seen: Seen) => [seen.method, seen.path, seen.tregToken, seen.authorization])).toEqual([
    ["POST", "/call/anyapi.x.search.posts", OWN_KEY, undefined],
    ["GET", "/catalog/endpoints/apollo.people.search", OWN_KEY, undefined],
    ["GET", "/call/apollo.people.search?q_organization_domains=dusk.bot", OWN_KEY, undefined],
  ]);
  expect(calls[2].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  // Security: the person's key reaches neither the bot's engine (arguments, environment, prompt, tool servers) nor its
  // tool list or results.
  expect(f.engineLaunch()).not.toContain(OWN_KEY);
  expect(evidence).not.toContain(OWN_KEY);
}, { ownKey: true }), 90_000);

it("a bot switched off has no X or research tools", async () => withFixture(async (f) => {
  const off = await f.newBot("Research off");
  await f.api("/api/bots/" + off.id, { xResearch: false }, "PATCH");
  await expect(f.api("/api/bots/" + off.id, { xResearch: "yes" }, "PATCH")).rejects.toThrow(/xResearch must be true or false/);
  const { tools } = await f.turn(off, []);
  for (const tool of RESEARCH_TOOLS) expect(tools).not.toContain(tool);
}, { ownKey: true }), 90_000);
