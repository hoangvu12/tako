import { SERVER_DIR, ROOT, mintTestCapability, readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { openSse } from "./testing/sse.ts";
import { FILE_MAX_BYTES, IMAGE_MAX_BYTES } from "../../packages/shared/upload-limits.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";
import { PORT, BASE, WEBHOOK_BASE, deferredGate, slowConfig, home, staticDir, fakeClaudeDump, fakeClaudeApiError, setupAnswersFile, setupAnswersDump, stderr, api, releaseTurn, asPairedPerson, delayedJsonBody, claudePrompts, NO_DESKTOP, NO_DESKTOP_ROW, uploadAvatar, statusWithHeaders, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("reconciles durable working goal cards with scheduler truth after a restart", async () => {
    const { messages } = (await api("GET", "/api/threads/test-goal-restart-thread/messages")).body;
    expect(messages.find(
      (message: { id: string }) => message.id === "restarted-goal-card",
    )).toMatchObject({
      text: "Goal failed: Tako restarted before this goal finished.",
      goalRun: {
        status: "failed",
        detail: "Tako restarted before this goal finished.",
        turnCount: 2,
        finishedAt: expect.any(Number),
      },
    });
    expect(messages.find(
      (message: { id: string }) => message.id === "settled-routine-goal-card",
    )).toMatchObject({
      text: "Goal completed: The scheduled report shipped successfully.",
      goalRun: {
        status: "completed",
        detail: "The scheduled report shipped successfully.",
        turnCount: 3,
        finishedAt: 6,
      },
    });
  });

  it("attributes a paired person's message to them, and leaves the owner's own sends unstamped", async () => {
    const created = await api("POST", "/api/bots", {
      name: "Attribution",
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    const person = await asPairedPerson("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1");
    expect(person.label).toBe("Safari on Mac");
    const cleanup: string[] = [bot.id];
    try {

    const theirs = await person.call("POST", `/api/bots/${bot.id}/messages`, { text: "from the paired person" });
    expect(theirs.status).toBe(202);
    expect(theirs.body.message).toMatchObject({ role: "user", sender: { name: "Safari on Mac" } });

    // A message steers into a turn its engine is running; one sent while that turn is still being set up waits for it.
    await expect.poll(() => claudePrompts().some((line) => line.includes("from the paired person")), { timeout: 10_000 }).toBe(true);
    const steered = await person.call("POST", `/api/bots/${bot.id}/messages`, { text: "and one more" });
    expect(steered.status).toBe(202);
    expect(steered.body.message).toMatchObject({ steered: true, sender: { name: "Safari on Mac" } });

    // A second bot, so this owner send cannot be folded into the turn above by a steer.
    const second = await api("POST", "/api/bots", {
      name: "Attribution owner",
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(second.status).toBe(201);
    cleanup.push(second.body.bot.id);
    const mine = await api("POST", `/api/bots/${second.body.bot.id}/messages`, { text: "from the owner" });
    expect(mine.status).toBe(202);
    expect(mine.body.message.role).toBe("user");
    expect(mine.body.message.steered).toBeUndefined();
    expect(mine.body.message.sender).toBeUndefined();

    const bots = (await api("GET", "/api/bots?messages=30")).body.bots;
    const theirMessages = bots.find((b: any) => b.id === bot.id)?.messages ?? [];
    const myMessages = bots.find((b: any) => b.id === second.body.bot.id)?.messages ?? [];
    const personKey = theirMessages.find((m: any) => m.text === "from the paired person")?.sender?.id;
    expect(personKey).toMatch(/^p_[\w-]{22}$/);
    expect(theirMessages.find((m: any) => m.text === "from the paired person")?.sender).toEqual({ name: "Safari on Mac", id: personKey });
    expect(theirMessages.find((m: any) => m.text === "and one more")?.sender).toEqual({ name: "Safari on Mac", id: personKey });
    expect(myMessages.find((m: any) => m.text === "from the owner")?.sender).toBeUndefined();
    } finally {
      // Stop the fixture turns and remove the bots and session: anything left running fails a later test.
      for (const id of cleanup) {
        await api("POST", `/api/bots/${id}/interrupt`).catch(() => undefined);
        await api("DELETE", `/api/bots/${id}`).catch(() => undefined);
      }
      await person.call("DELETE", "/api/auth/session").catch(() => undefined);
    }
  });

  it("rejects non-loopback authorities while accepting IPv4 and IPv6 loopback forms", async () => {
    expect(await statusWithHeaders({ host: "example.com" })).toBe(403);
    // The reachability probe answers strangers with the app name; node's fetch drops a custom Host header, so http.request.
    const probe = await new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const req = request({ hostname: "127.0.0.1", port: PORT, path: "/api/health", headers: { host: "example.com" } }, (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(raw) }));
      });
      req.on("error", reject);
      req.end();
    });
    expect(probe.status).toBe(200);
    expect(probe.body).toEqual({ app: "tako" });
    expect(await statusWithHeaders({ origin: "https://example.com" })).toBe(403);
    expect(await statusWithHeaders({ host: `127.0.0.2:${PORT}` })).toBe(200);
    expect(await statusWithHeaders({ host: `[::1]:${PORT}` })).toBe(200);
    expect(await statusWithHeaders({ origin: `http://[::1]:${PORT}` })).toBe(200);
  });

  it("identifies itself on /api/health", async () => {
    const { status, body } = await api("GET", "/api/health");
    expect(status).toBe(200);
    expect(body.app).toBe("tako");
    expect(typeof body.pid).toBe("number");
    expect(body.static).toBe(true);
  });

  it("refuses a second live server that shares the same data directory", async () => {
    const contenderPort = await freePortBlock([0]);
    let contenderStderr = "";
    const contender = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: ROOT,
      env: {
        TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        TAKO_DATA_DIR: join(home, ".tako"),
        TAKO_PORT: String(contenderPort),
        TAKO_STATIC_DIR: staticDir,
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    contender.stderr!.on("data", (chunk) => (contenderStderr += chunk));

    try {
      const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("competing server did not exit")), 30_000);
        timer.unref?.();
        contender.once("close", (code, signal) => {
          clearTimeout(timer);
          resolve({ code, signal });
        });
      });
      expect(result.code).not.toBe(0);
      expect(result.signal).toBeNull();
      expect(contenderStderr).toMatch(/already using this data directory.*close the other instance first/i);
      expect((await api("GET", "/api/health")).status).toBe(200);
    } finally {
      await waitForExit(contender, { signal: "SIGTERM", graceMs: 1_000 });
    }
  }, 45_000);

  it("serves packaged UI assets and preserves API 404s", async () => {
    const root = await fetch(`${BASE}/`);
    expect(root.status).toBe(200);
    expect(root.headers.get("content-type")).toBe("text/html");
    expect(root.headers.get("cache-control")).toBe("no-cache");
    expect(await root.text()).toContain("Packaged Tako");

    const index = await fetch(`${BASE}/index.html`);
    expect(index.headers.get("cache-control")).toBe("no-cache");
    await index.arrayBuffer();

    const manifest = await fetch(`${BASE}/manifest.webmanifest`, { headers: { host: "workspace.example.test" } });
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("content-type")).toBe("application/manifest+json");
    expect(await manifest.json()).toMatchObject({ display: "standalone" });

    const asset = await fetch(`${BASE}/assets/smoke.css`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toBe("text/css");
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await asset.text()).toContain("color: white");
    // That holds only while every /assets/ file is Vite-hashed; an unhashed public/assets/ file would be pinned too.
    expect(existsSync(join(ROOT, "apps", "web", "public", "assets"))).toBe(false);

    const spa = await fetch(`${BASE}/settings/desktop`);
    expect(spa.status).toBe(200);
    expect(spa.headers.get("content-type")).toBe("text/html");
    expect(spa.headers.get("cache-control")).toBe("no-cache");
    expect(await spa.text()).toContain("Packaged Tako");

    const missingChunk = await fetch(`${BASE}/assets/missing-abc123.js`);
    expect(missingChunk.status).toBe(200);
    expect(missingChunk.headers.get("content-type")).toBe("text/html");
    expect(missingChunk.headers.get("cache-control")).toBe("no-cache");
    await missingChunk.arrayBuffer();

    const unknownApi = await api("GET", "/api/not-a-real-route");
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.body.error).toContain("/api/not-a-real-route");
  });

  it("rejects malformed and oversized JSON bodies without hanging", async () => {
    const malformed = await fetch(`${BASE}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: "invalid JSON body" });

    const oversized = await fetch(`${BASE}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ profile: { name: "x".repeat(1_000_001) } }),
    });
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toEqual({ error: "body too large" });

    expect((await fetch(`${BASE}/api/health`)).status).toBe(200);
  });

  it("rejects non-object bot create bodies without writing records", async () => {
    const before = await api("GET", "/api/bots?messages=0");
    for (const body of ["null", "[]"]) {
      const response = await fetch(`${BASE}/api/bots`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: expect.stringMatching(/JSON object/) });
    }
    const after = await api("GET", "/api/bots?messages=0");
    expect(after.body.bots).toHaveLength(before.body.bots.length);
  });

  it("rejects null and array task and bot mutation bodies", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const routes = [
        ["PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`],
        ["PATCH", `/api/bots/${bot.id}`],
      ] as const;
      for (const [method, path] of routes) {
        for (const body of ["null", "[]"]) {
          const response = await fetch(`${BASE}${path}`, {
            method,
            headers: { "content-type": "application/json" },
            body,
          });
          expect(response.status).toBe(400);
          expect(await response.json()).toEqual({ error: "body must be a JSON object" });
        }
      }
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("describes the configured fleet, shadows included", async () => {
    const { status, body } = await api("GET", "/api/instances");
    expect(status).toBe(200);
    const ghost = body.instances.find((instance: { instanceId: string }) => instance.instanceId === "ghost");
    expect(ghost).toMatchObject({
      instanceId: "ghost",
      driverKind: "not-a-real-driver",
      displayName: "Ghost",
      snapshot: { state: "unavailable" },
    });
    expect(ghost.snapshot.reason).toContain("not-a-real-driver");
    expect(body.instances).toContainEqual(expect.objectContaining({
      instanceId: "claude",
      driverKind: "claudeAgent",
      displayName: "Fixture Claude",
    }));
  });

  it("searches transcripts and exports a conversation", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    // every new bot opens with a seeded greeting, a known searchable string
    const hits = await api("GET", "/api/search?q=on%20your%20plate");
    expect(hits.status).toBe(200);
    const hit = hits.body.hits.find((h: { botId?: string }) => h.botId === bot.id);
    expect(hit).toMatchObject({
      botId: bot.id,
      threadId: bot.threadId,
      name: bot.name,
      kind: "text",
      onActivePath: true,
    });
    expect(hit.snippet.toLowerCase()).toContain("on your plate");
    expect(hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength).toLowerCase()).toBe("on your plate");
    expect((await api("GET", "/api/search?q=")).body.hits).toEqual([]);
    const scoped = await api("GET", `/api/search?q=what%20would%20you%20like&threadId=${bot.threadId}`);
    expect(scoped.status).toBe(200);
    expect(scoped.body.hits.every((candidate: { threadId: string }) => candidate.threadId === bot.threadId)).toBe(true);
    expect((await api("GET", "/api/search?q=hello&threadId=missing-thread")).status).toBe(404);

    const markdown = await fetch(`${BASE}/api/threads/${bot.threadId}/export`);
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get("content-type")).toContain("text/markdown");
    expect(markdown.headers.get("content-disposition")).toContain("attachment");
    const text = await markdown.text();
    expect(text).toContain("What's on your plate");

    const asJson = await api("GET", `/api/threads/${bot.threadId}/export?format=json`);
    expect(asJson.status).toBe(200);
    expect(asJson.body.messages.length).toBeGreaterThan(0);
    expect(JSON.stringify(asJson.body)).not.toContain('"png"');
    expect((await api("GET", `/api/threads/${bot.threadId}/export?format=pdf`)).status).toBe(400);
    expect((await api("GET", "/api/threads/nope/export")).status).toBe(404);

    const pin = await api("PATCH", `/api/bots/${bot.id}`, { pinnedMessageId: "msg-abc_123" });
    expect(pin.status).toBe(200);
    expect(pin.body.bot).toMatchObject({ pinnedMessageId: "msg-abc_123" });
    const repin = await api("PATCH", `/api/bots/${bot.id}`, { pinnedMessageId: "msg-second" });
    expect(repin.body.bot).toMatchObject({ pinnedMessageId: "msg-second" });
    expect((await api("PATCH", `/api/bots/${bot.id}`, { pinnedMessageId: "not an id!" })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { pinnedMessageId: 42 })).status).toBe(400);
    const unpinned = await api("PATCH", `/api/bots/${bot.id}`, { pinnedMessageId: null });
    expect(unpinned.status).toBe(200);
    expect(unpinned.body.bot).not.toHaveProperty("pinnedMessageId");

    await api("DELETE", `/api/bots/${bot.id}`);
    const after = await api("GET", "/api/search?q=nice%20to%20meet");
    expect(after.body.hits.find((h: { botId?: string }) => h.botId === bot.id)).toBeUndefined();
  });

  it("creates, patches, and deletes a bot", async () => {
    const created = await api("POST", "/api/bots");
    expect(created.status).toBe(201);
    const bot = created.body.bot;

    const patched = await api("PATCH", `/api/bots/${bot.id}`, { name: "Renamed", pinned: true });
    expect(patched.status).toBe(200);
    expect(patched.body.bot).toMatchObject({ name: "Renamed", pinned: true });

    const missing = await api("PATCH", "/api/bots/does-not-exist", { name: "x" });
    expect(missing.status).toBe(404);

    expect((await api("PATCH", `/api/bots/${bot.id}`, { name: "N".repeat(101) })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { name: "   " })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { title: "T".repeat(201) })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { description: "D".repeat(4001) })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { description: 7 })).status).toBe(400);

    expect((await api("PATCH", `/api/bots/${bot.id}`, { composio: "yes" })).status).toBe(400);
    const gated = await api("PATCH", `/api/bots/${bot.id}`, { composio: false });
    expect(gated.status).toBe(200);

    const granted = await api("PATCH", `/api/bots/${bot.id}`, {
      connectorTools: { gmail: { tools: ["GMAIL_SEND_EMAIL", "GMAIL_SEND_EMAIL"] }, github: { tools: "*" } },
    });
    expect(granted.status).toBe(200);
    expect(granted.body.bot.connectorTools).toEqual({ gmail: { tools: ["GMAIL_SEND_EMAIL"] }, github: { tools: "*" } });
    expect((await api("PATCH", `/api/bots/${bot.id}`, { connectorTools: { gmail: { tools: [] } } })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { connectorTools: { Gmail: { tools: "*" } } })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { connectorTools: { gmail: { tools: "*", accountId: "x" } } })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { connectorTools: "gmail" })).status).toBe(400);
    const grantsCleared = await api("PATCH", `/api/bots/${bot.id}`, { connectorTools: null });
    expect(grantsCleared.status).toBe(200);
    expect(grantsCleared.body.bot.connectorTools).toBeUndefined();

    const sectioned = await api("PATCH", `/api/bots/${bot.id}`, { section: "  Research  " });
    expect(sectioned.status).toBe(200);
    expect(sectioned.body.bot).toMatchObject({ section: "Research" });
    expect((await api("PATCH", `/api/bots/${bot.id}`, { section: 7 })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { section: "S".repeat(61) })).status).toBe(400);
    const cleared = await api("PATCH", `/api/bots/${bot.id}`, { section: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.bot).not.toHaveProperty("section");
    const clearedEmpty = await api("PATCH", `/api/bots/${bot.id}`, { section: "   " });
    expect(clearedEmpty.status).toBe(200);
    expect(clearedEmpty.body.bot).not.toHaveProperty("section");

    expect(gated.body.bot.composio).toBe(false);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { composio: true })).body.bot.composio).toBe(true);

    const deleted = await api("DELETE", `/api/bots/${bot.id}`);
    expect(deleted.status).toBe(200);
    const after = await api("GET", "/api/bots");
    expect(after.body.bots.find((b: { id: string }) => b.id === bot.id)).toBeUndefined();
  });

  it("saves, serves, and guards image attachments", async () => {
    // a real 1x1 PNG so the bytes round-trip intact
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );

    const wrongType = await fetch(`${BASE}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "not an image",
    });
    expect(wrongType.status).toBe(400);

    // a PNG whose first byte was decoded as UTF-8 text on the way, as a phone sent one
    const damaged = await fetch(`${BASE}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(Buffer.from("\xef\xbf\xbdPNG\r\n\x1a\n0000", "latin1")),
    });
    expect(damaged.status).toBe(400);
    expect(((await damaged.json()) as { error: string }).error).toMatch(/damaged/);

    // a real picture under the wrong label is kept as what it is
    const relabelled = await fetch(`${BASE}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: new Uint8Array(png),
    });
    expect(relabelled.status).toBe(201);
    expect(((await relabelled.json()) as { mime: string; path: string })).toMatchObject({ mime: "image/png", path: expect.stringMatching(/\.png$/) });

    const saved = await fetch(`${BASE}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(png),
    });
    expect(saved.status).toBe(201);
    const { path: savedPath, mime, bytes } = (await saved.json()) as { path: string; mime: string; bytes: number };
    expect(mime).toBe("image/png");
    expect(bytes).toBe(png.byteLength);
    expect(savedPath).toContain("attachments");

    const name = savedPath.split(/[\\/]/).pop();
    const served = await fetch(`${BASE}/api/attachments/${name}`);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await served.arrayBuffer()).equals(png)).toBe(true);

    const traversal = await fetch(`${BASE}/api/attachments/..%2F..%2Fconfig.json`);
    expect(traversal.status).toBe(404);
    const unknown = await fetch(`${BASE}/api/attachments/00000000-0000-0000-0000-000000000000.png`);
    expect(unknown.status).toBe(404);

    const tooBig = await fetch(`${BASE}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Buffer.alloc(IMAGE_MAX_BYTES + 1),
    });
    expect(tooBig.status).toBe(413);

    const uploadId = "11111111-1111-4111-8111-111111111111";
    const idempotent = await fetch(`${BASE}/api/attachments?uploadId=${uploadId}`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(png),
    });
    expect(idempotent.status).toBe(201);
    const idempotentResult = (await idempotent.json()) as { path: string };
    const retry = await fetch(`${BASE}/api/attachments?uploadId=${uploadId}`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(png),
    });
    expect(retry.status).toBe(201);
    expect((await retry.json() as { path: string }).path).toBe(idempotentResult.path);

    const conflictingRetry = await fetch(`${BASE}/api/attachments?uploadId=${uploadId}`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array([...png, 0]),
    });
    expect(conflictingRetry.status).toBe(409);

    const malformedId = await fetch(`${BASE}/api/attachments?uploadId=..%2Fescape`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(png),
    });
    expect(malformedId.status).toBe(400);
  });

  it("serves audio attachments with single-range 206s and keeps images full", async () => {
    // Seeded the way the voice-note route saves one, under a generated-style name.
    const audio = Buffer.from("0123456789abcdefghij");
    const audioName = "voice-note-range-fixture.mp3";
    mkdirSync(join(home, ".tako", "attachments"), { recursive: true });
    writeFileSync(join(home, ".tako", "attachments", audioName), audio);
    const size = audio.byteLength;

    const bounded = await fetch(`${BASE}/api/attachments/${audioName}`, { headers: { range: "bytes=2-7" } });
    expect(bounded.status).toBe(206);
    expect(bounded.headers.get("content-type")).toBe("audio/mpeg");
    expect(bounded.headers.get("content-range")).toBe(`bytes 2-7/${size}`);
    expect(bounded.headers.get("content-length")).toBe("6");
    expect(Buffer.from(await bounded.arrayBuffer()).equals(audio.subarray(2, 8))).toBe(true);

    const openEnded = await fetch(`${BASE}/api/attachments/${audioName}`, { headers: { range: "bytes=12-" } });
    expect(openEnded.status).toBe(206);
    expect(openEnded.headers.get("content-range")).toBe(`bytes 12-${size - 1}/${size}`);
    expect(Buffer.from(await openEnded.arrayBuffer()).equals(audio.subarray(12))).toBe(true);

    const suffix = await fetch(`${BASE}/api/attachments/${audioName}`, { headers: { range: "bytes=-4" } });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("content-range")).toBe(`bytes ${size - 4}-${size - 1}/${size}`);
    expect(Buffer.from(await suffix.arrayBuffer()).equals(audio.subarray(size - 4))).toBe(true);

    const pastEof = await fetch(`${BASE}/api/attachments/${audioName}`, { headers: { range: `bytes=${size}-` } });
    expect(pastEof.status).toBe(416);
    expect(pastEof.headers.get("content-range")).toBe(`bytes */${size}`);

    for (const bad of ["bytes=0-1,3-4", "bytes=x-y", "chunks=0-9"]) {
      const ignored = await fetch(`${BASE}/api/attachments/${audioName}`, { headers: { range: bad } });
      expect(ignored.status).toBe(200);
      expect(Buffer.from(await ignored.arrayBuffer()).equals(audio)).toBe(true);
    }

    const plain = await fetch(`${BASE}/api/attachments/${audioName}`);
    expect(plain.status).toBe(200);
    expect(Buffer.from(await plain.arrayBuffer()).equals(audio)).toBe(true);

    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const saved = await fetch(`${BASE}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(png),
    });
    const imageName = ((await saved.json()) as { path: string }).path.split(/[\\/]/).pop()!;
    const imageWithRange = await fetch(`${BASE}/api/attachments/${imageName}`, { headers: { range: "bytes=0-4" } });
    expect(imageWithRange.status).toBe(200);
    expect(imageWithRange.headers.get("content-range")).toBeNull();
    expect(Buffer.from(await imageWithRange.arrayBuffer()).equals(png)).toBe(true);
  });

  it("streams shared documents safely into the local attachments directory", async () => {
    const contents = Buffer.from("name,score\nAda,10\n");
    const saved = await fetch(`${BASE}/api/files?name=${encodeURIComponent("scores.exe")}`, {
      method: "POST",
      headers: { "content-type": "text/csv; charset=utf-8" },
      body: contents,
    });
    expect(saved.status).toBe(201);
    const result = (await saved.json()) as { path: string; name: string; mime: string; bytes: number };
    expect(result).toMatchObject({ name: "scores.csv", mime: "text/csv", bytes: contents.byteLength });
    expect(result.path).toMatch(/[\\/]attachments[\\/][0-9a-f-]+\.csv$/);
    expect(readFileSync(result.path).equals(contents)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(dirname(result.path)).mode & 0o777).toBe(0o700);
      expect(statSync(result.path).mode & 0o777).toBe(0o600);
    }

    const unsupported = await fetch(`${BASE}/api/files?name=payload.zip`, {
      method: "POST",
      headers: { "content-type": "application/zip" },
      body: Buffer.from("archive"),
    });
    expect(unsupported.status).toBe(400);

    const missingName = await fetch(`${BASE}/api/files`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: Buffer.from("hello"),
    });
    expect(missingName.status).toBe(400);

    for (const name of ["..%2F..%2Fsecret.txt", "..%5C..%5Csecret.txt", "..%252F..%252Fsecret.txt"]) {
      const traversal = await fetch(`${BASE}/api/files?name=${name}`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: Buffer.from("hello"),
      });
      expect(traversal.status, name).toBe(400);
    }

    const empty = await fetch(`${BASE}/api/files?name=empty.pdf`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: Buffer.alloc(0),
    });
    expect(empty.status).toBe(400);

    const tooBig = await fetch(`${BASE}/api/files?name=large.pdf`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: Buffer.alloc(FILE_MAX_BYTES + 1),
    });
    expect(tooBig.status).toBe(413);

    const uploadId = "22222222-2222-4222-8222-222222222222";
    const first = await fetch(`${BASE}/api/files?name=notes.txt&uploadId=${uploadId}`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: Buffer.from("retry-safe"),
    });
    expect(first.status).toBe(201);
    const firstResult = (await first.json()) as { path: string };
    const retry = await fetch(`${BASE}/api/files?name=notes.txt&uploadId=${uploadId}`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: Buffer.from("retry-safe"),
    });
    expect(retry.status).toBe(201);
    expect((await retry.json() as { path: string }).path).toBe(firstResult.path);

    const conflictingRetry = await fetch(`${BASE}/api/files?name=notes.txt&uploadId=${uploadId}`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: Buffer.from("different"),
    });
    expect(conflictingRetry.status).toBe(409);

    const malformedId = await fetch(`${BASE}/api/files?name=notes.txt&uploadId=not-a-uuid`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: Buffer.from("hello"),
    });
    expect(malformedId.status).toBe(400);
  });

  it("persists only app-owned bot avatars and supported crop shapes", async () => {
    const created = await api("POST", "/api/bots");
    const bot = created.body.bot;
    const avatarUrl = await uploadAvatar("image/webp");

    const saved = await api("PATCH", `/api/bots/${bot.id}`, { avatarUrl, avatarCrop: "rounded" });
    expect(saved.status).toBe(200);
    expect(saved.body.bot).toMatchObject({ avatarUrl, avatarCrop: "rounded" });

    expect((await api("PATCH", `/api/bots/${bot.id}`, {
      avatarUrl: "https://tracker.example/avatar.png",
    })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, {
      avatarUrl: "/api/attachments/123e4567-e89b-12d3-a456-426614174000.webp",
    })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { avatarCrop: "hexagon" })).status).toBe(400);

    const cleared = await api("PATCH", `/api/bots/${bot.id}`, { avatarUrl: null, avatarCrop: "mascot" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.bot.avatarUrl).toBeNull();
    expect(cleared.body.bot.avatarCrop).toBe("mascot");
  });

  it("limits paired profile writes to validated profile fields and broadcasts the result", async () => {
    const created = await api("POST", "/api/bots");
    const bot = created.body.bot;
    const avatarUrl = await uploadAvatar();
    const stream = await openSse(`${BASE}/api/events`);
    try {
      await stream.until((frame) => frame.kind === "hello");
      const saved = await api("PATCH", `/api/bots/${bot.id}/profile`, {
        name: "Paired Profile",
        title: "Mobile-safe agent",
        description: "Only profile data crosses this boundary.",
        notifications: false,
        avatarUrl,
        avatarCrop: "circle",
        voice: "voice_fixture",
        speakReplies: true,
      });
      expect(saved.status).toBe(200);
      expect(saved.body.bot).toMatchObject({
        name: "Paired Profile",
        title: "Mobile-safe agent",
        description: "Only profile data crosses this boundary.",
        notifications: false,
        avatarUrl,
        avatarCrop: "circle",
        voice: "voice_fixture",
        speakReplies: true,
      });
      const frame = await stream.until(
        (candidate) => candidate.kind === "bot" && candidate.bot?.id === bot.id,
      );
      expect(frame.bot).toMatchObject({ id: bot.id, avatarUrl, avatarCrop: "circle" });

      for (const invalid of [
        { color: "red" },
        { avatarUrl: "https://tracker.example/avatar.png" },
        { avatarUrl: "/api/attachments/123e4567-e89b-12d3-a456-426614174000.png" },
        { avatarCrop: "hexagon" },
        { name: 42 },
        { notifications: "yes" },
        { voice: null },
        { speakReplies: 1 },
      ]) {
        expect((await api("PATCH", `/api/bots/${bot.id}/profile`, invalid)).status).toBe(400);
      }

      const cleared = await api("PATCH", `/api/bots/${bot.id}/profile`, {
        avatarUrl: null,
        avatarCrop: "mascot",
        voice: "",
        speakReplies: false,
      });
      expect(cleared.status).toBe(200);
      expect(cleared.body.bot).toMatchObject({
        avatarUrl: null,
        avatarCrop: "mascot",
        voice: "",
        speakReplies: false,
      });
    } finally {
      stream.close();
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("starts new bots with the workspace's new-bot effort unless they choose their own", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    expect(claude.capabilities.effortLevels).toEqual(expect.arrayContaining(["low", "high"]));
    const selection = { instanceId: claude.instanceId, model: claude.models.default };
    const created: string[] = [];
    try {
      const saved = await api("PATCH", "/api/config", { newBots: { effort: "high" } });
      expect(saved.status).toBe(200);
      expect(saved.body.newBots).toEqual({ effort: "high" });
      expect((await api("GET", "/api/config")).body.newBots).toEqual({ effort: "high" });
      const defaulted = (await api("POST", "/api/bots", { modelSelection: selection })).body.bot;
      const chosen = (await api("POST", "/api/bots", { modelSelection: { ...selection, effort: "low" } })).body.bot;
      created.push(defaulted.id, chosen.id);
      expect(defaulted.modelSelection).toEqual({ ...selection, effort: "high" });
      expect(chosen.modelSelection).toEqual({ ...selection, effort: "low" });
      const thread = await api("POST", `/api/bots/${defaulted.id}/tasks`, { title: "Next" });
      expect(thread.body.task.modelSelection).toEqual({ ...selection, effort: "high" });

      expect((await api("PATCH", "/api/config", { newBots: { effort: null } })).body.newBots).toEqual({});
      const plain = (await api("POST", "/api/bots", { modelSelection: selection })).body.bot;
      created.push(plain.id);
      expect(plain.modelSelection).toEqual(selection);
    } finally {
      await api("PATCH", "/api/config", { newBots: { effort: null } });
      for (const id of created) await api("DELETE", `/api/bots/${id}`);
    }
  });

  it("offers every effort level Claude takes, and a bot keeps the one picked", async () => {
    const levels = ["low", "medium", "high", "xhigh", "max"];
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    expect(claude.capabilities.effortLevels).toEqual(levels);
    const selection = { instanceId: claude.instanceId, model: claude.models.default };
    const { bot } = (await api("POST", "/api/bots", { modelSelection: selection })).body;
    try {
      for (const effort of levels) {
        const picked = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { ...selection, effort } });
        expect(picked.status, effort).toBe(200);
        const { bots } = (await api("GET", "/api/bots")).body;
        expect(bots.find((one: { id: string }) => one.id === bot.id).modelSelection).toEqual({ ...selection, effort });
      }
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("updates a paired bot's model, persists it, broadcasts it, and clears effort", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    expect(claude).toMatchObject({
      snapshot: { state: "available" },
      capabilities: { effortLevels: expect.arrayContaining(["high"]) },
    });
    const selection = { instanceId: claude.instanceId, model: claude.models.default };
    const bot = (await api("POST", "/api/bots", {
      modelSelection: selection,
      requireAvailableModel: true,
    })).body.bot;
    const stream = await openSse(`${BASE}/api/events`);
    try {
      await stream.until((frame) => frame.kind === "hello");
      const saved = await api("PATCH", `/api/bots/${bot.id}/model`, {
        ...selection,
        effort: "high",
      });
      expect(saved.status).toBe(200);
      expect(saved.body.bot.modelSelection).toEqual({ ...selection, effort: "high" });
      expect(saved.body.bot).not.toHaveProperty("resumeCursors");

      const setFrame = await stream.until(
        (frame) => frame.kind === "bot" &&
          frame.bot?.id === bot.id &&
          frame.bot?.modelSelection?.effort === "high",
      );
      expect(setFrame.bot.modelSelection).toEqual({ ...selection, effort: "high" });
      const afterSet = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(afterSet.modelSelection).toEqual({ ...selection, effort: "high" });

      const cleared = await api("PATCH", `/api/bots/${bot.id}/model`, selection);
      expect(cleared.status).toBe(200);
      expect(cleared.body.bot.modelSelection).toEqual(selection);
      const clearFrame = await stream.until(
        (frame) => frame.kind === "bot" &&
          frame.bot?.id === bot.id &&
          frame.bot?.modelSelection?.model === selection.model &&
          frame.bot?.modelSelection?.effort === undefined,
      );
      expect(clearFrame.bot.modelSelection).toEqual(selection);
      const afterClear = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(afterClear.modelSelection).toEqual(selection);
    } finally {
      stream.close();
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("keeps paired model writes inside the live catalog and exact request shape", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    const selection = { instanceId: claude.instanceId, model: claude.models.default };
    const bot = (await api("POST", "/api/bots", {
      modelSelection: selection,
      requireAvailableModel: true,
    })).body.bot;
    try {
      const cases: Array<{ body: unknown; error: RegExp }> = [
        { body: { instanceId: "missing", model: "anything" }, error: /instance "missing" is unavailable; no instance offers "anything"/i },
        { body: { instanceId: "missing", model: selection.model }, error: new RegExp(`is offered by instance "${selection.instanceId}"`) },
        { body: { ...selection, model: `${selection.model}-not-offered` }, error: /not offered/i },
        { body: { ...selection, effort: "turbo" }, error: /not recognized/i },
        { body: { ...selection, effort: "none" }, error: /not offered/i },
        { body: { instanceId: selection.instanceId }, error: /modelSelection\.model/i },
        { body: { ...selection, approvals: "read-only" }, error: /unsupported model field: approvals/i },
      ];
      for (const testCase of cases) {
        const rejected = await api("PATCH", `/api/bots/${bot.id}/model`, testCase.body);
        expect(rejected.status).toBe(400);
        expect(rejected.body.error).toMatch(testCase.error);
      }

      for (const raw of ["null", "[]"]) {
        const rejected = await fetch(`${BASE}/api/bots/${bot.id}/model`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: raw,
        });
        expect(rejected.status).toBe(400);
      }
      expect((await api("PATCH", "/api/bots/no-such-bot/model", selection)).status).toBe(404);

      const after = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(after.modelSelection).toEqual(selection);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("takes a model pick mid-reply for the next message, leaving the running turn on its own model", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    const from = claude.models.default as string;
    const to = (claude.models.options as Array<{ id: string; custom?: boolean }>).find((option) => option.id !== from && !option.custom)!.id;
    const bot = (await api("POST", "/api/bots", { modelSelection: { instanceId: "claude", model: from }, requireAvailableModel: true })).body.bot;
    const stored = async () => (await api("GET", "/api/bots?messages=50")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id);
    try {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "write me a long answer" })).status).toBe(202);
      await expect.poll(async () => (await stored())?.busy).toBe(true);
      const running = await readJsonFileWhenReady<{ argv: string[] }>(fakeClaudeDump);
      expect(running.argv[running.argv.indexOf("--model") + 1]).toBe(from);

      // an ordinary pick still waits for the turn; the picker's next-turn pick lands now
      const path = `/api/bots/${bot.id}/tasks/${bot.threadId}`;
      expect((await api("PATCH", path, { modelSelection: { instanceId: "claude", model: to } })).status).toBe(409);
      const picked = await api("PATCH", path, { modelSelection: { instanceId: "claude", model: to }, updateBotDefault: true, nextTurn: true });
      expect(picked.status).toBe(200);
      expect(picked.body.bot.modelSelection.model).toBe(to);
      expect((await api("PATCH", path, { title: "x", nextTurn: true })).status).toBe(400);

      // the running turn is untouched: still working, nothing stopped or restarted, and it ends with its own reply
      const during = await stored();
      expect(during.busy).toBe(true);
      expect(during.messages.some((message: { kind: string; tool?: { name: string } }) => message.kind === "activity" && message.tool?.name.startsWith("stopped:"))).toBe(false);
      await releaseTurn(bot.id);
      const after = await stored();
      expect(after.messages.filter((message: { role: string; kind: string }) => message.role === "bot" && message.kind === "text").at(-1).text).toBe("released");
      expect(after.messages.some((message: { kind: string; tool?: { name: string } }) => message.kind === "activity" && message.tool?.name.startsWith("stopped:"))).toBe(false);

      // the next message is the first on the new model
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "and now?" })).status).toBe(202);
      await expect.poll(async () => (await stored())?.busy).toBe(true);
      const next = await readJsonFileWhenReady<{ argv: string[] }>(fakeClaudeDump);
      expect(next.argv[next.argv.indexOf("--model") + 1]).toBe(to);
      await releaseTurn(bot.id);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("refuses paired model changes while the bot is working", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    const selection = { instanceId: claude.instanceId, model: claude.models.default };
    const bot = (await api("POST", "/api/bots", {
      modelSelection: selection,
      requireAvailableModel: true,
    })).body.bot;
    try {
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "keep running" })).status).toBe(202);
      await expect.poll(async () => {
        const current = (await api("GET", "/api/bots?messages=0")).body.bots.find(
          (candidate: { id: string }) => candidate.id === bot.id,
        );
        return current?.busy;
      }).toBe(true);

      const blocked = await api("PATCH", `/api/bots/${bot.id}/model`, {
        ...selection,
        effort: "high",
      });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toMatch(/working.*stop it before changing models/i);
      const unchanged = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(unchanged.modelSelection).toEqual(selection);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await expect.poll(async () => {
        const current = (await api("GET", "/api/bots?messages=0")).body.bots.find(
          (candidate: { id: string }) => candidate.id === bot.id,
        );
        return current?.busy;
      }, { timeout: 5_000 }).toBe(false);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("keeps the rest of a duplicate's fields when the source engine is offline", async () => {
    // "ghost" is an unknown driver, so the level cannot be verified; that must not cost the copy the rest of the request.
    const copy = (await api("POST", "/api/bots")).body.bot;

    const patched = await api("PATCH", `/api/bots/${copy.id}`, {
      name: "Reviewer copy",
      title: "Reviewer",
      description: "reads diffs",
      modelSelection: { instanceId: "ghost", model: "ghost-1", effort: "xhigh" },
    });

    expect(patched.status).toBe(200);
    expect(patched.body.bot).toMatchObject({
      name: "Reviewer copy",
      title: "Reviewer",
      description: "reads diffs",
      modelSelection: { instanceId: "ghost", model: "ghost-1", effort: "xhigh" },
    });
  });

  it("rejects an unknown effort value even while the engine is offline", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const patched = await api("PATCH", `/api/bots/${bot.id}`, {
      modelSelection: { instanceId: "ghost", model: "ghost-1", effort: "turbo" },
    });

    expect(patched.status).toBe(400);
    expect(patched.body.error).toContain("not recognized");
  });

  it("buzzes when a turn dies before it can start", async () => {
    let botId: string | undefined;
    let stream: Awaited<ReturnType<typeof openSse>> | undefined;
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, { toolScope: NO_DESKTOP })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "cloud" })).status).toBe(200);
      stream = await openSse(`${BASE}/api/events`);
      await stream.until((frame) => frame.kind === "hello");
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "go" })).status).toBe(202);
      const buzz = await stream.until(
        (frame) => frame.kind === "notify" && frame.notification?.kind === "turn-failed",
        5_000,
      );
      expect(buzz.notification).toMatchObject({
        botId: bot.id,
        threadId: bot.threadId,
        title: `${bot.name} couldn't start`,
      });
      expect(String(buzz.notification.body)).toContain(NO_DESKTOP_ROW);

      await expect.poll(async () => {
        const current = (await api("GET", "/api/bots?messages=20")).body.bots
          .find((candidate: { id: string }) => candidate.id === bot.id);
        return Boolean(current?.messages.at(-1)?.tool?.name?.startsWith("error: "));
      }).toBe(true);
    } finally {
      stream?.close();
      if (botId) await api("DELETE", `/api/bots/${botId}`);
    }
  });

  it("shows a card continuation that cannot start as the root's failed turn, without buzzing twice", async () => {
    let botId: string | undefined;
    let stream: Awaited<ReturnType<typeof openSse>> | undefined;
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      stream = await openSse(`${BASE}/api/events`);
      await stream.until((frame) => frame.kind === "hello");

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "stay active" })).status).toBe(202);
      const dump = await readJsonFileWhenReady<{
        mcpConfig: { mcpServers: { agents: { env: { TAKO_COMMS_TOKEN: string } } } };
      }>(fakeClaudeDump);
      const token = agentsEnv(dump.mcpConfig.mcpServers.agents).TAKO_COMMS_TOKEN;
      const requested = await fetch(`${BASE}/api/internal/request-credential`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          credentialId: "fishAudioKey",
          reason: "needed for the task",
        }),
      });
      expect(requested.status).toBe(201);
      const { messageId } = (await requested.json()) as { messageId: string };
      const directState = (await api("GET", "/api/bots?messages=20")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id);
      const directCard = directState?.messages
        .find((message: { id: string }) => message.id === messageId);
      expect(directCard).toMatchObject({
        kind: "secret",
        text: "Securely provide the Fish Audio API key from Tako on your phone or computer. It is never added to chat.",
      });
      expect(directCard.secret.description).toContain(
        `${bot.name} can use it but never read it back.`,
      );
      expect(directCard).not.toHaveProperty("from");

      const encryptedEnvelope = {
        version: 1,
        threadId: bot.threadId,
        keyId: "A".repeat(22),
        deviceId: "phone-1",
        target: "fishAudioKey",
        requestKey: directCard.secret.requestKey,
        encapsulatedKey: "A".repeat(87),
        ciphertext: "A".repeat(23),
      };
      const directProvision = await fetch(
        `${BASE}/api/bots/${bot.id}/secret-cards/${messageId}/provide`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(encryptedEnvelope),
        },
      );
      expect(directProvision.status).toBe(403);

      const developmentProvision = await fetch(
        `${BASE}/api/bots/${bot.id}/secret-cards/${messageId}/provide`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-tako-companion": "1",
            "x-tako-companion-device": "phone-1",
          },
          body: JSON.stringify(encryptedEnvelope),
        },
      );
      expect(developmentProvision.status).toBe(503);

      await releaseTurn(bot.id);
      const originalUserMessage = directState?.messages.find(
        (message: { role?: string; kind?: string; text?: string }) =>
          message.role === "user" && message.kind === "text" && message.text === "stay active",
      );
      expect(originalUserMessage?.id).toEqual(expect.any(String));
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages/${originalUserMessage.id}/edit`, {
        text: "take another branch",
      })).status).toBe(202);
      await readJsonFileWhenReady(fakeClaudeDump);
      expect((await api("POST", `/api/bots/${bot.id}/secret-cards/${messageId}/dismiss`, {
        threadId: bot.threadId,
      })).status).toBe(404);
      await releaseTurn(bot.id);
      expect((await api("POST", `/api/bots/${bot.id}/active-branch`, {
        messageId,
      })).status).toBe(200);

      expect((await api("PATCH", `/api/bots/${bot.id}`, { toolScope: NO_DESKTOP })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "cloud" })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/secret-cards/${messageId}/dismiss`, {
        threadId: bot.threadId,
      })).status).toBe(200);
      const thread = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as Array<{
        id: string; tool?: { name?: string; ok?: boolean }; secret?: { dismissed?: boolean; resumed?: boolean };
      }>;
      await expect.poll(async () => (await thread()).filter((message) => message.tool?.ok === false)
        .map((message) => message.tool!.name).join("\n"), { timeout: 10_000 }).toContain(NO_DESKTOP_ROW);
      expect((await thread()).find((message) => message.id === messageId)?.secret).toMatchObject({ dismissed: true, resumed: true });
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)?.busy).toBe(false);
      expect(existsSync(fakeClaudeDump)).toBe(false);
      expect(stream.frames.some(
        (frame) => frame.kind === "notify" && frame.notification?.kind === "turn-failed",
      )).toBe(false);
    } finally {
      if (botId) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      stream?.close();
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      rmSync(fakeClaudeDump, { force: true });
    }
  });

  it("reports a failed routine once, not twice", async () => {
    // A routine reports through onDispatchError too, so this pins the count, not merely the presence.
    let botId: string | undefined;
    let routineId: string | undefined;
    let stream: Awaited<ReturnType<typeof openSse>> | undefined;
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      // a routine works on without a computer it can't prepare, so this one fails on the engine's own refusal
      writeFileSync(fakeClaudeApiError, "API Error: 400 messages.0.content.0.text: invalid request");
      const created = await api("POST", "/api/routines", {
        name: "Cloud check",
        prompt: "look at the cloud desktop",
        target: "bot",
        botId: bot.id,
        runOn: "here",
        enabled: true,
        schedule: { type: "daily", time: "10:00", weekdays: [1, 2, 3, 4, 5] },
      });
      expect(created.status).toBe(201);
      routineId = created.body.routine.id;
      stream = await openSse(`${BASE}/api/events`);
      await stream.until((frame) => frame.kind === "hello");
      expect((await api("POST", `/api/routines/${created.body.routine.id}/run`)).status).toBe(201);
      const logged = stderr.length;
      await stream.until(
        (frame) =>
          frame.kind === "notify" &&
          frame.notification?.kind === "routine-failed" &&
          frame.notification?.botId === bot.id,
        hostTimeout(5_000),
      ).catch((error: Error) => { throw new Error(`${error.message.slice(0, 300)}\nserver said meanwhile:\n${stderr.slice(logged).slice(-4000)}`); });
      const buzzes = stream.frames.filter(
        (frame: { kind?: string; notification?: { kind?: string; botId?: string } }) =>
          frame.kind === "notify" && frame.notification?.botId === bot.id,
      );
      expect(buzzes.map((frame: { notification: { kind: string } }) => frame.notification.kind)).toEqual([
        "routine-failed",
      ]);
    } finally {
      rmSync(fakeClaudeApiError, { force: true });
      stream?.close();
      if (routineId) await api("DELETE", `/api/routines/${routineId}`);
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { vps: { sshAlias: "" } });
    }
  });

  it("creates a fully configured bot in one request and greets with its final name", async () => {
    const created = await api("POST", "/api/bots", {
      name: "  Pathfinder  ",
      title: "Researcher",
      description: "Maps the problem before acting.",
      section: "  Work  ",
      modelSelection: { instanceId: "  ghost  ", model: "  ghost-1  ", effort: "high" },
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    try {
      expect(bot).toMatchObject({
        name: "Pathfinder",
        title: "Researcher",
        description: "Maps the problem before acting.",
        section: "Work",
        modelSelection: { instanceId: "ghost", model: "ghost-1", effort: "high" },
      });
      expect(bot.messages[0].text).toContain("Pathfinder");
      expect(bot.messages[0].text).not.toContain("Milo");
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("opts MCP-style model writes into the current live catalog without narrowing general writes", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    expect(claude.snapshot.state).toBe("available");
    const customModel = `${claude.models.default}-custom`;
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const general = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: customModel },
      });
      expect(general.status).toBe(200);
      expect(general.body.bot.modelSelection.model).toBe(customModel);

      const strictPatch = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: customModel },
        requireAvailableModel: true,
      });
      expect(strictPatch.status).toBe(400);
      expect(strictPatch.body.error).toMatch(/not offered/i);

      const beforeIds = (await api("GET", "/api/bots?messages=0")).body.bots.map(
        (candidate: { id: string }) => candidate.id,
      );
      const strictCreate = await api("POST", "/api/bots", {
        name: "Should not exist",
        modelSelection: { instanceId: "claude", model: customModel },
        requireAvailableModel: true,
      });
      expect(strictCreate.status).toBe(400);
      const afterIds = (await api("GET", "/api/bots?messages=0")).body.bots.map(
        (candidate: { id: string }) => candidate.id,
      );
      expect(afterIds).toEqual(beforeIds);

      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        requireAvailableModel: "yes",
      })).status).toBe(400);
      expect((await api("POST", "/api/bots", {
        name: "Missing selection",
        requireAvailableModel: true,
      })).status).toBe(400);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("rejects incomplete model selections instead of persisting a broken bot", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const missingModel = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "ghost" },
      });
      expect(missingModel.status).toBe(400);
      expect(missingModel.body.error).toContain("modelSelection.model");

      const missingInstance = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { model: "ghost-1" },
      });
      expect(missingInstance.status).toBe(400);
      expect(missingInstance.body.error).toContain("modelSelection.instanceId");

      const reread = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(reread.modelSelection).toEqual(bot.modelSelection);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("leaves a bot with no effort level untouched", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    expect(bot.modelSelection.effort).toBeUndefined();

    const renamed = await api("PATCH", `/api/bots/${bot.id}`, { name: "Plain" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.bot.modelSelection.effort).toBeUndefined();
  });

  // This fixture's one unknown driver never resolves: these cover pass-through and replace semantics, not a live engine's list.
  it("round-trips an effort level and clears it when the key is dropped", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const selection = { instanceId: "ghost", model: "ghost-1" };

    const set = await api("PATCH", `/api/bots/${bot.id}`, {
      modelSelection: { ...selection, effort: "high" },
    });
    expect(set.status).toBe(200);
    expect(set.body.bot.modelSelection.effort).toBe("high");

    const reread = (await api("GET", "/api/bots")).body.bots.find((b: { id: string }) => b.id === bot.id);
    expect(reread.modelSelection.effort).toBe("high");

    // The panel's Default button spreads effort: undefined, which JSON.stringify drops from the request.
    const cleared = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection });
    expect(cleared.status).toBe(200);

    const after = (await api("GET", "/api/bots")).body.bots.find((b: { id: string }) => b.id === bot.id);
    expect(after.modelSelection).toEqual(selection);
    expect(after.modelSelection.effort).toBeUndefined();
  });

  it("preserves an opaque variant separately from effort and rejects ambiguous or malformed selections", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const selection = { instanceId: "ghost", model: "ghost-1" };
    for (const variant of ["minimal", "none", "default", "custom-variant"]) {
      const set = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { ...selection, variant } });
      expect(set.status).toBe(200);
      expect(set.body.bot.modelSelection).toEqual({ ...selection, variant });
    }
    for (const variant of ["", " low", "a\nb", 42, null]) {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { ...selection, variant } })).status).toBe(400);
    }
    expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { ...selection, variant: "low", effort: "high" } })).status).toBe(400);
    const cleared = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection });
    expect(cleared.status).toBe(200);
    expect(cleared.body.bot.modelSelection).toEqual(selection);
  });

  it("moves a team's following threads to a new bot model and leaves each thread's own model, on screen or not", async () => {
    const claude = (model: string) => ({ instanceId: "claude", model });
    type WireBot = { modelSelection: { model: string }; tasks: Array<{ threadId: string; modelSelection: { model: string }; followsBotModel: boolean }> };
    const thread = (bot: WireBot, threadId: string) => {
      const task = bot.tasks.find((candidate) => candidate.threadId === threadId)!;
      return { model: task.modelSelection.model, follows: task.followsBotModel };
    };
    const bot = (await api("POST", "/api/bots", { modelSelection: claude("team-start") })).body.bot;
    try {
      const own = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Own model, not on screen" })).body.task;
      const onScreen = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Own model, on screen" })).body.task;
      const follower = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Follows the bot" })).body.task;
      for (const picked of [own, onScreen]) {
        expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${picked.threadId}`, { modelSelection: claude("thread-pick") })).status).toBe(200);
      }
      expect((await api("POST", `/api/bots/${bot.id}/tasks/${onScreen.threadId}?messages=0`)).body.bot.threadId).toBe(onScreen.threadId);

      expect((await api("PATCH", `/api/bots/${bot.id}`, { keepThreadModels: true })).status).toBe(400);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: claude("team-pick"), keepThreadModels: "yes" })).status).toBe(400);
      for (const model of ["team-pick", "team-start"]) {
        const team = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: claude(model), keepThreadModels: true });
        expect(team.status, model).toBe(200);
        expect(team.body.bot.modelSelection.model).toBe(model);
        expect(thread(team.body.bot, onScreen.threadId), model).toEqual({ model: "thread-pick", follows: false });
        expect(thread(team.body.bot, own.threadId), model).toEqual({ model: "thread-pick", follows: false });
        expect(thread(team.body.bot, follower.threadId), model).toEqual({ model, follows: true });
        expect(thread(team.body.bot, bot.threadId), model).toEqual({ model, follows: true });
      }
      const panel = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: claude("panel-pick") });
      expect(panel.status).toBe(200);
      expect(thread(panel.body.bot, onScreen.threadId)).toEqual({ model: "panel-pick", follows: true });
      expect(thread(panel.body.bot, own.threadId)).toEqual({ model: "thread-pick", follows: false });
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("offers an idempotent stop boundary for active local turns", async () => {
    const unsupported = await api("POST", "/api/local-computer/interrupt");
    expect(unsupported).toEqual({
      status: 415,
      body: { error: "content-type must be application/json" },
    });
    const stopped = await api("POST", "/api/local-computer/interrupt", {});
    expect(stopped).toEqual({ status: 200, body: { ok: true } });
  });

  it("writes a new bot's setup answers with its own engine on Haiku 5.5 without thinking, and keeps the fixed ones when that fails", async () => {
    const before = (await api("GET", "/api/config")).body.profile?.name ?? "";
    const answers = ["Sort my receipts", "Check my unpaid invoices", "Draft a payment reminder", "Find a missing expense", "Remind me of tax deadlines"];
    const ids: string[] = [];
    const greeting = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages[0];
    const create = async (name: string) => {
      const created = await api("POST", "/api/bots", { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, requireAvailableModel: true });
      expect(created.status).toBe(201);
      ids.push(created.body.bot.id);
      return created.body.bot;
    };
    expect((await api("PUT", "/api/config", { profile: { name: "Milind Soni" }, features: { smartSetupChoices: true } })).status).toBe(200);
    try {
      writeFileSync(setupAnswersFile, `${JSON.stringify(answers)}\n`);
      rmSync(setupAnswersDump, { force: true });
      const bot = await create("Bookkeeper");
      expect(bot.messages[0]).toMatchObject({ setupOffer: true, setupChoicesPending: true });
      await expect.poll(async () => (await greeting(bot.threadId)).setupChoicesPending ?? null, { timeout: 10_000 }).toBeNull();
      expect((await greeting(bot.threadId)).setupChoices).toEqual(answers);
      const seen = await readJsonFileWhenReady<{ argv: string[]; env: Record<string, string | undefined>; prompt: string }>(setupAnswersDump);
      expect(seen.argv[seen.argv.indexOf("--model") + 1]).toBe("claude-haiku-5-5");
      expect(JSON.parse(seen.argv[seen.argv.indexOf("--settings") + 1]!)).toEqual({ alwaysThinkingEnabled: false, disableAllHooks: true });
      expect(seen.argv).not.toContain("--effort");
      expect(seen.env.MAX_THINKING_TOKENS).toBeUndefined();
      expect(seen.prompt).toContain("Bot name: Bookkeeper");
      expect(seen.prompt).not.toContain("Milind");
      const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
      const usage = await (await fetch(`${BASE}/api/usage.csv?from=${day(-1)}&to=${day(1)}`)).text();
      expect(usage.split("\n").some((line) => line.includes("Bookkeeper") && line.includes(",setup-suggestions-"))).toBe(true);

      rmSync(setupAnswersFile, { force: true });
      const other = await create("Gardener");
      expect(other.messages[0].setupChoicesPending).toBe(true);
      await expect.poll(async () => (await greeting(other.threadId)).setupChoicesPending ?? null, { timeout: 10_000 }).toBeNull();
      expect((await greeting(other.threadId)).setupChoices).toEqual(other.messages[0].setupChoices);
    } finally {
      rmSync(setupAnswersFile, { force: true });
      for (const id of ids) await api("DELETE", `/api/bots/${id}`);
      await api("PUT", "/api/config", { profile: { name: before }, features: { smartSetupChoices: false } });
    }
  });

  it("validates approval decisions and reports a request that is no longer open", async () => {
    const { body } = await api("GET", "/api/bots");
    const bot = body.bots[0];

    const invalid = await api("POST", `/api/bots/${bot.id}/respond`, {
      requestId: "gone",
      behavior: "approve-everything",
    });
    expect(invalid.status).toBe(400);

    const unavailable = await api("POST", `/api/bots/${bot.id}/respond`, {
      requestId: "gone",
      behavior: "allow",
    });
    expect(unavailable.status).toBe(200);
    expect(unavailable.body).toEqual({ ok: true, outcome: "unavailable" });

    const reread = (await api("GET", "/api/bots")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id);
    expect(reread.messages.at(-1).tool).toMatchObject({ ok: false });
    expect(reread.messages.at(-1).tool.name).toContain("request is no longer open");
  });

  it("answers an approval whose turn is already over instead of stranding its chat", async () => {
    const answered = await api("POST", "/api/threads/test-stranded-thread/respond", { requestId: "stranded-request", behavior: "allow" });
    expect(answered.status).toBe(200);
    expect(answered.body).toEqual({ ok: true, outcome: "unavailable" });
    const { messages } = (await api("GET", "/api/threads/test-stranded-thread/messages")).body;
    expect(messages.find((message: { id: string }) => message.id === "stranded-card").card).toMatchObject({ dismissed: true, answered: "unavailable" });
  });

  it("closes cancelled approvals but preserves unanswered questions", async () => {
    const cardOf = async (id: string) => (await api("GET", "/api/threads/test-cancel-thread/messages")).body.messages.find((message: { id: string }) => message.id === id).card;
    const stop = () => api("POST", "/api/bots/test-chat-bot/interrupt", { threadId: "test-cancel-thread" });
    const busy = async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: { id: string }) => bot.id === "test-chat-bot")
      .tasks.find((task: { threadId: string }) => task.threadId === "test-cancel-thread").busy;
    const respond = (body: Record<string, unknown>) => api("POST", "/api/threads/test-cancel-thread/respond", { requestId: "cancel-question-request", behavior: "answer", ...body });
    expect((await stop()).status).toBe(200);
    expect(await cardOf("cancel-card")).toMatchObject({ dismissed: true, answered: "unavailable" });

    const stillOpen = async () => {
      const question = await cardOf("cancel-question-card");
      expect(question).toMatchObject({ requestType: "question", requestId: "cancel-question-request" });
      expect(question.answered).toBeUndefined();
      expect(question.dismissed).toBeUndefined();
    };
    await stillOpen();
    const dismissed = await respond({ message: "The user closed this question without answering. Use your best judgment and continue.", dismiss: true });
    expect(dismissed.status).toBe(409);
    await stillOpen();

    try {
      const answered = await respond({ message: "README" });
      expect(answered.status, JSON.stringify(answered.body)).toBe(200);
      expect(answered.body).toMatchObject({ ok: true, outcome: "answered", late: true });
      await expect.poll(busy, { timeout: 5_000 }).toBe(true);
      expect(await cardOf("cancel-question-card")).toMatchObject({ answered: "answer", answeredText: "README", dismissed: false });
      expect((await api("GET", "/api/threads/test-cancel-thread/messages")).body.messages).toContainEqual(expect.objectContaining({
        role: "user", kind: "text", text: "README", replyToId: "cancel-question-card",
      }));
    } finally {
      expect((await stop()).status).toBe(200);
      await expect.poll(busy, { timeout: 5_000 }).toBe(false);
    }
  });

  it("rejects an empty message and explains an unavailable provider", async () => {
    const { body } = await api("GET", "/api/bots");
    const bot = body.bots[0];
    // set to No backup: a bot with one moves to it and the send goes out (host/gone-model.ts)
    expect((await api("PATCH", `/api/bots/${bot.id}`, { fallback: [] })).status).toBe(200);

    const empty = await api("POST", `/api/bots/${bot.id}/messages`, { text: "   " });
    expect(empty.status).toBe(400);

    const send = await api("POST", `/api/bots/${bot.id}/messages`, { text: "hello?" });
    expect(send.status).toBe(409);
    expect(send.body.error).toContain("unavailable");
    const afterFail = (await api("GET", "/api/bots")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id);
    expect(afterFail.messages.some((m: { role: string }) => m.role === "user")).toBe(false);
  });

  it("refuses to fork a message when the provider is unavailable, without mutating", async () => {
    const { body } = await api("GET", "/api/bots");
    const bot = body.bots[0];
    const before = bot.messages.length;

    const greeting = bot.messages.find((m: { role: string }) => m.role === "bot");
    const notUser = await api("POST", `/api/bots/${bot.id}/messages/${greeting.id}/edit`, { text: "x" });
    expect(notUser.status).toBe(404);

    const empty = await api("POST", `/api/bots/${bot.id}/messages/${greeting.id}/edit`, { text: "  " });
    expect(empty.status).toBe(400);

    const after = await api("GET", "/api/bots");
    expect(after.body.bots[0].messages.length).toBe(before);
  });

  it("switches the active branch and reports the new leaf", async () => {
    const { body } = await api("GET", "/api/bots");
    const bot = body.bots[0];
    expect(bot.activeLeafId).toBe(bot.messages.at(-1).id);

    const res = await api("POST", `/api/bots/${bot.id}/active-branch`, { messageId: bot.messages[0].id });
    expect(res.status).toBe(200);
    expect(res.body.activeLeafId).toBe(bot.messages.at(-1).id);

    const missing = await api("POST", `/api/bots/${bot.id}/active-branch`, { messageId: "nope" });
    expect(missing.status).toBe(404);
  });

  it("saves config keys write-only and reports booleans", async () => {
    expect((await api("PUT", "/api/config", { opencodeGo: { apiKey: "" } })).status).toBe(200);
    expect((await api("GET", "/api/config")).body.opencodeGo).toMatchObject({ configured: false });
    const put = await api("PUT", "/api/config", { opencodeGo: { apiKey: "opencode-good" } });
    expect(put.status).toBe(200);
    const after = await api("GET", "/api/config");
    for (const { body } of [put, after]) {
      expect(body.opencodeGo).toMatchObject({ configured: true });
      expect(JSON.stringify(body)).not.toContain("opencode-good");
    }
    expect((await api("PUT", "/api/config", { opencodeGo: { apiKey: "" } })).status).toBe(200);
    expect((await api("PUT", "/api/config", {})).status).toBe(400);
  });

  it.each(["fish", "xai"])("clears incompatible default and per-agent voices when switching to %s", async (provider) => {
    let botId = "";
    try {
      expect((await api("PUT", "/api/config", {
        tts: { provider: "elevenlabs", voice: "eleven-default" },
      })).status).toBe(200);
      const created = await api("POST", "/api/bots");
      botId = created.body.bot.id;
      expect((await api("PATCH", `/api/bots/${botId}/profile`, {
        voice: "eleven-agent",
      })).status).toBe(200);

      const changed = await api("PUT", "/api/config", { tts: { provider } });
      expect(changed.status).toBe(200);
      expect(changed.body.tts).toMatchObject({ provider, voice: "", ready: false });
      const bot = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === botId,
      );
      expect(bot).not.toHaveProperty("voice");
      const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
      expect(disk.tts).toMatchObject({ provider, voice: "" });
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
      await api("PUT", "/api/config", { tts: { provider: "elevenlabs", voice: "" } }).catch(() => undefined);
    }
  });

  it("saves the Fish Audio model and keeps it across provider switches", async () => {
    try {
      const fish = await api("PUT", "/api/config", { tts: { provider: "fish" } });
      expect(fish.status).toBe(200);
      expect(fish.body.tts).toMatchObject({ provider: "fish", fishModel: "s2.1-pro" });

      const free = await api("PUT", "/api/config", { tts: { fishModel: "s2.1-pro-free" } });
      expect(free.status).toBe(200);
      expect(free.body.tts).toMatchObject({ provider: "fish", fishModel: "s2.1-pro-free" });
      expect((await api("PUT", "/api/config", { tts: { fishModel: "s1" } })).status).toBe(400);

      const away = await api("PUT", "/api/config", { tts: { provider: "elevenlabs" } });
      expect(away.body.tts).not.toHaveProperty("fishModel");
      const back = await api("PUT", "/api/config", { tts: { provider: "fish" } });
      expect(back.body.tts).toMatchObject({ provider: "fish", fishModel: "s2.1-pro-free" });
      const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
      expect(disk.tts).toMatchObject({ provider: "fish", fishModel: "s2.1-pro-free" });
    } finally {
      await api("PUT", "/api/config", { tts: { provider: "elevenlabs", voice: "", fishModel: "s2.1-pro" } }).catch(() => undefined);
    }
  });

  it("does not switch voice providers when per-agent voices cannot be cleared", async () => {
    let botId = "";
    const botsPath = join(home, ".tako", "bots.json");
    const backupPath = `${botsPath}.voice-switch-test`;
    let blocked = false;
    try {
      expect((await api("PUT", "/api/config", {
        tts: { provider: "elevenlabs", voice: "eleven-default" },
      })).status).toBe(200);
      const created = await api("POST", "/api/bots");
      botId = created.body.bot.id;
      expect((await api("PATCH", `/api/bots/${botId}/profile`, {
        voice: "eleven-agent",
      })).status).toBe(200);

      renameSync(botsPath, backupPath);
      mkdirSync(botsPath);
      blocked = true;
      const changed = await api("PUT", "/api/config", { tts: { provider: "fish" } });
      expect(changed.status).toBe(500);
      const config = await api("GET", "/api/config");
      expect(config.body.tts).toMatchObject({ provider: "elevenlabs", voice: "eleven-default" });
      const bot = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === botId,
      );
      expect(bot).toMatchObject({ voice: "eleven-agent" });
    } finally {
      if (blocked) {
        rmSync(botsPath, { recursive: true, force: true });
        renameSync(backupPath, botsPath);
      }
      if (botId) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
      await api("PUT", "/api/config", { tts: { provider: "elevenlabs", voice: "" } }).catch(() => undefined);
    }
  });

  it("pins where a conversation works from the composer, validates the place, and lets it follow the bot again", async () => {
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    const pinned = await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" });
    expect(pinned.status).toBe(200);
    expect(pinned.body.task.surface).toBe("browser");
    const listed = (await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id);
    expect(listed.tasks.find((task: { threadId: string }) => task.threadId === bot.threadId).surface).toBe("browser");
    for (const surface of ["box", "desktop", 42, true]) {
      const rejected = await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface });
      expect(rejected.status, String(surface)).toBe(400);
      expect(rejected.body.error).toMatch(/surface must be cloud, local, browser, or null/);
    }
    const cleared = await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.task.surface).toBeUndefined();
  });

  it("round-trips the UI language and clears it back to system", async () => {
    const set = await api("PUT", "/api/config", { language: "de" });
    expect(set.status).toBe(200);
    expect(set.body.language).toBe("de");
    const after = await api("GET", "/api/config");
    expect(after.body.language).toBe("de");

    const cleared = await api("PUT", "/api/config", { language: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.language).toBe("");
  });

  it("keeps an active turn alive when the UI language changes", async () => {
    const bot = (await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    })).body.bot;
    try {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "stay active" })).status).toBe(202);
      await expect.poll(() => existsSync(fakeClaudeDump), { timeout: 5_000 }).toBe(true);

      const saved = await api("PATCH", "/api/config", { language: "de" });
      expect(saved.status).toBe(200);
      expect(saved.body.language).toBe("de");

      const active = (await api("GET", "/api/bots?messages=50")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(active?.busy).toBe(true);
      expect(active?.messages.some((message: { tool?: { name?: string } }) =>
        message.tool?.name?.includes("provider settings changed"),
      )).toBe(false);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBeFalsy();
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
      await api("PATCH", "/api/config", { language: "" }).catch(() => undefined);
    }
  });

  it("refuses to delete a bot while one of its routines is active", async () => {
    const bot = (await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    })).body.bot;
    const routine = (await api("POST", "/api/routines", {
      name: "Deletion safety routine",
      prompt: "Keep running until interrupted.",
      botId: bot.id,
      runOn: "here",
      enabled: false,
      schedule: { type: "daily", time: "10:00", weekdays: [1] },
    })).body.routine;
    let runId = "";
    try {
      rmSync(fakeClaudeDump, { force: true });
      const queued = await api("POST", `/api/routines/${routine.id}/run`);
      expect(queued.status).toBe(201);
      runId = queued.body.run.id;
      await expect.poll(async () => {
        const runs = (await api("GET", "/api/routines")).body.runs;
        return runs.find((run: { id: string }) => run.id === runId)?.status;
      }, { timeout: 5_000 }).toBe("running");

      const deletion = await api("DELETE", `/api/bots/${bot.id}`);
      expect(deletion.status).toBe(409);
      expect(deletion.body.error).toMatch(/active routine/i);
      expect((await api("GET", "/api/bots?messages=0")).body.bots.some(
        (candidate: { id: string }) => candidate.id === bot.id,
      )).toBe(true);
    } finally {
      if (runId) await api("POST", `/api/routine-runs/${runId}/cancel`).catch(() => undefined);
      await api("DELETE", `/api/routines/${routine.id}`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  });

  it("keeps API keys out of config.json", async () => {
    const saved = await api("PUT", "/api/config", {
      opencodeGo: { apiKey: "opencode-external" },
      profile: { name: "External Store" },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.opencodeGo).toEqual({ configured: true, last4: "rnal", providerKeys: [] });
    expect(saved.body.profile).toEqual({ name: "External Store", email: "", aboutMe: "" });

    const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
    expect(disk.profile).toEqual({ name: "External Store" });
    expect(JSON.stringify(disk)).not.toContain("opencode-external");
  });

  it("keeps connecting and disconnecting an app an admin's", async () => {
    const window = await api("POST", "/api/auth/pairing", { scopes: ["client"] });
    const paired = await fetch(`${BASE}/api/auth/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: window.body.code }) });
    const { token } = await paired.json() as { token: string };
    for (const [method, path] of [["POST", "apps/notion/key"], ["POST", "apps/notion/sign-in"], ["DELETE", "accounts/0123456789abcdef"]] as const) {
      const response = await fetch(`${BASE}/api/connectors/${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: "{}" });
      expect({ path, status: response.status, body: await response.json() }).toEqual({ path, status: 403, body: { error: "forbidden: this session lacks the admin scope" } });
    }
  });

  it("opens the way to connected apps only to the token of the apps bridge", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const listWith = async (kind: "agents" | "connectors" | "computer") => (await fetch(`${BASE}/api/internal/connectors/mcp`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await mintTestCapability(BASE, bot.id, bot.threadId, { kind })}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      })).status;
      expect([await listWith("connectors"), await listWith("agents"), await listWith("computer")]).toEqual([200, 403, 403]);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("does not run a slow call to an app after Connected apps is switched off", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    let held: Awaited<ReturnType<typeof delayedJsonBody>> | undefined;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { composio: true })).status).toBe(200);
      const token = await mintTestCapability(BASE, bot.id, bot.threadId, { kind: "connectors" });
      held = await delayedJsonBody(
        "POST",
        "/api/internal/connectors/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find_app_actions", arguments: { query: "send an email" } } },
        { authorization: `Bearer ${token}` },
      );

      expect((await api("PATCH", `/api/bots/${bot.id}`, { composio: false })).status).toBe(200);
      const answered = await held.finish();
      expect(answered.body.result).toMatchObject({ isError: true });
      expect(JSON.stringify(answered.body)).not.toContain("gmail_send_email");
    } finally {
      held?.close();
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it.skipIf(process.platform === "win32")("stores the credentials file with owner-only permissions", () => {
    expect(statSync(join(home, ".tako", "config.json")).mode & 0o777).toBe(0o600);
  });

  it("stores and echoes the user profile (not write-only, unlike keys)", async () => {
    const put = await api("PUT", "/api/config", { profile: { name: "Ada Lovelace", email: "Ada@Example.com" } });
    expect(put.status).toBe(200);
    expect(put.body.profile).toEqual({ name: "Ada Lovelace", email: "Ada@Example.com", aboutMe: "" });

    const after = await api("GET", "/api/config");
    expect(after.body.profile).toEqual({ name: "Ada Lovelace", email: "Ada@Example.com", aboutMe: "" });
  });

  it("creates an independent webhook, accepts a delivery, deduplicates it, and rotates its secret", async () => {
    const bots = await api("GET", "/api/bots");
    const created = await api("POST", "/api/webhooks", {
      name: "Incoming build",
      prompt: "Review the incoming build event",
      botId: bots.body.bots[0].id,
      runOn: "here",
    });
    expect(created.status).toBe(201);
    expect(created.body.ingress).toMatchObject({ available: true, baseUrl: WEBHOOK_BASE });
    expect(created.body.credential.url).toMatch(new RegExp(`^${WEBHOOK_BASE}/hooks/wh_`));

    const listed = await api("GET", "/api/webhooks");
    expect(listed.body.webhooks).toHaveLength(1);
    expect(listed.body.attempts).toEqual([]);
    expect(JSON.stringify(listed.body)).not.toContain(created.body.credential.secret);

    const deliver = () => fetch(created.body.credential.url, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "build-42" },
      body: JSON.stringify({ status: "failed", build: 42 }),
    });
    const first = await deliver();
    expect(first.status).toBe(202);
    const accepted = await first.json() as { runId: string; accepted: boolean; duplicate: boolean };
    expect(accepted).toMatchObject({ accepted: true, duplicate: false });
    const retry = await deliver();
    expect(retry.status).toBe(202);
    expect(await retry.json()).toMatchObject({ accepted: true, duplicate: true, runId: accepted.runId });

    const afterDelivery = await api("GET", "/api/webhooks");
    expect(afterDelivery.body.attempts.map((attempt: { outcome: string }) => attempt.outcome)).toEqual(["accepted", "duplicate"]);

    const receipts = await api("GET", "/api/routines");
    expect(receipts.body.runs.find((run: { id: string }) => run.id === accepted.runId)).toMatchObject({
      triggerSource: "webhook",
      deliveryId: "build-42",
      routineName: "Incoming build",
    });

    const rotated = await api("POST", `/api/webhooks/${created.body.webhook.id}/rotate`);
    expect(rotated.status).toBe(200);
    expect(rotated.body.credential.url).not.toBe(created.body.credential.url);
    expect((await deliver()).status).toBe(401);

    expect((await api("DELETE", `/api/webhooks/${created.body.webhook.id}`)).status).toBe(200);
    expect((await api("GET", "/api/webhooks")).body.webhooks).toHaveLength(0);
    if (process.platform !== "win32") {
      expect(statSync(join(home, ".tako", "webhooks.json")).mode & 0o777).toBe(0o600);
    }
  });

  it("stores a DeepSeek key write-only and reports it configured", async () => {
    const put = await api("PUT", "/api/config", { deepseek: { key: "ds-secret" } });
    expect(put.status).toBe(200);
    expect(put.body.deepseek).toEqual({ configured: true });
    expect(JSON.stringify(put.body)).not.toContain("ds-secret");

    const after = await api("GET", "/api/config");
    expect(after.body.deepseek).toEqual({ configured: true });
    expect(JSON.stringify(after.body)).not.toContain("ds-secret");
  });

  it("stores OpenCode Go credentials as a configured-only status", async () => {
    const put = await api("PUT", "/api/config", { opencodeGo: { apiKey: "opencode-secret" } });
    expect(put.status).toBe(200);
    expect(put.body.opencodeGo).toEqual({ configured: true, last4: "cret", providerKeys: [] });
    expect(JSON.stringify(put.body)).not.toContain("opencode-secret");

    const after = await api("GET", "/api/config");
    expect(after.body.opencodeGo).toEqual({ configured: true, last4: "cret", providerKeys: [] });
    expect(JSON.stringify(after.body)).not.toContain("opencode-secret");
  });

  it("rejects a non-string OpenCode Go API key", async () => {
    const bad = await api("PUT", "/api/config", { opencodeGo: { apiKey: 123 } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("opencodeGo.apiKey");

    const array = await api("PUT", "/api/config", { opencodeGo: [] });
    expect(array.status).toBe(400);
    expect(array.body.error).toContain("opencodeGo");
  });

  it("never hands a client the provider session cursors", async () => {
    const listed = await api("GET", "/api/bots");
    for (const bot of listed.body.bots) {
      expect(bot).not.toHaveProperty("resumeCursors");
      for (const task of bot.tasks ?? []) expect(task).not.toHaveProperty("resumeCursors");
    }

    const created = await api("POST", "/api/bots");
    const botId = created.body.bot.id;
    try {
      expect(created.body.bot).not.toHaveProperty("resumeCursors");
      const patched = await api("PATCH", `/api/bots/${botId}`, { name: "Cursorless" });
      expect(patched.body.bot).not.toHaveProperty("resumeCursors");

      const task = await api("POST", `/api/bots/${botId}/tasks`, {});
      expect(task.body.bot).not.toHaveProperty("resumeCursors");
      for (const t of task.body.bot.tasks ?? []) expect(t).not.toHaveProperty("resumeCursors");
      expect(task.body.task).not.toHaveProperty("resumeCursors");
      const renamed = await api("PATCH", `/api/bots/${botId}/tasks/${task.body.task.threadId}`, {
        title: "Cursorless task",
      });
      expect(renamed.body.task).not.toHaveProperty("resumeCursors");

      const stream = await openSse(`${BASE}/api/events`);
      try {
        await api("PATCH", `/api/bots/${botId}`, { unread: true });
        const frame = await stream.until((f) => f.kind === "bot");
        expect(frame.bot).not.toHaveProperty("resumeCursors");
        expect(JSON.stringify(frame)).not.toContain("resumeCursors");
      } finally {
        stream.close();
      }
    } finally {
      await api("DELETE", `/api/bots/${botId}`);
    }
  });
});

describe("instance CLI override API", () => {
  it("round-trips bounded per-instance icons without changing the driver", async () => {
    const before = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
    const preset = await api("PATCH", "/api/instances/ghost/icon", { icon: { kind: "preset", preset: "deepseek" } });
    expect(preset.status).toBe(200);
    expect(preset.body.instances.find((i: any) => i.instanceId === "ghost")).toMatchObject({
      driverKind: "not-a-real-driver", icon: { kind: "preset", preset: "deepseek" },
    });
    const savedPreset = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
    expect(savedPreset.instances.ghost.icon).toEqual({ kind: "preset", preset: "deepseek" });
    expect(savedPreset.instances.claude).toEqual(before.instances.claude);

    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const custom = await api("PATCH", "/api/instances/ghost/icon", { icon: { kind: "custom", dataUrl: png } });
    expect(custom.status).toBe(200);
    expect(custom.body.instances.find((i: any) => i.instanceId === "ghost").icon).toEqual({ kind: "custom", dataUrl: png });
    expect((await api("GET", "/api/instances")).body.instances.find((i: any) => i.instanceId === "ghost").icon).toEqual({ kind: "custom", dataUrl: png });

    expect((await api("PATCH", "/api/instances/ghost/icon", { icon: { kind: "custom", dataUrl: "https://example.test/icon.png" } })).status).toBe(400);
    expect((await api("PATCH", "/api/instances/ghost/icon", { icon: { kind: "preset", preset: "unknown" } })).status).toBe(400);
    expect((await api("PATCH", "/api/instances/nope/icon", { icon: null })).status).toBe(404);

    const reset = await api("PATCH", "/api/instances/ghost/icon", { icon: null });
    expect(reset.status).toBe(200);
    expect(reset.body.instances.find((i: any) => i.instanceId === "ghost").icon).toBeUndefined();
    expect(JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8")).instances.ghost.icon).toBeUndefined();
  });

  it("round-trips a set, clear, and rejects bad input", async () => {
    // ghost is the fixture's one shadow instance (unknown driver)
    const set = await api("PATCH", "/api/instances/ghost", { cli: "/opt/ghost/wrapper sub" });
    expect(set.status).toBe(200);
    const setRow = set.body.instances.find((i: any) => i.instanceId === "ghost");
    expect(setRow.cli).toBe("/opt/ghost/wrapper sub");

    const cleared = await api("PATCH", "/api/instances/ghost", { cli: "" });
    expect(cleared.status).toBe(200);
    const clearedRow = cleared.body.instances.find((i: any) => i.instanceId === "ghost");
    expect(clearedRow.cli).toBeUndefined();

    expect((await api("PATCH", "/api/instances/nope", { cli: "/x" })).status).toBe(404);
    expect((await api("PATCH", "/api/instances/ghost", { cli: 42 })).status).toBe(400);
    expect((await api("PATCH", "/api/instances/ghost", { cli: "/x\ny" })).status).toBe(400);
  });

  it("echoes a path-ish name back as the only cli candidate", async () => {
    const res = await api("GET", "/api/cli-candidates?name=/opt/definitely/not/here");
    expect(res.status).toBe(200);
    expect(res.body.candidates).toEqual(["/opt/definitely/not/here"]);
    expect((await api("GET", "/api/cli-candidates?name=")).body.candidates).toEqual([]);
  });

  it("reports a missing binary as a failed probe with install info", async () => {
    const res = await api("POST", "/api/cli-test", { cli: "/no/such/binary-anywhere", driver: "claudeAgent" });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.message).toContain("isn't installed");
    expect(res.body.install?.docsUrl).toBe("https://claude.com/claude-code");
  });

  it("probes the complete wrapper with fixed arguments and no inherited credentials", async () => {
    const script = join(home, "cli-wrapper-probe.mjs");
    writeFileSync(
      script,
      `if (process.argv.slice(2).join(" ") !== "fixed --version") process.exit(9);\nif (process.env.BOX_TOKEN) process.exit(8);\nconsole.log("wrapper-ok");\n`,
    );
    const cli = `${JSON.stringify(process.execPath)} ${JSON.stringify(script)} fixed`;
    const res = await api("POST", "/api/cli-test", { cli });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, version: "wrapper-ok" });
  });

  it("reports excessive probe output without presenting install guidance", async () => {
    const script = join(home, "cli-noisy-probe.mjs");
    writeFileSync(script, `process.stdout.write("x".repeat(70 * 1024));\n`);
    const cli = `${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`;
    const res = await api("POST", "/api/cli-test", { cli, driver: "claudeAgent" });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.message).toContain("more than 64 KiB");
    expect(res.body.install).toBeUndefined();
  });

  it("updates only the configured Claude instance and verifies its version", async () => {
    const res = await api("POST", "/api/instances/claude/claude-update", {});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, version: "2.1.232 (Claude Code)" });

    expect((await api("POST", "/api/instances/ghost/claude-update", {})).status).toBe(400);
    expect((await api("POST", "/api/instances/missing/claude-update", {})).status).toBe(404);
  });

  it("requires JSON before launching the Claude updater", async () => {
    const res = await fetch(`${BASE}/api/instances/claude/claude-update`, { method: "POST" });
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: "content-type must be application/json" });
  });

  it("rejects overlapping provider configuration writes", async () => {
    const gate = slowConfig.gate = deferredGate();
    const slowConfigWrite = api("PUT", "/api/config", { tts: { deepgramKey: "slow-key" } });
    try {
      await gate.entered;
      const overlapping = await api("PATCH", "/api/instances/ghost", { cli: "/tmp/ghost-overlap" });
      expect(overlapping.status).toBe(409);
      gate.release();
      expect((await slowConfigWrite).status).toBe(200);
    } finally {
      gate.release();
      await slowConfigWrite.catch(() => undefined);
      slowConfig.gate = null;
    }
  });
});
