import { createServer, type ServerResponse } from "node:http";
import { afterEach, beforeEach, vi } from "vite-plus/test";
import type { AnyProviderDriver, ProviderInstance } from "../contracts.ts";

export type ChatBody = { model: string; messages: Array<Record<string, unknown>>; tools?: unknown[]; stream_options?: unknown };

export const stream = (res: ServerResponse, chunks: unknown[]) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n");
};

/** A provider's `/models` and `/chat/completions` on loopback, new for each test. Set `models` or `reply` to change an answer. */
export function chatProviderFixture(driver: AnyProviderDriver, keyEnv: string, fixtureKey: string, listed: unknown[]) {
  const server = createServer(async (req, res) => {
    const request = { path: req.url ?? "", authorization: req.headers.authorization, body: undefined as ChatBody | undefined };
    provider.requests.push(request);
    if (request.path.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(provider.models));
      return;
    }
    let text = "";
    for await (const chunk of req) text += chunk;
    request.body = JSON.parse(text) as ChatBody;
    provider.reply(request.body, res);
  });
  const provider = {
    base: "",
    models: undefined as unknown,
    reply: (_body: ChatBody, res: ServerResponse): void => stream(res, [{ choices: [{ delta: { content: "Hello." }, finish_reason: "stop" }] }]),
    requests: [] as Array<{ path: string; authorization?: string; body?: ChatBody }>,
    instances: [] as ProviderInstance[],
    async create(config = {}, environment: Record<string, string> = { [keyEnv]: fixtureKey }): Promise<ProviderInstance> {
      const instance = await driver.create({ instanceId: "fixture", displayName: driver.metadata.displayName, enabled: true,
        config: driver.decodeConfig(config), environment });
      provider.instances.push(instance);
      return instance;
    },
  };
  const { reply } = provider;

  beforeEach(async () => {
    vi.stubEnv(keyEnv, "");
    Object.assign(provider, { models: { data: listed }, reply, requests: [], instances: [] });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("fixture provider address missing");
    provider.base = `http://127.0.0.1:${address.port}/v1`;
  });

  afterEach(async () => {
    await Promise.all(provider.instances.map(instance => instance.dispose()));
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.unstubAllEnvs();
  });
  return provider;
}
