import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { contentDispositionFilename } from "../../web/src/lib/download-filename.ts";
import { prepareUiCardTap, showUiCard } from "../ui-cards.ts";
import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { dispatchRoutes } from "./table.ts";
import { createThreadRoutes, type ThreadRouteDeps } from "./threads.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const servers: Server[] = [];

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

async function serve(store: Store): Promise<string> {
  const deps = {
    store,
    userName: () => "Milind",
    viewerFor: () => ({}),
    visibleTo: () => ({ bot: () => true, group: () => true }),
    desktopMutationToken: () => undefined,
    companionMutationToken: () => undefined,
    cliOwnerToken: () => undefined,
  } as unknown as ThreadRouteDeps;
  const routes = [createThreadRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const auth = { kind: "loopback", scopes: ["admin"] } as RequestAuth;
      const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody });
      if (!handled) json(res, 404, { from: "inline routes" });
    } catch (error) {
      json(res, 500, { error: String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("GET /api/threads/:id/export", () => {
  it("exports a card as its plain words, with what the person entered, between the lines around it", async () => {
    const store = new Store(() => sonnet);
    const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
    store.appendMessage(bot.threadId, { role: "user", kind: "text", text: "What is open?" });
    const shown = showUiCard({ store, threadId: bot.threadId, input: { components: [
      { component: "Text", text: "#### Pull requests" },
      { id: "merge", component: "TextField", label: "Merge", value: "750, 739" },
      { id: "send", component: "Button", text: "Merge them" },
    ] } });
    if (!shown.ok) throw new Error(shown.error);
    const tap = prepareUiCardTap(store, bot.threadId, { messageId: shown.messageId, componentId: "send", version: 1 }, undefined);
    if (!tap.ok) throw new Error(tap.error);
    store.appendMessage(bot.threadId, { role: "user", kind: "text", text: tap.text, replyToId: tap.messageId });
    tap.settle();
    const base = await serve(store);

    const markdown = await fetch(`${base}/api/threads/${bot.threadId}/export`);
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect((await markdown.text()).split("\n").slice(2)).toEqual([
      "**Milind:**", "", "What is open?", "",
      "**Scout:**", "",
      ...store.messagesFor(bot.threadId).find((message) => message.id === shown.messageId)!.text!.split("\n"),
      "",
      "**Milind:**", "", "Merge them", "Merge: 750, 739", "",
    ]);

    const exported = await (await fetch(`${base}/api/threads/${bot.threadId}/export?format=json`)).json() as { messages: Array<Record<string, any>> };
    expect(exported.messages.map((message) => message.kind)).toEqual(["text", "ui", "text"]);
    expect(exported.messages[1]).toMatchObject({ id: shown.messageId, ui: { version: 1, settled: { componentId: "send", label: "Merge them" } } });
    expect(exported.messages[2]).toMatchObject({ replyToId: shown.messageId });
  });

  it("names the download after the conversation, in its own letters", async () => {
    const store = new Store(() => sonnet);
    const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
    const { threadId } = store.createTask(bot.id, "Trợ lý đặt hàng")!;
    const base = await serve(store);
    for (const [format, extension] of [["markdown", "md"], ["json", "json"]]) {
      const answer = await fetch(`${base}/api/threads/${threadId}/export?format=${format}`);
      expect(contentDispositionFilename(answer.headers.get("content-disposition"))).toBe(`Trợ lý đặt hàng.${extension}`);
    }
  });
});
