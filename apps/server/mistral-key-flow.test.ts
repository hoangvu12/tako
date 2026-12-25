import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { fixtureApi } from "../../scripts/testing/preview-fixture.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";

let sends = 0;
const sendReply = (text: string) => `data: ${JSON.stringify({ choices: [{ index: 0, finish_reason: "tool_calls", delta: { tool_calls: [{ index: 0, id: `send-${++sends}`, type: "function",
  function: { name: "agents_send_message", arguments: JSON.stringify({ text, end_turn: true }) } }] } }] })}\n\ndata: [DONE]\n\n`;

it("Mistral keys persist, rotate, clear and reach real HTTP turns without leaking into public state", async () => {
  const received: string[] = [];
  let reply = 0;
  const provider = createServer(async (req, res) => {
    if (req.url === "/v1/models") {
      // Deliberately public: this must never be presented as authenticated.
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
      return;
    }
    if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
    const key = req.headers.authorization ?? "";
    let raw = "";
    for await (const chunk of req) raw += chunk;
    // the turn streams; the short acknowledgement written beside it does not, and gets SKIP
    const request = JSON.parse(raw) as { stream?: boolean; messages: Array<{ role: string; content?: unknown }> };
    const turn = request.stream !== false;
    const last = request.messages.at(-1);
    const asked = last?.role === "user" && String(last.content).includes("Reply briefly for the credential test.");
    if (turn && asked) received.push(key);
    if (!["Bearer fixture-first-key", "Bearer fixture-replacement-key"].includes(key)) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid fixture credential" } }));
      return;
    }
    if (!turn) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "SKIP" } }] }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(asked ? sendReply(`fixture reply ${++reply}`) : `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("fixture provider has no port");
  const mistralIsTheFixture = `const real = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.hostname === "127.0.0.1") return real(input, init);
      if (url.origin === "https://api.mistral.ai") return real("http://127.0.0.1:${address.port}" + url.pathname, init);
      return Promise.reject(new TypeError("fetch failed"));
    };`;
  const fixture = await launchRestartableServer({
    instances: { mistral: { driver: "mistral" } },
    env: { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(mistralIsTheFixture)}` },
  });
  const api = fixtureApi(fixture.url);
  const sse = await openSse(`${fixture.url}/api/events`);
  try {
    const missing = await fetch(`${fixture.url}/api/keys/test`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "mistral" }),
    });
    expect(missing.status).toBe(400);
    const status = await api("PUT", "/api/config", {
      mistral: { key: "fixture-first-key" },
    });
    expect(status.mistral.configured).toBe(true);
    expect(JSON.stringify(status)).not.toContain("fixture-first-key");
    expect(await api("POST", "/api/keys/test", { provider: "mistral" }))
      .toEqual({ ok: true, check: "models", models: ["fixture-model"], result: "works", model: "fixture-model" });
    for (const key of ["", "   ", 123]) {
      const response = await fetch(`${fixture.url}/api/keys/test`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "mistral", key }),
      });
      expect(response.status).toBe(400);
    }
    const { bot } = await api("POST", "/api/bots", {
      name: "Mistral fixture", modelSelection: { instanceId: "mistral", model: "fixture-model" },
    });
    const send = async (expectedReply: string) => {
      await api("POST", `/api/bots/${bot.id}/messages`, { text: "Reply briefly for the credential test." });
      const replyFrame = await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId
        && frame.message?.role === "bot" && frame.message?.text === expectedReply);
      const { bots } = await api("GET", "/api/bots?messages=10");
      const current = bots.find((candidate: { id: string }) => candidate.id === bot.id);
      // Tool cleanup may keep the turn busy after its reply: await a newer idle status before saving.
      if (current.busy) await sse.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && !frame.bot.busy
        && frame.seq > replyFrame.seq);
    };
    await send("fixture reply 1");
    // The first save installed an env value and created the runtime; a second must replace both.
    await api("PUT", "/api/config", { mistral: { key: "fixture-replacement-key" } });
    await send("fixture reply 2");
    expect(received).toEqual(["Bearer fixture-first-key", "Bearer fixture-replacement-key"]);
    const disk = JSON.parse(readFileSync(join(fixture.dataDir, "config.json"), "utf8"));
    expect(JSON.stringify(disk)).not.toContain("fixture-replacement-key");
    const cleared = await api("PUT", "/api/config", { mistral: { key: "" } });
    expect(cleared.mistral.configured).toBe(false);
    const { instances } = await api("GET", "/api/instances");
    expect(instances.find((instance: { instanceId: string }) => instance.instanceId === "mistral").snapshot.state).toBe("unavailable");
    const publicState = JSON.stringify([await api("GET", "/api/bots"), await api("GET", "/api/config"), sse.frames]);
    const logs = readFileSync(fixture.logPath, "utf8");
    for (const key of ["fixture-first-key", "fixture-replacement-key"]) {
      expect(publicState).not.toContain(key);
      expect(logs).not.toContain(key);
    }
  } finally {
    sse.close();
    await fixture.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
