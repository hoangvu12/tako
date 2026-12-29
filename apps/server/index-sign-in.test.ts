import { mintTestCapability, readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { openMcpOAuthFile } from "./mcp-oauth-store.ts";
import { request } from "node:http";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";
import { startFakeHttpMcp } from "./testing/fake-http-mcp-server.ts";
import { startFakeOAuth } from "./testing/fake-oauth-server.ts";
import { setMode } from "./testing/permission-mode.ts";
import { withFreeSignInPort } from "./testing/sign-in-port.ts";
import { openSse } from "./testing/sse.ts";
import { FAKE_MCP_SERVER, PORT, BASE, home, fakeClaudeDump, api, releaseTurn, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("asks the person to sign in with one card and one notification, supersedes the older card, and resumes the bot on Done or Cancel", async () => {
    let botId: string | undefined;
    let stream: Awaited<ReturnType<typeof openSse>> | undefined;
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" })).status).toBe(200);
      stream = await openSse(`${BASE}/api/events`);
      await stream.until((frame) => frame.kind === "hello");
      const turn = async (text: string) => {
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { text })).status).toBe(202);
        await readJsonFileWhenReady(fakeClaudeDump);
        rmSync(fakeClaudeDump, { force: true });
        return mintTestCapability(BASE, bot.id, bot.threadId);
      };
      let token = await turn("get the monthly report");
      const request = (site: unknown, reason?: string) => fetch(`${BASE}/api/internal/request-sign-in`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site, ...(reason ? { reason } : {}) }),
      });
      const notices = () => stream!.frames.filter((frame) => frame.kind === "notify" && frame.notification?.kind === "sign-in");
      for (const site of ["javascript:alert(1)", "file:///etc/passwd", "https://user:pw@example.com/", "example", ""]) {
        expect((await request(site)).status, site).toBe(400);
      }
      expect(notices()).toHaveLength(0);

      const first = await request("https://example.com/login", "The monthly report is behind a login.");
      expect(first.status).toBe(201);
      const firstCard = await first.json() as { messageId: string; site: string; place: string };
      expect(firstCard).toMatchObject({ site: "example.com", place: "browser" });
      const notice = await stream.until((frame) => frame.kind === "notify" && frame.notification?.kind === "sign-in");
      expect(notice.notification).toMatchObject({
        botId: bot.id, threadId: bot.threadId,
        title: `${bot.name} needs you to sign in to example.com`,
        body: "The monthly report is behind a login.",
      });
      await stream.until((frame) => frame.kind === "computer-control" && frame.botId === bot.id && frame.help?.messageId === firstCard.messageId);
      expect(notices()).toHaveLength(1);

      const second = await request("www.example.com", "Still behind a login.");
      expect(second.status).toBe(201);
      const secondCard = await second.json() as { messageId: string };
      await stream.until((frame) => frame.kind === "computer-control" && frame.help?.messageId === secondCard.messageId);
      await expect.poll(() => notices().length).toBe(2);
      const card = async (id: string) => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages
        .find((message: { id: string }) => message.id === id);
      expect((await card(firstCard.messageId)).signIn).toMatchObject({ site: "example.com", superseded: true });
      expect(await card(secondCard.messageId)).toMatchObject({
        kind: "signin",
        text: `${bot.name} needs you to sign in to example.com. Open this conversation in Tako to sign in, then press done.`,
        signIn: { url: "https://www.example.com/", site: "example.com", place: "browser", reason: "Still behind a login." },
      });
      expect((await card(secondCard.messageId)).signIn.superseded).toBeUndefined();
      const answer = (id: string, choice: "done" | "cancel") => api("POST", `/api/bots/${bot.id}/sign-in-cards/${id}/${choice}`, { threadId: bot.threadId });
      expect((await answer(firstCard.messageId, "done")).status).toBe(409);

      await releaseTurn(bot.id);
      expect(await answer(secondCard.messageId, "done")).toMatchObject({ status: 200, body: { done: true, resumed: true } });
      const resumed = await readJsonFileWhenReady<{ prompt: unknown }>(fakeClaudeDump, 10_000);
      expect(JSON.stringify(resumed.prompt)).toContain("the person finished signing in to example.com. Check you are signed in, then continue");
      expect((await card(secondCard.messageId)).signIn).toMatchObject({ done: true, resumed: true });
      await stream.until((frame) => frame.kind === "computer-control" && frame.botId === bot.id && frame.helpReason === null && !frame.help);
      expect(await answer(secondCard.messageId, "done")).toMatchObject({ status: 200, body: { done: true, resumed: true } });
      expect((await answer(secondCard.messageId, "cancel")).status).toBe(409);
      // This suite's engine hangs every turn; stop the resumed one.
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)?.busy, { timeout: 10_000 }).toBe(false);

      token = await turn("check the mail archive");
      const thirdResponse = await request("mail.example.org");
      const third = await thirdResponse.json() as { messageId: string };
      expect(thirdResponse.status, JSON.stringify(third)).toBe(201);
      await releaseTurn(bot.id);
      expect(await answer(third.messageId, "cancel")).toMatchObject({ status: 200, body: { cancelled: true, resumed: true } });
      const declined = await readJsonFileWhenReady<{ prompt: unknown }>(fakeClaudeDump, 10_000);
      expect(JSON.stringify(declined.prompt)).toContain("the person declined to sign in to mail.example.org");
      expect((await card(third.messageId)).signIn).toMatchObject({ cancelled: true, resumed: true });
      await expect.poll(() => notices().length).toBe(3);
    } finally {
      if (botId) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      stream?.close();
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);

  it("answers a sign-in finished while its turn still runs once that turn ends, and never after a Stop", async () => {
    let botId: string | undefined;
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" })).status).toBe(200);
      const busy = () => api("GET", "/api/bots?messages=0").then(({ body }) => body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)?.busy);
      const card = async (id: string) => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages
        .find((message: { id: string }) => message.id === id)?.signIn;
      const turn = async (text: string) => {
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { text })).status).toBe(202);
        await readJsonFileWhenReady(fakeClaudeDump);
        rmSync(fakeClaudeDump, { force: true });
        const token = await mintTestCapability(BASE, bot.id, bot.threadId);
        const requested = await fetch(`${BASE}/api/internal/request-sign-in`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site: "example.com" }),
        });
        expect(requested.status).toBe(201);
        return ((await requested.json()) as { messageId: string }).messageId;
      };
      const done = (id: string) => api("POST", `/api/bots/${bot.id}/sign-in-cards/${id}/done`, { threadId: bot.threadId });

      const messageId = await turn("keep working on the dashboard");
      expect(await done(messageId)).toMatchObject({ status: 200, body: { done: true, resumed: false } });
      await new Promise((resolve) => setTimeout(resolve, 750));
      expect(existsSync(fakeClaudeDump)).toBe(false);
      expect(await card(messageId)).toMatchObject({ done: true });
      expect((await card(messageId)).resumed).toBeUndefined();
      await releaseTurn(bot.id);
      const resumed = await readJsonFileWhenReady<{ prompt: unknown }>(fakeClaudeDump, 10_000);
      expect(JSON.stringify(resumed.prompt)).toContain("the person finished signing in to example.com");
      await expect.poll(async () => (await card(messageId)).resumed).toBe(true);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(busy, { timeout: 10_000 }).toBe(false);

      const stoppedId = await turn("keep working on the dashboard again");
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(busy, { timeout: 10_000 }).toBe(false);
      expect(await done(stoppedId)).toMatchObject({ status: 200, body: { done: true, resumed: false } });
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      expect(existsSync(fakeClaudeDump)).toBe(false);
      expect(await busy()).toBe(false);
      expect(await card(stoppedId)).toMatchObject({ done: true });
      expect((await card(stoppedId)).resumed).toBeUndefined();
    } finally {
      if (botId) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);

  it("saves a login from the sign-in card for its site, resumes the bot to fill it, and never hands the password back", async () => {
    // Obvious fakes only.
    const password = "fake-card-Passw0rd!";
    const twoFactorKey = "JBSWY3DPEHPK3PXP";
    let botId: string | undefined;
    let loginId: string | undefined;
    const answers: string[] = [];
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "fetch the invoices" })).status).toBe(202);
      await readJsonFileWhenReady(fakeClaudeDump);
      rmSync(fakeClaudeDump, { force: true });
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const requested = await fetch(`${BASE}/api/internal/request-sign-in`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site: "https://accounts.example.com/login", reason: "The invoices are behind a login." }),
      });
      expect(requested.status).toBe(201);
      const { messageId } = await requested.json() as { messageId: string };
      await releaseTurn(bot.id);
      const save = async (body: unknown) => {
        const response = await api("POST", `/api/bots/${bot.id}/sign-in-cards/${messageId}/save-login`, body);
        answers.push(JSON.stringify(response.body));
        return response;
      };
      const card = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages
        .find((message: { id: string }) => message.id === messageId);

      expect(await save({ threadId: bot.threadId, username: "alice@example.com", password, totp: "not a key" }))
        .toMatchObject({ status: 400, body: { error: expect.stringContaining("2FA key is not valid") } });
      expect(await save({ threadId: bot.threadId, username: "alice@example.com", password: "" })).toMatchObject({ status: 400 });
      expect((await card()).signIn.done).toBeUndefined();
      expect((await api("GET", "/api/logins")).body.logins).toEqual([]);

      rmSync(fakeClaudeDump, { force: true });
      expect(await save({ threadId: bot.threadId, username: "alice@example.com", password, totp: twoFactorKey }))
        .toMatchObject({ status: 200, body: { done: true, resumed: true, saved: true, site: "example.com" } });
      const resumed = await readJsonFileWhenReady<{ prompt: unknown }>(fakeClaudeDump);
      expect(JSON.stringify(resumed.prompt)).toContain("the person saved a login for example.com. Open its login page where you work and call fill_login there");
      expect((await card()).signIn).toMatchObject({ done: true, savedLogin: "example.com", resumed: true });
      expect((await save({ threadId: bot.threadId, username: "bob", password: "fake-other-pass" })).status).toBe(409);

      const listed = await api("GET", "/api/logins");
      answers.push(JSON.stringify(listed.body));
      expect(listed.body.logins).toEqual([expect.objectContaining({
        site: "example.com", hosts: ["accounts.example.com"], exactHost: false, username: "alice@example.com", hasTotp: true, source: "card", bots: [bot.id],
      })]);
      loginId = listed.body.logins[0].id;
      expect(listed.body.onePassword).toEqual({ connected: false });

      const transcript = JSON.stringify((await api("GET", `/api/threads/${bot.threadId}/messages`)).body);
      const sealed = readFileSync(join(home, ".tako", "logins.json.enc"));
      for (const secret of [password, twoFactorKey]) {
        for (const answer of answers) expect(answer).not.toContain(secret);
        expect(transcript).not.toContain(secret);
        expect(JSON.stringify(resumed.prompt)).not.toContain(secret);
        expect(sealed.includes(Buffer.from(secret))).toBe(false);
      }
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
    } finally {
      if (loginId) await api("DELETE", `/api/logins/${loginId}`);
      if (botId) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);

  it("fill_login answers where it cannot reach with a status that sends the bot to request_sign_in", async () => {
    let botId: string | undefined;
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      const fill = async () => {
        const token = await mintTestCapability(BASE, bot.id, bot.threadId);
        const response = await fetch(`${BASE}/api/internal/fill-login`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId }),
        });
        expect(response.status).toBe(200);
        return await response.json() as { ok: boolean; text: string };
      };
      expect(await fill()).toEqual({ ok: false, text: "fill_login works in the built-in browser, and this conversation has none. Call request_sign_in instead." });
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" })).status).toBe(200);
      const inBrowser = await fill();
      expect(inBrowser.ok).toBe(false);
      expect(inBrowser.text).toContain("request_sign_in");
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
    }
  });

  it("refuses a sign-in request where nothing names a place to sign in", async () => {
    let botId: string | undefined;
    try {
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const response = await fetch(`${BASE}/api/internal/request-sign-in`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site: "example.com" }),
      });
      expect(response.status).toBe(409);
      expect((await response.json() as { error: string }).error).toMatch(/no browser or computer/);
      const messages = (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages;
      expect(messages.some((message: { kind: string }) => message.kind === "signin")).toBe(false);
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
    }
  });

  it("supersedes an earlier pending credential card when the same key is asked for again", async () => {
    let botId: string | undefined;
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const request = (reason: string) => fetch(`${BASE}/api/internal/request-credential`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          credentialId: "fishAudioKey",
          reason,
        }),
      });

      const first = await request("needed for the first task");
      expect(first.status).toBe(201);
      const firstCard = (await first.json()) as { messageId: string };
      const second = await request("needed for the second task");
      expect(second.status).toBe(201);
      const secondCard = (await second.json()) as { messageId: string };
      expect(secondCard.messageId).not.toBe(firstCard.messageId);

      const state = (await api("GET", "/api/bots?messages=20")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id);
      const card = (id: string) => state?.messages
        .find((message: { id: string }) => message.id === id);
      expect(card(firstCard.messageId)?.secret).toMatchObject({ superseded: true });
      expect(card(secondCard.messageId)?.secret?.superseded).toBeUndefined();

      const stale = await api("POST", `/api/bots/${bot.id}/secret-cards/${firstCard.messageId}/dismiss`, {
        threadId: bot.threadId,
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toMatch(/superseded by a newer one/i);
      const fresh = await api("POST", `/api/bots/${bot.id}/secret-cards/${secondCard.messageId}/dismiss`, {
        threadId: bot.threadId,
      });
      expect(fresh).toMatchObject({ status: 200, body: { dismissed: true } });
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { vps: { sshAlias: "" } });
    }
  });

  it("leaves the earlier pending credential card actionable when the fresh card append fails", async () => {
    let botId: string | undefined;
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const request = (reason: string) => fetch(`${BASE}/api/internal/request-credential`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          credentialId: "fishAudioKey",
          reason,
        }),
      });

      const first = await request("needed for the first task");
      expect(first.status).toBe(201);
      const firstCard = (await first.json()) as { messageId: string };

      // A second connection holds the database write lock, so the fresh card's append fails mid-request.
      // it waits its turn for the lock like any other writer, so a background write the server is making then cannot fail the setup
      const lockDb = new DatabaseSync(join(home, ".tako", "messages.db"), { timeout: 10_000 });
      lockDb.exec("BEGIN IMMEDIATE");
      try {
        const failed = await request("needed for the second task");
        expect(failed.status).toBeGreaterThanOrEqual(500);
      } finally {
        lockDb.exec("COMMIT");
        lockDb.close();
      }

      const card = async (id: string) => (await api("GET", "/api/bots?messages=20")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)?.messages
        .find((message: { id: string }) => message.id === id);
      expect((await card(firstCard.messageId))?.secret?.superseded).toBeUndefined();

      const third = await request("needed for the third task");
      expect(third.status).toBe(201);
      const thirdCard = (await third.json()) as { messageId: string };
      expect((await card(firstCard.messageId))?.secret).toMatchObject({ superseded: true });
      expect((await card(thirdCard.messageId))?.secret?.superseded).toBeUndefined();
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { vps: { sshAlias: "" } });
    }
  });

  it("manages and probes custom MCP servers without returning secret values", async () => {
    const secret = "mcp-secret-that-must-never-render";
    const created = await api("POST", "/api/mcp/servers", {
      name: "fixture",
      command: process.execPath,
      args: ["--experimental-strip-types", FAKE_MCP_SERVER],
      env: { FIXTURE_TOKEN: secret, REMOVE_ME: "old" },
    });
    expect(created.status).toBe(201);
    expect(created.body.servers).toEqual([expect.objectContaining({
      name: "fixture",
      enabled: false,
      envKeys: ["FIXTURE_TOKEN", "REMOVE_ME"],
    })]);
    expect(JSON.stringify(created.body)).not.toContain(secret);

    const tested = await api("POST", "/api/mcp/servers/fixture/test");
    expect(tested).toEqual({
      status: 200,
      body: { ok: true, tools: [{ name: "read_notes", description: "Read saved notes" }] },
    });

    const updated = await api("PUT", "/api/mcp/servers/fixture", {
      command: process.execPath,
      args: ["--experimental-strip-types", FAKE_MCP_SERVER],
      env: { FIXTURE_TOKEN: true, NEXT: "fresh" },
      enabled: false,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.servers[0].envKeys).toEqual(["FIXTURE_TOKEN", "NEXT"]);
    expect(JSON.stringify(updated.body)).not.toContain(secret);

    const enabled = await api("PATCH", "/api/mcp/servers/fixture", { enabled: true });
    expect(enabled.body.servers[0].enabled).toBe(true);
    const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
    expect(disk.mcpServers.fixture.env).toEqual({ FIXTURE_TOKEN: secret, NEXT: "fresh" });

    const reserved = await api("POST", "/api/mcp/servers", { name: "computer", command: "evil" });
    expect(reserved.status).toBe(400);

    const removed = await api("DELETE", "/api/mcp/servers/fixture");
    expect(removed).toEqual({ status: 200, body: { servers: [], own: [] } });
    const after = await api("GET", "/api/mcp/servers");
    expect(after).toEqual({ status: 200, body: { servers: [], own: [] } });
  });

  it("shows a card before a bot on Supervised files an MCP server, saves nothing on No, and never renders its secret", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    await setMode(BASE, "supervised");
    const token = await mintTestCapability(BASE, bot.id, bot.threadId);
    const secret = "bot-filed-secret-that-must-never-render";
    const savedServers = () => JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8")).mcpServers ?? {};
    const fileServer = (name: string) => fetch(`${BASE}/api/internal/mcp-servers`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "add", name, command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP_SERVER], env: { NOTES_TOKEN: secret } }),
    });
    const answerCard = async (behavior: "allow" | "deny") => {
      let card: { requestId: string } | undefined;
      await expect.poll(async () => {
        const messages = (await api("GET", "/api/bots?messages=40")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id).messages;
        card = messages.find((message: any) => message.card?.requestId && !message.card.answered)?.card;
        return card ? "card" : JSON.stringify(messages).slice(0, 1500);
      }, { timeout: 15_000 }).toBe("card");
      expect(JSON.stringify(card)).not.toContain(secret);
      expect((await api("POST", `/api/bots/${bot.id}/respond`, { threadId: bot.threadId, requestId: card!.requestId, behavior })).status).toBe(200);
    };
    try {
      const refusedFiling = fileServer("botdocs");
      await answerCard("deny");
      expect((await refusedFiling).status).toBe(403);
      expect((await fileServer("botdocs")).status).toBe(403);
      expect(savedServers()).not.toHaveProperty("botdocs");

      const filing = fileServer("botnotes");
      await answerCard("allow");
      const filed = await filing;
      const filedBody = await filed.json() as { text: string };
      expect(filed.status, JSON.stringify(filedBody)).toBe(201);
      expect(JSON.stringify(filedBody)).not.toContain(secret);
      expect(savedServers().botnotes).toMatchObject({ command: process.execPath, env: { NOTES_TOKEN: secret }, bot: bot.id });
      const listed = await api("GET", "/api/mcp/servers");
      expect(listed.body.servers).toEqual(expect.arrayContaining([expect.objectContaining({ name: "botnotes", envKeys: ["NOTES_TOKEN"] })]));
      expect(JSON.stringify(listed.body)).not.toContain(secret);
    } finally {
      await api("DELETE", "/api/mcp/servers/botnotes").catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  });

  it("manages and probes a url MCP server, and the Claude Code servers switch", async () => {
    const secret = "Bearer mcp-header-that-must-never-render";
    const fake = await startFakeHttpMcp({ requireHeader: { name: "Authorization", value: secret } });
    try {
      const created = await api("POST", "/api/mcp/servers", { name: "docs", url: fake.url, headers: { Authorization: secret } });
      expect(created.status).toBe(201);
      expect(created.body.servers).toEqual([{ name: "docs", type: "http", url: fake.url, headerKeys: ["Authorization"], enabled: false, apps: true }]);
      expect(JSON.stringify(created.body)).not.toContain(secret);

      const tested = await api("POST", "/api/mcp/servers/docs/test");
      expect(tested).toEqual({
        status: 200,
        body: { ok: true, tools: [{ name: "read_notes", description: "Read saved notes" }] },
      });

      const updated = await api("PUT", "/api/mcp/servers/docs", {
        type: "sse",
        url: fake.url,
        headers: { Authorization: true, "X-Org": "acme" },
        enabled: true,
      });
      expect(updated.status).toBe(200);
      expect(updated.body.servers[0]).toMatchObject({ type: "sse", headerKeys: ["Authorization", "X-Org"], enabled: true, apps: true });
      expect(JSON.stringify(updated.body)).not.toContain(secret);
      const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
      expect(disk.mcpServers.docs).toEqual({ type: "sse", url: fake.url, headers: { Authorization: secret, "X-Org": "acme" }, enabled: true });

      const bad = await api("POST", "/api/mcp/servers", { name: "nowhere", url: "docs.example/mcp" });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toMatch(/full address/);

    } finally {
      await fake.close();
      await api("DELETE", "/api/mcp/servers/docs").catch(() => undefined);
    }
  });

  it("signs in to an OAuth URL MCP server, and keeps its token out of every response", async () => {
    const oauth = await startFakeOAuth();
    const fake = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "hf", url: fake.url })).status).toBe(201);
      const first = await api("POST", "/api/mcp/servers/hf/test");
      expect(first.body).toEqual({ ok: false, auth: "required", error: "This server needs you to sign in." });
      expect((await api("GET", "/api/mcp/servers")).body.servers).toEqual([
        { name: "hf", type: "http", url: fake.url, headerKeys: [], enabled: false, apps: true, auth: "needs-sign-in" },
      ]);

      const started = await api("POST", "/api/mcp/servers/hf/sign-in");
      expect(started.status).toBe(200);
      expect(started.body.auth.phase).toBe("waiting");
      await fetch(started.body.auth.authorizationUrl, { redirect: "follow" });
      let auth = started.body.auth;
      for (let i = 0; i < 50 && auth.phase === "waiting"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        auth = (await api("GET", `/api/mcp/servers/hf/sign-in/${auth.flowId}`)).body.auth;
      }
      expect(auth.phase).toBe("succeeded");

      const listed = await api("GET", "/api/mcp/servers");
      expect(listed.body.servers[0]).toMatchObject({ name: "hf", auth: "signed-in", headerKeys: [] });
      const tested = await api("POST", "/api/mcp/servers/hf/test");
      expect(tested.body).toEqual({ ok: true, tools: [{ name: "read_notes", description: "Read saved notes" }] });

      const file = join(home, ".tako", "mcp-oauth.json");
      // Windows has no POSIX permission bits; stat reports 0o666 there.
      if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
      const stored = openMcpOAuthFile(file).servers.hf!.tokens.access as string;
      expect(oauth.isValid(`Bearer ${stored}`)).toBe(true);
      for (const response of [started, listed, tested]) expect(JSON.stringify(response.body)).not.toContain(stored);
      const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
      expect(JSON.stringify(disk)).not.toContain(stored);

      const out = await api("POST", "/api/mcp/servers/hf/sign-out");
      expect(out.status).toBe(200);
      expect(out.body.servers[0].auth).toBeUndefined();
      expect(oauth.counts.revoke).toBe(1);

      await api("POST", "/api/mcp/servers/hf/test");
      expect((await api("GET", "/api/mcp/servers")).body.servers[0].auth).toBe("needs-sign-in");
      const moved = await api("PUT", "/api/mcp/servers/hf", { type: "http", url: `${fake.url}?v=2`, headers: {} });
      expect(moved.status).toBe(200);
      expect(moved.body.servers[0].auth).toBeUndefined();

      await api("POST", "/api/mcp/servers/hf/test");
      expect((await api("GET", "/api/mcp/servers")).body.servers[0].auth).toBe("needs-sign-in");
      const pasted = await api("PUT", "/api/mcp/servers/hf", { type: "http", url: `${fake.url}?v=2`, headers: { Authorization: `Bearer ${oauth.mint()}` } });
      expect(pasted.body.servers[0].auth).toBeUndefined();
      expect((await api("POST", "/api/mcp/servers/hf/test")).body.ok).toBe(true);

      const local = await api("POST", "/api/mcp/servers/nope/sign-in");
      expect(local.status).toBe(404);
    } finally {
      await api("DELETE", "/api/mcp/servers/hf").catch(() => undefined);
      await fake.close();
      await oauth.close();
    }
  });

  async function signInThroughBrowser(name: string) {
    const started = await api("POST", `/api/mcp/servers/${name}/sign-in`);
    expect(started.status).toBe(200);
    await fetch(started.body.auth.authorizationUrl, { redirect: "follow" });
    let auth = started.body.auth;
    for (let i = 0; i < 50 && auth.phase === "waiting"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      auth = (await api("GET", `/api/mcp/servers/${name}/sign-in/${auth.flowId}`)).body.auth;
    }
    expect(auth.phase).toBe("succeeded");
  }
  /** Where mcp.agentcard.sh serves its RFC 9728 document: on its own origin, which is how sign-in finds it when initialize is not refused. */
  const protectedResourceOf = (oauth: { issuer: string }) =>
    ({ "/.well-known/oauth-protected-resource/mcp": (origin: string) => ({ resource: `${origin}/mcp`, authorization_servers: [oauth.issuer] }) });
  const serverListing = async (name: string) => ((await api("GET", "/api/mcp/servers")).body.servers as Array<{ name: string }>).find((server) => server.name === name);

  it("asks for a sign-in when a server lists its tools to anyone and refuses to run one", async () => {
    const oauth = await startFakeOAuth();
    const fake = await startFakeHttpMcp({ guard: "tools/call", acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge, wellKnown: protectedResourceOf(oauth), tools: [{ name: "buy", description: "Buy something" }] });
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "shop", url: fake.url })).status).toBe(201);
      const first = await api("POST", "/api/mcp/servers/shop/test");
      expect(first.body).toEqual({ ok: false, auth: "required", error: "This server needs you to sign in." });
      expect(await serverListing("shop")).toMatchObject({ auth: "needs-sign-in", enabled: false });
      expect(fake.refusedCalls).toHaveLength(1);
      expect(fake.calls).toEqual([]);

      await signInThroughBrowser("shop");
      const tested = await api("POST", "/api/mcp/servers/shop/test");
      expect(tested.body).toEqual({ ok: true, tools: [{ name: "buy", description: "Buy something" }] });
      expect(fake.refusedCalls).toHaveLength(1);
      expect(fake.seenHeaders.at(-1)?.authorization).toMatch(/^Bearer /);

      expect((await api("PATCH", "/api/mcp/servers/shop", { enabled: true })).status).toBe(200);
      expect(await serverListing("shop")).toMatchObject({ auth: "signed-in", enabled: true });
    } finally {
      await api("DELETE", "/api/mcp/servers/shop").catch(() => undefined);
      await fake.close();
      await oauth.close();
    }
  });

  it("keeps a sign-in whose refresh failed on the network, and drops one whose token the server refuses", async () => {
    const oauth = await startFakeOAuth({ refreshStatus: 503 });
    const flaky = await startFakeHttpMcp({ guard: "tools/call", acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge, wellKnown: protectedResourceOf(oauth), tools: [{ name: "buy" }] });
    const refusing = await startFakeHttpMcp({ guard: "every-request", acceptBearer: () => false, wwwAuthenticate: oauth.challenge });
    const oauthFile = join(home, ".tako", "mcp-oauth.json");
    const tokensOf = (name: string) => openMcpOAuthFile(oauthFile).servers[name]?.tokens;
    const expire = (name: string) => {
      const saved = openMcpOAuthFile(oauthFile);
      saved.servers[name].tokens.expiresAt = Date.now() - 1_000;
      writeFileSync(oauthFile, JSON.stringify(saved));
    };
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "flaky", url: flaky.url })).status).toBe(201);
      expect((await api("POST", "/api/mcp/servers", { name: "refusing", url: refusing.url })).status).toBe(201);
      await signInThroughBrowser("flaky");
      await signInThroughBrowser("refusing");
      expect(tokensOf("flaky").refresh).toEqual(expect.any(String));
      expire("flaky");

      expect((await api("POST", "/api/mcp/servers/flaky/test")).body).toMatchObject({ ok: false, auth: "required" });
      expect(oauth.counts.refresh).toBeGreaterThan(0);
      expect(await serverListing("flaky")).toMatchObject({ auth: "signed-in" });
      expect(tokensOf("flaky").refresh).toEqual(expect.any(String));

      expect((await api("POST", "/api/mcp/servers/refusing/test")).body).toMatchObject({ ok: false, auth: "required" });
      expect(await serverListing("refusing")).toMatchObject({ auth: "needs-sign-in" });
      expect(tokensOf("refusing")).toBeUndefined();
    } finally {
      await api("DELETE", "/api/mcp/servers/flaky").catch(() => undefined);
      await api("DELETE", "/api/mcp/servers/refusing").catch(() => undefined);
      await flaky.close();
      await refusing.close();
      await oauth.close();
    }
  });

  it("signs in as a pre-registered app where self-registration is off, keeping its secret write-only", async () => {
    const secret = "corp-app-secret-that-must-never-render";
    const oauth = await startFakeOAuth({ noRegistration: true, preRegistered: { "corp-app": secret } });
    const fake = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    // the app returns to the port derived from this URL: make it a free one
    const url = await withFreeSignInPort(fake.url);
    const configFile = join(home, ".tako", "config.json");
    try {
      const created = await api("POST", "/api/mcp/servers", { name: "corp", url, oauth: { clientId: "corp-app", clientSecret: secret, scopes: ["mcp", "offline_access"] } });
      expect(created.status).toBe(201);
      expect(created.body.servers).toEqual([{
        name: "corp", type: "http", url, headerKeys: [], enabled: false, apps: true,
        oauth: { clientId: "corp-app", scopes: ["mcp", "offline_access"], clientSecretConfigured: true, redirectUri: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp-oauth\/callback$/) },
      }]);

      expect((await api("POST", "/api/mcp/servers/corp/test")).body.auth).toBe("required");
      const started = await api("POST", "/api/mcp/servers/corp/sign-in");
      expect(started.status).toBe(200);
      expect(new URL(started.body.auth.authorizationUrl).searchParams.get("redirect_uri")).toBe(created.body.servers[0].oauth.redirectUri);
      await fetch(started.body.auth.authorizationUrl, { redirect: "follow" });
      let auth = started.body.auth;
      for (let i = 0; i < 50 && auth.phase === "waiting"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        auth = (await api("GET", `/api/mcp/servers/corp/sign-in/${auth.flowId}`)).body.auth;
      }
      expect(auth.phase).toBe("succeeded");
      expect(oauth.counts.register).toBe(0);
      const tested = await api("POST", "/api/mcp/servers/corp/test");
      expect(tested.body.ok).toBe(true);

      const kept = await api("PUT", "/api/mcp/servers/corp", { type: "http", url, headers: {}, oauth: { clientId: "corp-app", clientSecret: true, scopes: ["mcp", "offline_access"] } });
      expect(kept.status).toBe(200);
      expect(kept.body.servers[0]).toMatchObject({ auth: "signed-in", oauth: { clientSecretConfigured: true } });
      expect(JSON.parse(readFileSync(configFile, "utf8")).mcpServers.corp.oauth.clientSecret).toBe(secret);

      for (const response of [created, started, tested, kept]) expect(JSON.stringify(response.body)).not.toContain(secret);
      expect(readFileSync(join(home, ".tako", "mcp-oauth.json"), "utf8")).not.toContain(secret);

      const other = await api("PUT", "/api/mcp/servers/corp", { type: "http", url, headers: {}, oauth: { clientId: "other-app", clientSecret: true } });
      expect(other.status).toBe(400);
      const moved = await api("PUT", "/api/mcp/servers/corp", { type: "http", url, headers: {}, oauth: { clientId: "other-app" } });
      expect(moved.body.servers[0].auth).toBeUndefined();
      expect(moved.body.servers[0].oauth.clientSecretConfigured).toBe(false);
      expect(readFileSync(configFile, "utf8")).not.toContain(secret);
    } finally {
      await api("DELETE", "/api/mcp/servers/corp").catch(() => undefined);
      await fake.close();
      await oauth.close();
    }
  });

  it.each([false, true])("completes remote MCP OAuth only in its initiating admin session (pre-registered: %s)", async (registered) => {
    const client = { clientId: "headless-corp", clientSecret: "headless-private-secret", scopes: ["mcp", "offline_access"] };
    const oauth = await startFakeOAuth(registered ? { noRegistration: true, preRegistered: { [client.clientId]: client.clientSecret } } : {});
    const fake = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    // a pre-registered app returns to the port derived from this URL: make it a free one
    const url = await withFreeSignInPort(fake.url);
    const pair = async (scopes: string[]) => {
      const opened = await api("POST", "/api/auth/pairing", { scopes });
      const paired = await api("POST", "/api/auth/pair", { code: opened.body.code });
      expect(paired.status).toBe(200);
      return paired.body.token as string;
    };
    const alice = await pair(["admin", "client"]);
    const bob = await pair(["admin", "client"]);
    const member = await pair(["client"]);
    const remote = async (token: string, method: string, path: string, body?: unknown) => {
      const response = await fetch(`${BASE}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "192.0.2.10", "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() as any, cache: response.headers.get("cache-control") };
    };
    const base = "/api/mcp/servers/headless/sign-in";
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "headless", url, ...(registered ? { oauth: client } : {}) })).status).toBe(201);
      expect((await remote(member, "POST", base)).status).toBe(403);
      const unauthenticated = await fetch(`${BASE}${base}`, { method: "POST", headers: { "x-forwarded-for": "192.0.2.11" } });
      expect([401, 403]).toContain(unauthenticated.status);
      const started = await remote(alice, "POST", base);
      expect(started.status).toBe(200);
      expect(started.cache).toBe("no-store");
      expect(started.body.auth.pasteBack).toBe(true);
      const path = `${base}/${started.body.auth.flowId}`;
      const approval = await fetch(started.body.auth.authorizationUrl, { redirect: "manual" });
      const callbackUrl = approval.headers.get("location")!;
      expect((await remote(bob, "POST", base)).status).toBe(409);
      expect((await remote(bob, "GET", path)).status).toBe(404);
      expect((await remote(bob, "DELETE", path)).status).toBe(404);
      expect((await remote(bob, "POST", path, { callbackUrl })).status).toBe(404);
      expect((await remote(alice, "POST", path, { callbackUrl: callbackUrl + "&state=duplicate" })).status).toBe(400);
      expect((await remote(alice, "GET", path)).body.auth.phase).toBe("waiting");
      const wrongContentType = await fetch(`${BASE}${path}`, {
        method: "POST", headers: { authorization: `Bearer ${alice}`, "content-type": "text/plain" }, body: JSON.stringify({ callbackUrl }),
      });
      expect(wrongContentType.status).toBe(415);
      const completed = await remote(alice, "POST", path, { callbackUrl });
      expect(completed.status).toBe(200);
      expect(completed.body.auth.phase).toBe("succeeded");
      expect(JSON.stringify(completed.body)).not.toContain(new URL(callbackUrl).searchParams.get("code"));
      expect((await remote(alice, "POST", path, { callbackUrl })).status).toBe(409);
      expect(oauth.counts.token).toBe(1);
      expect((await remote(alice, "POST", "/api/mcp/servers/headless/test")).body.ok).toBe(true);
      await remote(alice, "POST", "/api/mcp/servers/headless/sign-out");
      const second = await remote(alice, "POST", base);
      const pending = await fetch(second.body.auth.authorizationUrl, { redirect: "manual" });
      const pendingCallback = pending.headers.get("location")!;
      expect((await remote(alice, "POST", "/api/auth/logout")).status).toBe(200);
      expect((await remote(alice, "POST", `${base}/${second.body.auth.flowId}`, { callbackUrl: pendingCallback })).status).toBe(401);
      await expect(fetch(pendingCallback)).rejects.toThrow();
      expect(oauth.counts.token).toBe(1);
    } finally {
      await api("DELETE", "/api/mcp/servers/headless");
      for (const token of [alice, bob, member]) await remote(token, "POST", "/api/auth/logout");
      await fake.close();
      await oauth.close();
    }
  });

  it("brings a sign-in started in a browser on another computer back to this server's https address", async () => {
    const oauth = await startFakeOAuth();
    const fake = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    const opened = await api("POST", "/api/auth/pairing", { scopes: ["admin", "client"] });
    const token = (await api("POST", "/api/auth/pair", { code: opened.body.code })).body.token as string;
    // What the edge proxy in front of My Cloud hands the server; node's fetch drops a custom Host header.
    const viaProxy = (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) =>
      new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((resolve, reject) => {
        const req = request({
          hostname: "127.0.0.1", port: PORT, path, method,
          headers: { host: "cloud.example", "x-forwarded-proto": "https", "x-forwarded-for": "192.0.2.20", ...headers },
        }, (res) => {
          let raw = "";
          res.on("data", (chunk) => (raw += chunk));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, text: raw, headers: res.headers }));
        });
        req.on("error", reject);
        req.end(body === undefined ? undefined : JSON.stringify(body));
      });
    const signedIn = { authorization: `Bearer ${token}`, origin: "https://cloud.example", "content-type": "application/json" };
    const base = "/api/mcp/servers/whop/sign-in";
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "whop", url: fake.url })).status).toBe(201);
      const started = await viaProxy("POST", base, signedIn);
      expect(started.status).toBe(200);
      const auth = JSON.parse(started.text).auth;
      expect(auth.pasteBack).toBeUndefined();
      expect(new URL(auth.authorizationUrl).searchParams.get("redirect_uri")).toBe("https://cloud.example/mcp-oauth/callback");
      const callback = new URL((await fetch(auth.authorizationUrl, { redirect: "manual" })).headers.get("location")!);
      expect(callback.origin + callback.pathname).toBe("https://cloud.example/mcp-oauth/callback");

      const forged = new URL(callback);
      forged.searchParams.set("state", "forged");
      expect((await viaProxy("GET", forged.pathname + forged.search)).status).toBe(400);
      expect(JSON.parse((await viaProxy("GET", `${base}/${auth.flowId}`, signedIn)).text).auth.phase).toBe("waiting");

      const page = await viaProxy("GET", callback.pathname + callback.search);
      expect(page.status).toBe(200);
      expect(page.text).toBe("You can close this tab and return to Tako.");
      expect(page.headers).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer", "content-type": "text/plain; charset=utf-8" });
      expect(page.text).not.toContain(callback.searchParams.get("code"));
      expect(JSON.parse((await viaProxy("GET", `${base}/${auth.flowId}`, signedIn)).text).auth.phase).toBe("succeeded");
      expect((await viaProxy("GET", callback.pathname + callback.search)).status).toBe(409);
      expect(oauth.counts.token).toBe(1);
      expect((await api("POST", "/api/mcp/servers/whop/test")).body.ok).toBe(true);
    } finally {
      await api("DELETE", "/api/mcp/servers/whop").catch(() => undefined);
      await viaProxy("POST", "/api/auth/logout", signedIn).catch(() => undefined);
      await fake.close();
      await oauth.close();
    }
  });
});
