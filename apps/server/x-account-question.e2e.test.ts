import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const NO_INTERNET = { NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9", NO_PROXY: "127.0.0.1,localhost" };

it.skipIf(process.platform === "win32")("never takes a typed yes for the X account question, and closes it when the person writes on", async () => {
  const tools = mkdtempSync(join(tmpdir(), "tako-x-question-")), binaryPath = join(tools, "agent-browser");
  writeFileSync(binaryPath, `#!/bin/sh\nif [ "$1" = session ] && [ "$2" = list ]; then printf '{"success":true,"data":{"sessions":[]}}'; fi\nexit 0\n`, { mode: 0o755 });
  const fixture = await launchVerificationServer(NO_INTERNET, undefined, undefined, { binaryPath, executablePath: join(tools, "chrome") }, { scripted: true });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    await api("PATCH", "/api/config", { features: { browser: true } });
    const { bot } = (await api("POST", "/api/bots", { name: "X question fixture" })).body;
    await api("PATCH", `/api/bots/${bot.id}`, { computer: "browser", xResearch: true });
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "x_search", arguments: { query: "low tide" } }], reply: "Done." } }));
    const send = (text: string) => api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text });
    const question = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages?limit=50`)).body.messages as any[]).find((message) => message.card?.tool === "x_search")?.card;
    await send("What do people on X say about low tide?");
    await expect.poll(async () => (await question())?.title, { timeout: 30_000 }).toBeTruthy();

    const { requestId } = await question();
    expect((await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow", typedYes: "yes" })).status).toBe(409);
    expect((await question()).answered).toBeUndefined();

    expect((await send("Never mind X, just tell me what you know.")).status).toBe(202);
    await expect.poll(async () => (await question()).answered, { timeout: 10_000 }).toBe("unavailable");
  } finally {
    await fixture.close();
    await removeTempDir(tools);
  }
}, 90_000);
