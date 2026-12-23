import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { sealValues } from "../../web/src/lib/card-seal.ts";
import { createCardSealer } from "../card-seal.ts";
import type { AppConfig } from "../config.ts";
import type { InstanceConfigMap } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import { endpointBaseUrl, endpointDisplayUrl } from "../openai-compat-endpoints.ts";
import { requiredScope, type RequestAuth } from "../request-auth.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "./instances.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const SECRET = "sk-test-0123456789";

async function serve(options: { botInstance?: string; auth?: "session" } = {}) {
  const sealer = createCardSealer();
  const auth = (options.auth ? { kind: "session", scopes: ["admin"], session: { id: "s1" } } : { kind: "loopback", scopes: ["admin"] }) as RequestAuth;
  const cfg = { instances: { openaiCompat: { driver: "openai-compat" }, claude: { driver: "claudeAgent" } } } as unknown as AppConfig;
  const persisted: InstanceConfigMap[] = [];
  let busy = false;
  const bots = options.botInstance
    ? [{ id: "b1", busy: false, modelSelection: { instanceId: options.botInstance, model: "m" } }]
    : [];
  const deps = {
    store: { bots, tasks: () => [] },
    cfg,
    sealer,
    providerConfigBusy: { get: () => busy, set: (value: boolean) => { busy = value; } },
    providerInstancesChanging: new Set<string>(),
    describeInstances: async () => Object.entries(cfg.instances ?? {}).map(([instanceId, entry]) => ({
      instanceId, driverKind: entry.driver, displayName: entry.displayName ?? entry.driver,
    })),
    persistProviderInstance: async (_id: string, instances: InstanceConfigMap) => {
      cfg.instances = instances;
      persisted.push(structuredClone(instances));
    },
    threadBusy: () => false,
    botForThread: () => null,
    activeGroupTurnForBot: () => null,
  } as unknown as InstanceRouteDeps;
  const routes = [createInstanceRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, {
      req, res, url, path: url.pathname, method: req.method ?? "GET",
      auth, json, readBody,
    });
    if (!handled) json(res, 404, { from: "inline routes" });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) as any };
  };
  return { cfg, persisted, call, sealer };
}

const add = { displayName: "Zhipu", url: "https://open.bigmodel.cn/api/paas/v4/", key: SECRET, models: ["glm-4.6", "glm-4.6", "glm-5"] };

describe("added OpenAI-compatible servers", () => {
  it("are admin-only", () => {
    expect(requiredScope("POST", "/api/instances/openai-compat")).toBe("admin");
    expect(requiredScope("DELETE", "/api/instances/openai-compat-1")).toBe("admin");
  });

  it("saves a new instance with its own key, base URL and models, and never sends the key back", async () => {
    const { cfg, persisted, call } = await serve();
    const created = await call("POST", "/api/instances/openai-compat", add);
    expect(created.status, created.text).toBe(201);
    const id = created.body.instanceId as string;
    expect(id).toMatch(/^openai-compat-/);
    expect(cfg.instances?.[id]).toEqual({
      driver: "openai-compat", displayName: "Zhipu", access: "api",
      config: { key: SECRET, url: "https://open.bigmodel.cn/api/paas/v4", managedModels: ["glm-4.6", "glm-5"] },
    });
    expect(persisted).toHaveLength(1);
    expect(created.text).not.toContain(SECRET);
    const listed = await call("GET", "/api/instances");
    expect(listed.text).not.toContain(SECRET);
    expect(listed.body.instances.find((row: any) => row.instanceId === id)).toMatchObject({ displayName: "Zhipu", url: "https://open.bigmodel.cn/api/paas/v4" });
    expect(listed.body.instances.find((row: any) => row.instanceId === "openaiCompat")).not.toHaveProperty("url");
  });

  it("refuses base URLs carrying credentials or query strings, and keys that are URLs", async () => {
    const { cfg, call } = await serve();
    for (const url of ["https://user:pass@example.com/v1", "https://example.com/v1?api-key=secret", "ftp://example.com/v1", "example.com/v1"]) {
      const response = await call("POST", "/api/instances/openai-compat", { ...add, url });
      expect(response.status, url).toBe(400);
      expect(response.text).not.toContain("secret");
    }
    expect((await call("POST", "/api/instances/openai-compat", { ...add, key: "https://example.com/v1" })).status).toBe(400);
    expect((await call("POST", "/api/instances/openai-compat", { ...add, displayName: "" })).status).toBe(400);
    expect(Object.keys(cfg.instances ?? {})).toEqual(["openaiCompat", "claude"]);
  });

  it("removes an unused added server but never the built-in slot or one a bot uses", async () => {
    const { cfg, call } = await serve();
    const id = (await call("POST", "/api/instances/openai-compat", add)).body.instanceId as string;
    expect((await call("DELETE", "/api/instances/openaiCompat")).status).toBe(400);
    const removed = await call("DELETE", `/api/instances/${id}`);
    expect(removed.status, removed.text).toBe(200);
    expect(cfg.instances).not.toHaveProperty(id);

    const used = await serve({ botInstance: "openai-compat-used" });
    used.cfg.instances = { ...used.cfg.instances, "openai-compat-used": { driver: "openai-compat", displayName: "Used", config: { key: SECRET, url: "https://example.com/v1" } } };
    expect((await used.call("DELETE", "/api/instances/openai-compat-used")).status).toBe(409);
    expect(used.cfg.instances).toHaveProperty("openai-compat-used");
  });
});

describe("changing the key of a server the person added", () => {
  const GOOD = "sk-new-9876543210", WRONG = "sk-wrong-9876543210";
  const ID = "openai-compat-used";

  async function provider() {
    const server = createServer((req, res) => {
      req.resume();
      const taken = [`Bearer ${GOOD}`, GOOD].includes(String(req.headers.authorization ?? req.headers["x-api-key"]));
      res.writeHead(taken ? 200 : 401, { "content-type": "application/json" });
      res.end(JSON.stringify(taken ? { data: [{ id: "glm-5" }] } : { error: { message: "Invalid API key" } }));
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  }
  async function withServer(options: { auth?: "session"; key?: string; url?: string } = {}) {
    const served = await serve({ botInstance: ID, auth: options.auth });
    const entry = {
      driver: "openai-compat", displayName: "Zhipu", access: "api" as const, chosen: true, environment: { EXTRA: "1" },
      config: { key: options.key ?? SECRET, url: options.url ?? await provider(), managedModels: ["glm-5"], replyWaitMinutes: 20, tools: false },
    };
    served.cfg.instances = { ...served.cfg.instances, [ID]: entry };
    const shown = async () => (await served.call("GET", "/api/instances")).body.instances.find((row: any) => row.instanceId === ID);
    return { ...served, entry, shown };
  }

  it("saves a key its provider takes, with a bot on that server, and leaves everything else as it was", async () => {
    const { cfg, call, entry, shown } = await withServer();
    expect(await shown()).toMatchObject({ addedConnection: { key: "saved" } });
    const others = structuredClone({ ...cfg.instances, [ID]: undefined });
    const changed = await call("PATCH", `/api/instances/${ID}`, { key: GOOD });
    expect(changed.status, changed.text).toBe(200);
    expect(changed.body.keyCheck).toMatchObject({ result: "works" });
    expect(cfg.instances?.[ID]).toEqual({ ...entry, config: { ...entry.config, key: GOOD } });
    expect({ ...cfg.instances, [ID]: undefined }).toMatchObject(others);
    const listed = await call("GET", "/api/instances");
    for (const key of [GOOD, SECRET]) expect(changed.text + listed.text).not.toContain(key);
  });

  it("keeps the saved key when the provider refuses the new one or can't be asked, until the person says to save it anyway", async () => {
    const { cfg, call, entry } = await withServer();
    const refused = await call("PATCH", `/api/instances/${ID}`, { key: WRONG });
    expect(refused).toMatchObject({ status: 400, body: { keyCheck: { result: "wrong_key" } } });
    expect(refused.text).not.toContain(WRONG);
    expect(cfg.instances?.[ID]).toEqual(entry);

    const down = await withServer({ url: "http://127.0.0.1:9/v1" });
    expect(await down.call("PATCH", `/api/instances/${ID}`, { key: GOOD })).toMatchObject({ status: 400, body: { keyCheck: { result: "unreachable" } } });
    expect(down.cfg.instances?.[ID]).toEqual(down.entry);
    expect((await down.call("PATCH", `/api/instances/${ID}`, { key: GOOD, saveKeyAnyway: true })).status).toBe(200);
    expect(down.cfg.instances?.[ID]?.config).toEqual({ ...down.entry.config, key: GOOD });
  });

  it("shows a server that asks for no key as having none, and takes one", async () => {
    for (const key of ["local", "lm-studio"]) {
      const { call, shown } = await withServer({ key });
      expect(await shown()).toMatchObject({ addedConnection: { key: "none" } });
      expect((await call("PATCH", `/api/instances/${ID}`, { key: GOOD })).status).toBe(200);
      expect(await shown()).toMatchObject({ addedConnection: { key: "saved" } });
    }
  });

  it("changes a provider that runs through Claude Code in both places its key is kept", async () => {
    const { cfg, call } = await serve();
    const url = await provider();
    const entry = { driver: "claudeAgent", displayName: "Proxy", access: "api" as const, config: { requireApiKey: true },
      environment: { ANTHROPIC_API_KEY: SECRET, ANTHROPIC_AUTH_TOKEN: SECRET, ANTHROPIC_BASE_URL: url, ANTHROPIC_MODEL: "glm-5" } };
    cfg.instances = { ...cfg.instances, "claude-api-1": entry };
    expect((await call("PATCH", "/api/instances/claude-api-1", { key: WRONG })).status).toBe(400);
    expect((await call("PATCH", "/api/instances/claude-api-1", { key: GOOD })).status).toBe(200);
    expect(cfg.instances["claude-api-1"]).toEqual({ ...entry, environment: { ...entry.environment, ANTHROPIC_API_KEY: GOOD, ANTHROPIC_AUTH_TOKEN: GOOD } });
  });

  it("refuses an AI that has no key of its own here, and an address or spaces instead of a key", async () => {
    const { cfg, call, entry } = await withServer();
    for (const id of ["openaiCompat", "claude", "nobody"]) expect((await call("PATCH", `/api/instances/${id}`, { key: GOOD })).status, id).toBe(400);
    for (const key of ["https://example.com/v1", "two words", ""]) expect((await call("PATCH", `/api/instances/${ID}`, { key, saveKeyAnyway: true })).status, key).toBe(400);
    expect(cfg.instances?.[ID]).toEqual(entry);
  });

  it("takes the key from another device only sealed for this very server", async () => {
    const { cfg, call, sealer } = await withServer({ auth: "session" });
    expect(await call("PATCH", `/api/instances/${ID}`, { key: GOOD })).toMatchObject({ status: 400, body: { code: "seal_required" } });
    const seal = (target: string) => sealValues({ key: GOOD }, sealer.publicKey(), "instance.key", [target]);
    expect((await call("PATCH", `/api/instances/${ID}`, { sealed: await seal("openai-compat-other") })).status).toBeGreaterThanOrEqual(400);
    expect(cfg.instances?.[ID]?.config).toMatchObject({ key: SECRET });
    expect((await call("PATCH", `/api/instances/${ID}`, { sealed: await seal(ID) })).status).toBe(200);
    expect(cfg.instances?.[ID]?.config).toMatchObject({ key: GOOD });
  });
});

describe("base URL handling", () => {
  it("keeps origin and path only", () => {
    expect(endpointBaseUrl(" http://localhost:11434/v1/ ")).toBe("http://localhost:11434/v1");
    expect(endpointBaseUrl("https://a.example/v1#x")).toBeNull();
    expect(endpointDisplayUrl({ url: "https://user:pw@a.example/v1?key=s#f" })).toBe("https://a.example/v1");
    expect(endpointDisplayUrl({ url: "not a url" })).toBeUndefined();
    expect(endpointDisplayUrl({})).toBeUndefined();
  });
});
