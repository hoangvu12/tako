import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
process.env.FAKE_CHAT_RETRY_SCALE = "0.001";

import type { SendTurnInput } from "../contracts.ts";
import { recordEvents } from "../testing/events.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { requestTooLargeMessage } from "../../../packages/shared/request-too-large.ts";
import { retryLine } from "../retry-line.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";

const NGINX_413 = "<html>\r\n<head><title>413 Request Entity Too Large</title></head>\r\n<body>\r\n<center><h1>413 Request Entity Too Large</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBv0AAAAASUVORK5CYII=";

describe("an OpenAI-compatible provider that refuses large requests", () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    vi.restoreAllMocks();
  });

  async function provider(refuse: (bytes: number) => { status: number; body: string } | null) {
    const requests: Array<{ bytes: number; messages: Array<{ role: string; content: unknown }> }> = [];
    const server = createServer(async (req, res) => {
      if (req.url === "/v1/models") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: [{ id: "fixture/vision-flash", name: "Fixture Flash" }] }));
        return;
      }
      const chunks: Buffer[] = [];
      if (req.method !== "POST") { res.writeHead(404); res.end(); return; }
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks);
      requests.push({ bytes: raw.length, messages: JSON.parse(raw.toString("utf8")).messages });
      const refusal = refuse(raw.length);
      if (refusal) {
        res.writeHead(refusal.status, { "content-type": "text/html" });
        res.end(refusal.body);
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("fixture did not bind TCP");
    const instance = await OpenAICompatDriver.create({
      instanceId: "size-limit", displayName: "Size limit fixture", enabled: true,
      config: OpenAICompatDriver.decodeConfig({ url: `http://127.0.0.1:${address.port}/v1`, apiKeyEnv: "FIXTURE_KEY", model: "fixture/vision-flash" }),
      environment: { FIXTURE_KEY: "synthetic-fixture-key" },
    });
    await instance.refreshModels?.();
    const recorder = recordEvents(instance.adapter);
    const directory = mkdtempSync(join(tmpdir(), "tako-size-limit-"));
    cleanups.push(async () => {
      recorder.stop();
      await instance.dispose();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await removeTempDir(directory);
    });
    const attachment = join(directory, "attached.png");
    writeFileSync(attachment, Buffer.from(PNG, "base64"));
    return {
      requests, recorder,
      run: async (input: Partial<SendTurnInput>) => {
        await instance.adapter.sendTurn({
          threadId: "size-limit", text: "Summarize our conversation.",
          images: [{ path: attachment, mime: "image/png", bytes: Buffer.from(PNG, "base64").length }], ...input,
        });
        return recorder.until((event) => event.type === "turn.completed");
      },
      errors: () => recorder.events.flatMap((event) => event.type === "runtime.error" ? [event.message] : []),
      retries: () => recorder.events.filter((event) => event.type === "turn.retrying"),
    };
  }

  const transcript = (count: number, bytes: number) => Array.from({ length: count }, (_, index) =>
    ({ role: index % 2 ? "assistant" as const : "user" as const, text: `earlier ${index} ${"x".repeat(bytes)}` }));
  const above = (limit: number) => (bytes: number) => bytes > limit ? { status: 413, body: NGINX_413 } : null;

  it("resends once with the oldest history dropped and finishes the turn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const limit = 40_000;
    const f = await provider(above(limit));
    const done = await f.run({ system: "Fixture system prompt.", transcript: transcript(20, 3_000) });
    expect(done).toMatchObject({ ok: true });
    expect(f.requests).toHaveLength(2);
    const [refused, resent] = f.requests;
    expect(refused!.bytes).toBeGreaterThan(limit);
    expect(resent!.bytes).toBeLessThanOrEqual(limit);
    expect(resent!.messages[0]).toEqual(refused!.messages[0]);
    expect(resent!.messages.at(-1)).toEqual(refused!.messages.at(-1));
    expect(resent!.messages.at(-1)).toMatchObject({ role: "user", content: [{ type: "text" }, { type: "image_url" }] });
    const kept = resent!.messages.slice(2, -1);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept).toEqual(refused!.messages.slice(-1 - kept.length, -1));
    expect(resent!.messages[1]).toMatchObject({ role: "assistant", content: expect.stringContaining("left out of this request to fit the provider's size limit") });
    expect(f.retries()).toEqual([expect.objectContaining({ attempt: 1, delayMs: 0, reason: "request_too_large" })]);
    expect(f.errors()).toEqual([]);
    const logged = warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("too large"));
    expect(logged).toEqual([expect.stringContaining(`refused a ${refused!.bytes}-byte request`)]);
    expect(logged[0]).toContain(`→ ${resent!.bytes} bytes, 22 → `);
    expect(logged[0]).not.toMatch(/earlier \d|Summarize|Fixture system/);
  });

  it("still resends smaller when the provider first refused the attached picture", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let first = true;
    const f = await provider((bytes) => {
      if (!first) return above(40_000)(bytes);
      first = false;
      return { status: 400, body: '{"error":{"message":"This model does not support image input"}}' };
    });
    const done = await f.run({ transcript: transcript(20, 3_000) });
    expect(f.errors()).toEqual([]);
    expect(done).toMatchObject({ ok: true });
    expect(f.requests).toHaveLength(3);
    expect(f.requests[2]!.messages.at(-1)).toEqual(f.requests[1]!.messages.at(-1));
    expect(f.requests[2]!.messages.at(-1)!.content).toContain("Summarize our conversation.");
  });

  it("fails with one plain message when the smaller resend is still too large", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = await provider(above(10_000));
    const done = await f.run({ system: `Fixture system prompt. ${"s".repeat(12_000)}`, transcript: transcript(6, 2_000) });
    expect(done).toMatchObject({ ok: false });
    expect(f.requests).toHaveLength(2);
    expect(f.requests[1]!.bytes).toBeLessThan(f.requests[0]!.bytes);
    expect(f.errors()).toEqual([requestTooLargeMessage("Fixture Flash")]);
  });

  it("does not resend when nothing but the system prompt and the message could shrink", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = await provider(above(10_000));
    const done = await f.run({ system: `Fixture system prompt. ${"s".repeat(12_000)}` });
    expect(done).toMatchObject({ ok: false });
    expect(f.requests).toHaveLength(1);
    expect(f.retries()).toEqual([]);
    expect(f.errors()).toEqual([requestTooLargeMessage("Fixture Flash")]);
  });

  it.each([
    [400, '{"error":{"message":"invalid model"}}', "upstream HTTP 400: invalid model"],
    [500, "Internal Server Error", "upstream HTTP 500: Internal Server Error"],
    [429, '{"error":{"message":"Rate limit reached for requests"}}', "upstream HTTP 429: Rate limit reached for requests"],
  ])("leaves an HTTP %i failure as it was, after the retries a transient one gets", async (status, body, message) => {
    const f = await provider(() => ({ status, body }));
    const done = await f.run({ transcript: transcript(20, 3_000) });
    expect(done).toMatchObject({ ok: false });
    expect(f.requests).toHaveLength(status === 400 ? 1 : status === 429 ? 4 : 3);
    expect(f.retries()).toHaveLength(status === 400 ? 0 : status === 429 ? 3 : 2);
    const counts = f.retries().map((event) => /\(attempt (\d+ of \d+)\)/.exec(retryLine(undefined, event))?.[1]);
    expect(counts).toEqual(status === 400 ? [] : status === 429 ? ["2 of 4", "3 of 4", "4 of 4"] : ["2 of 3", "3 of 3"]);
    expect(new Set(f.requests.map((request) => request.bytes)).size).toBe(1);
    expect(f.errors()).toEqual([message]);
  });
});
