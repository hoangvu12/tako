import { readEventLog, readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { openSse } from "./testing/sse.ts";
import { BASE, home, fakeClaudeDump, fakeVpsFixture, fakeDockerLog, fakeSharedVpsFixture, managedVpsNameForFixture, api, claudePrompts, reachForComputer, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("keeps a VPS computer's status passive and allows manual wake", async () => {
    let botId = "";
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "per-bot" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      const passiveOffset = existsSync(fakeDockerLog) ? readFileSync(fakeDockerLog, "utf8").length : 0;
      const passive = await api("GET", `/api/bots/${bot.id}/computer`);
      expect(passive).toMatchObject({ status: 200, body: { backend: "vps", configured: true, ready: false } });
      expect(readFileSync(fakeDockerLog, "utf8").slice(passiveOffset)).not.toMatch(/ (?:run|start|create|build|pull)(?: |$)/m);
      const provision = await api("POST", `/api/bots/${bot.id}/computer/provision`, {});
      expect(provision).toMatchObject({ status: 200, body: { ready: true, resourceKey: passive.body.resourceKey } });
      expect((await api("POST", `/api/bots/${bot.id}/computer/provision`, {}))).toMatchObject({ status: 200, body: { ready: true } });
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared" } });
    }
  });

  it("shares one cloud computer across two bots' turns", async () => {
    const botIds: string[] = [];
    const idle = async (botId: string) => {
      try {
        await expect.poll(async () =>
          (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: { id: string }) => bot.id === botId)?.busy,
        { timeout: 10_000 }).toBe(false);
      } catch (error) {
        const bot = (await api("GET", "/api/bots?messages=6")).body.bots.find((candidate: { id: string }) => candidate.id === botId);
        throw new Error(`${(error as Error).message}\nbox calls: ${readFileSync(fakeDockerLog, "utf8").slice(-1500)}\nthread: ${JSON.stringify(bot?.messages ?? null).slice(0, 1500)}`);
      }
    };
    type ComputerDump = { mcpConfig: { mcpServers: { computer?: unknown } } };
    let promptBaseline = 0;
    const promptedOnSharedComputer = async (count: number, botId: string) => {
      try {
        await expect.poll(() => claudePrompts().length - promptBaseline, { timeout: 5_000 }).toBe(count);
      } catch (error) {
        const bot = (await api("GET", "/api/bots?messages=5")).body.bots.find((candidate: { id: string }) => candidate.id === botId);
        const kinds = (await api("GET", "/api/instances")).body.instances
          .map((i: { instanceId: string; driverKind: string; snapshot: { state: string } }) => `${i.instanceId}:${i.driverKind}:${i.snapshot.state}`);
        throw new Error(`${(error as Error).message}\nbox calls: ${readFileSync(fakeDockerLog, "utf8").slice(-1500)}\nthread: ${JSON.stringify(bot?.messages ?? null)}\ninstances: ${kinds.join(" ")}\nclaude dump: ${existsSync(fakeClaudeDump)}`);
      }
    };
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", independentScreens: false } })).status).toBe(200);
      for (const name of ["Direct shared", "Second shared"]) {
        const bot = (await api("POST", "/api/bots", { name,
          modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).body.bot;
        botIds.push(bot.id);
      }
      const worksOnCloud = async (botId: string, threadId: string) =>
        expect((await api("PATCH", `/api/bots/${botId}/tasks/${threadId}`, { surface: "cloud" })).status).toBe(200);
      for (const bot of (await api("GET", "/api/bots?messages=0")).body.bots) if (botIds.includes(bot.id)) await worksOnCloud(bot.id, bot.threadId);
      expect((await api("POST", `/api/bots/${botIds[0]}/computer/provision`, {})).body.ready).toBe(true);
      promptBaseline = claudePrompts().length;

      expect((await api("POST", `/api/bots/${botIds[0]}/computer/control`, { action: "take" })).status).toBe(200);
      expect((await api("GET", `/api/bots/${botIds[1]}/computer/control`)).body.held).toBe(true);
      expect((await api("POST", `/api/bots/${botIds[1]}/computer/sleep`, {})).status).toBe(409);
      expect((await api("PUT", "/api/config", { vps: { mode: "per-bot" } })).status).toBe(409);
      expect((await api("POST", `/api/bots/${botIds[0]}/computer/control`, { action: "release" })).status).toBe(200);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botIds[0]}/messages`, { text: "hold the shared desktop" })).status).toBe(202);
      await promptedOnSharedComputer(1, botIds[0]);
      expect((await reachForComputer())?.result?.isError).toBeFalsy();
      const pointers = await openSse(`${BASE}/api/events`);
      try {
        await reachForComputer({ name: "desktop_act", arguments: { command: "click", ref_id: "@s1:e1" } });
        expect(await pointers.until((frame) => frame.kind === "computer-pointer"), "whoever watches sees where the bot clicked")
          .toMatchObject({ botId: botIds[0], x: 120, y: 210, phase: "click" });
      } finally {
        pointers.close();
      }
      const firstThread = (await api("GET", "/api/bots?messages=0")).body.bots.find((b: { id: string }) => b.id === botIds[0]).threadId;
      const sibling = (await api("POST", `/api/bots/${botIds[0]}/tasks`, { title: "Waiting sibling" })).body.task;
      await worksOnCloud(botIds[0], sibling.threadId);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botIds[0]}/messages`, { text: "wait then cancel", threadId: sibling.threadId })).status).toBe(202);
      void reachForComputer();
      await expect.poll(async () => JSON.stringify((await api("GET", `/api/threads/${sibling.threadId}/messages`)).body),
        { timeout: 5_000 }).toMatch(/Waiting for its turn on this computer/);
      expect((await api("POST", `/api/bots/${botIds[0]}/interrupt`, { threadId: sibling.threadId })).status).toBe(200);
      await expect.poll(async () => JSON.stringify((await api("GET", `/api/threads/${sibling.threadId}/messages`)).body),
        { timeout: 5_000 }).toMatch(/Stopped waiting for the computer after /);
      const siblingMessages: Array<{ tool?: { name?: string; ok?: boolean } }> =
        (await api("GET", `/api/threads/${sibling.threadId}/messages`)).body.messages;
      expect(siblingMessages.some((message) => (message.tool?.name ?? "").startsWith("Waiting for its turn on this computer")), "the wait stays one line").toBe(false);
      const stoppedChip = siblingMessages.find((message) => (message.tool?.name ?? "").startsWith("Stopped waiting for the computer after "));
      expect(stoppedChip?.tool?.ok).toBe(true);
      // the thread's event log takes the wait's end a beat after the chip that says it
      const readSiblingEvents = () => readEventLog(join(home, ".tako"), sibling.threadId);
      await expect.poll(() => readSiblingEvents().some((event) => event.type === "turn.wait_ended"), { timeout: 10_000 }).toBe(true);
      const siblingEvents = readSiblingEvents();
      expect(siblingEvents.find((event) => event.type === "turn.wait_started")).toMatchObject({
        holder: { name: "Direct shared" },
        resource: expect.stringMatching(/^computer:/),
      });
      expect(siblingEvents.find((event) => event.type === "turn.wait_ended")).toMatchObject({
        holder: { name: "Direct shared" },
        outcome: "stopped",
      });
      expect(siblingEvents.find((event) => event.type === "turn.wait_ended").waitedMs).toBeGreaterThanOrEqual(0);
      expect(claudePrompts().length - promptBaseline, "the sibling ran from the start").toBe(2);
      expect((await api("POST", `/api/bots/${botIds[0]}/tasks/${firstThread}`, {})).status).toBe(200);
      expect((await api("POST", `/api/bots/${botIds[1]}/computer/sleep`, {})).status).toBe(409);
      expect((await api("PUT", "/api/config", { vps: { mode: "per-bot" } })).status).toBe(409);
      expect((await api("PATCH", `/api/bots/${botIds[0]}`, { vpsAlias: "fixture-vps" })).status).toBe(409);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botIds[1]}/messages`, { text: "use the occupied shared desktop" })).status).toBe(202);
      void reachForComputer();
      await expect.poll(async () => JSON.stringify((await api("GET", "/api/bots?messages=30")).body.bots.find(
        (bot: { id: string }) => bot.id === botIds[1],
      )), { timeout: 5_000 }).toMatch(/Waiting for its turn on this computer/);
      expect(claudePrompts().length - promptBaseline, "the second bot ran from the start too").toBe(3);
      expect((await api("POST", `/api/bots/${botIds[0]}/interrupt`, {})).status).toBe(200);
      await idle(botIds[0]);

      await expect.poll(async () => JSON.stringify((await api("GET", "/api/bots?messages=30")).body.bots.find(
        (bot: { id: string }) => bot.id === botIds[1],
      )), { timeout: 5_000 }).toMatch(/Computer free: continuing after waiting /);
      const waitedMessages: Array<{ event?: unknown }> = (await api("GET", "/api/bots?messages=30")).body.bots.find(
        (bot: { id: string }) => bot.id === botIds[1],
      ).messages;
      expect(waitedMessages.flatMap((message) => message.event ?? []), "one line, changed in place").toEqual([expect.objectContaining({ kind: "wait", for: "computer", state: "done", ms: expect.any(Number) })]);
      const secondThread = (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: { id: string }) => bot.id === botIds[1]).threadId;
      const secondEvents = readEventLog(join(home, ".tako"), secondThread);
      expect(secondEvents.find((event) => event.type === "turn.wait_started")).toMatchObject({
        resource: expect.stringMatching(/^computer:/),
      });
      expect(secondEvents.find((event) => event.type === "turn.wait_ended")).toMatchObject({
        outcome: "acquired",
      });
      expect((await api("POST", `/api/bots/${botIds[1]}/computer/sleep`, {})).status).toBe(409);
      expect((await api("POST", `/api/bots/${botIds[1]}/interrupt`, {})).status).toBe(200);
      await idle(botIds[1]);

      expect((await api("PUT", "/api/config", { vps: { autoStart: false } })).status).toBe(200);
      writeFileSync(fakeSharedVpsFixture, JSON.stringify({ missing: true }));
      await api("POST", `/api/bots/${botIds[1]}/computer/sleep`, {});
      const missingOffset = readFileSync(fakeDockerLog, "utf8").length;
      rmSync(fakeClaudeDump, { force: true });
      const missingPromptBaseline = claudePrompts().length;
      expect((await api("POST", `/api/bots/${botIds[0]}/messages`, { text: "do not create a replacement" })).status).toBe(202);
      await expect.poll(() => claudePrompts().length, { timeout: 5_000 }).toBe(missingPromptBaseline + 1);
      const withoutComputer = await readJsonFileWhenReady<ComputerDump>(fakeClaudeDump);
      expect(withoutComputer.mcpConfig.mcpServers.computer).toBeUndefined();
      expect(JSON.stringify(withoutComputer)).toMatch(/your computer isn't set up and the person can set it up again in Settings > Computer;/);
      expect(JSON.stringify(withoutComputer)).not.toMatch(/try again in a minute/);
      expect((await api("POST", `/api/bots/${botIds[0]}/interrupt`, {})).status).toBe(200);
      await idle(botIds[0]);
      const missingThread = JSON.stringify((await api("GET", "/api/bots?messages=30")).body.bots.find((bot: { id: string }) => bot.id === botIds[0]).messages);
      expect(missingThread).not.toMatch(/No Tako container|docker|VPS/);
      expect(claudePrompts()).toHaveLength(missingPromptBaseline + 1);
      expect(readFileSync(fakeDockerLog, "utf8").slice(missingOffset)).not.toMatch(/ (?:run|start|create|build|pull)(?: |$)/m);
    } finally {
      rmSync(fakeSharedVpsFixture, { force: true });
      for (const botId of botIds) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      for (const botId of botIds) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
      await api("PUT", "/api/config", { vps: { autoStart: true, independentScreens: true } }).catch(() => undefined);
      await api("PUT", "/api/config", { vps: { sshAlias: "" } }).catch(() => undefined);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 30_000);

  it("queues computer waiters in arrival order and estimates the wait only from history", async () => {
    let botId = "";
    let holderThread = "";
    const waiterThreads: string[] = [];
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "per-bot", independentScreens: false } })).status).toBe(200);
      // Four live threads on one bot: on a small machine's default of 3 the fourth would park in the send queue instead.
      expect((await api("PUT", "/api/config", { threads: { maxConcurrentPerBot: 6 } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots", { name: "Queue probe",
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).body.bot;
      botId = bot.id;
      // Each task message moves the active-thread pointer, so Stop must name the holder's thread.
      holderThread = bot.threadId;
      expect((await api("POST", `/api/bots/${botId}/computer/provision`, {})).body.ready).toBe(true);
      const queueBaseline = claudePrompts().length;
      const promptsOnBox = () => claudePrompts().length - queueBaseline;
      const threadMessages = async (threadId: string) =>
        ((await api("GET", `/api/threads/${threadId}/messages`)).body.messages as Array<{ tool?: { name?: string } }>);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botId}/messages`, { text: "hold the queue desktop" })).status).toBe(202);
      await expect.poll(promptsOnBox, { timeout: 5_000 }).toBe(1);
      await reachForComputer();

      for (const [index, title] of ["First waiter", "Second waiter", "Third waiter"].entries()) {
        const task = (await api("POST", `/api/bots/${botId}/tasks`, { title })).body.task;
        waiterThreads.push(task.threadId);
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${botId}/messages`, { text: `arrival ${index + 1} of the queue`, threadId: task.threadId })).status).toBe(202);
        void reachForComputer();
        await expect.poll(async () => JSON.stringify(await threadMessages(task.threadId)), { timeout: 5_000 })
          .toMatch(new RegExp(`${index + 1}(st|nd|rd) in queue`));
        expect((await threadMessages(task.threadId)).some(message => (message.tool?.name ?? "").includes("recent waits here"))).toBe(false);
        await expect.poll(() => readEventLog(join(home, ".tako"), task.threadId).find(event => event.type === "turn.wait_started"), { timeout: 5_000 })
          .toMatchObject({ position: index + 1 });
      }

      expect(promptsOnBox(), "every waiter ran from the start").toBe(4);
      expect((await api("POST", `/api/bots/${botId}/interrupt`, { threadId: holderThread })).status).toBe(200);
      await expect.poll(async () => JSON.stringify(await threadMessages(waiterThreads[0]!)), { timeout: 5_000 })
        .toMatch(/Computer free: continuing after waiting /);
      expect(JSON.stringify(await threadMessages(waiterThreads[1]!))).not.toMatch(/Computer free/);

      const fourth = (await api("POST", `/api/bots/${botId}/tasks`, { title: "Fourth waiter" })).body.task;
      waiterThreads.push(fourth.threadId);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botId}/messages`, { text: "arrival 4 wants an estimate", threadId: fourth.threadId })).status).toBe(202);
      void reachForComputer();
      await expect.poll(async () => JSON.stringify(await threadMessages(fourth.threadId)), { timeout: 5_000 }).toMatch(/3rd in queue/);
      await expect.poll(async () => JSON.stringify(await threadMessages(fourth.threadId)), { timeout: 5_000 }).toMatch(/recent waits here have taken /);
      for (const threadId of waiterThreads.slice(0, 3)) {
        const chips = (await threadMessages(threadId)).map(message => message.tool?.name ?? "");
        expect(chips.some(name => name.includes("recent waits here"))).toBe(false);
      }

      expect((await api("POST", `/api/bots/${botId}/interrupt`, { threadId: waiterThreads[0] })).status).toBe(200);
      await expect.poll(async () => JSON.stringify(await threadMessages(waiterThreads[1]!)), { timeout: 10_000 })
        .toMatch(/Computer free: continuing after waiting /);
    } finally {
      if (holderThread) await api("POST", `/api/bots/${botId}/interrupt`, { threadId: holderThread }).catch(() => undefined);
      for (const threadId of waiterThreads) await api("POST", `/api/bots/${botId}/interrupt`, { threadId }).catch(() => undefined);
      await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      if (botId) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
      await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared", independentScreens: true } }).catch(() => undefined);
      await api("PUT", "/api/config", { threads: { maxConcurrentPerBot: 3 } }).catch(() => undefined);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);

  it("answers the daily snapshot's computer counts from the real VPS inventory", async () => {
    let botId = "";
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "" } })).status).toBe(200);
      const none = await fetch(`${BASE}/api/computers/usage`);
      expect(none.status).toBe(200);
      expect(none.headers.get("cache-control")).toBe("private, no-store");
      expect(await none.json()).toEqual({ cloudComputers: 0 });
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "per-bot" } })).status).toBe(200);
      const before = (await api("GET", "/api/computers/usage")).body.cloudComputers;
      const bot = (await api("POST", "/api/bots")).body.bot;
      botId = bot.id;
      expect((await api("POST", `/api/bots/${bot.id}/computer/provision`, {})).body.ready).toBe(true);
      const counted = await fetch(`${BASE}/api/computers/usage`);
      expect(counted.status).toBe(200);
      expect(counted.headers.get("cache-control")).toBe("private, no-store");
      expect(await counted.json()).toEqual({ cloudComputers: before + 1 });
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
      await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared" } });
    }
  });

  it("removes the exact managed VPS computer with its bot", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const containerId = "a".repeat(64);
    const containerName = managedVpsNameForFixture(bot.id);
    try {
      expect((await api("PUT", "/api/config", {
        vps: { sshAlias: "fixture-vps" },
      })).status).toBe(200);
      writeFileSync(fakeVpsFixture, JSON.stringify({ id: containerId, name: containerName }));
      rmSync(fakeDockerLog, { force: true });

      const deleted = await api("DELETE", `/api/bots/${bot.id}`);

      expect(deleted).toMatchObject({ status: 200, body: { ok: true } });
      expect(readFileSync(fakeDockerLog, "utf8").split("\n")).toContain(
        `-H ssh://fixture-vps rm -f ${containerId}`,
      );
      expect(existsSync(fakeVpsFixture)).toBe(false);
      expect((await api("GET", "/api/bots?messages=0")).body.bots.some(
        (candidate: { id: string }) => candidate.id === bot.id,
      )).toBe(false);
    } finally {
      rmSync(fakeVpsFixture, { force: true });
      rmSync(fakeDockerLog, { force: true });
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
      await api("PUT", "/api/config", { vps: { sshAlias: "" } }).catch(() => undefined);
    }
  });

  it("validates the non-secret VPS alias and uses VPS for every cloud bot", async () => {
    // an earlier test's cleanup can be refused while one of its bots is still busy; start from the defaults
    await expect.poll(async () => (await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared", independentScreens: true } })).status, { timeout: 30_000 }).toBe(200);
    const before = await api("GET", "/api/bots");
    const bot = before.body.bots[0];
    expect(bot.cloudBackend).toBe("vps");

    const bad = await api("PUT", "/api/config", { vps: { sshAlias: "prod; reboot" } });
    expect(bad.status).toBe(400);

    const saved = await api("PUT", "/api/config", { vps: { sshAlias: "production-vps" } });
    expect(saved.status).toBe(200);
    expect(saved.body.vps).toMatchObject({ configured: true, sshAlias: "production-vps", mode: "shared", autoStart: true, independentScreens: true, maxScreens: 20, workspaceShared: true });
    expect(JSON.stringify(saved.body)).not.toContain("privateKey");

    const patched = await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" });
    expect(patched.status).toBe(200);
    expect(patched.body.bot.cloudBackend).toBe("vps");
    const autoStart = await api("PATCH", `/api/bots/${bot.id}`, { autoStartVps: true });
    expect(autoStart.status).toBe(200);
    expect(autoStart.body.bot.autoStartVps).toBe(true);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { autoStartVps: "yes" })).status).toBe(400);
    const invalid = await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "daytona" });
    expect(invalid.status).toBe(400);

    // A bot can be pointed at its own server; with none of its containers anywhere, the empty scan lets it move.
    const perBot = await api("PATCH", `/api/bots/${bot.id}`, { vpsAlias: "alpha-vps" });
    expect(perBot.status, JSON.stringify(perBot.body)).toBe(200);
    expect(perBot.body.bot.vpsAlias).toBe("alpha-vps");
    expect((await api("PATCH", `/api/bots/${bot.id}`, { vpsAlias: "prod; reboot" })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { vpsAlias: "bad alias" })).status).toBe(400);

    // A member's session learns a bot's own server as it learns the default one: configured, never the name.
    const window = await api("POST", "/api/auth/pairing", { scopes: ["client"] });
    const paired = await fetch(`${BASE}/api/auth/pair`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: window.body.code }),
    });
    const memberToken = ((await paired.json()) as any).token as string;
    const asMember = async (method: string, path: string, payload?: unknown) => {
      const res = await fetch(`${BASE}${path}`, {
        method, headers: { authorization: `Bearer ${memberToken}`, ...(payload ? { "content-type": "application/json" } : {}) },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      return { status: res.status, body: await res.json() as any };
    };
    const memberStream = await openSse(`${BASE}/api/events`, { authorization: `Bearer ${memberToken}` });
    const ownerStream = await openSse(`${BASE}/api/events`);
    try {
      expect((await asMember("GET", "/api/config")).body.vps).toEqual({ configured: true, anyBot: true, sshAlias: "" });
      const listed = (await asMember("GET", "/api/bots?messages=0")).body.bots.find((candidate: any) => candidate.id === bot.id);
      expect(listed).toMatchObject({ id: bot.id, cloudBackend: "vps" });
      expect(listed).not.toHaveProperty("vpsAlias");
      expect((await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: any) => candidate.id === bot.id).vpsAlias).toBe("alpha-vps");
      const display = await asMember("PATCH", `/api/bots/${bot.id}`, { pinned: true });
      expect(display.status, JSON.stringify(display.body)).toBe(200);
      expect(display.body.bot).not.toHaveProperty("vpsAlias");
      expect((await asMember("PATCH", `/api/bots/${bot.id}`, { vpsAlias: "member-vps" })).status).toBe(403);
      // The live frame for that same change: the owner's carries the alias, the member's does not.
      const ownerFrame = await ownerStream.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && frame.bot.pinned === true);
      expect(ownerFrame.bot.vpsAlias).toBe("alpha-vps");
      const memberFrame = await memberStream.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && frame.bot.pinned === true);
      expect(memberFrame.bot.cloudBackend).toBe("vps");
      expect(memberFrame.bot).not.toHaveProperty("vpsAlias");
      expect(JSON.stringify(memberStream.frames)).not.toContain("alpha-vps");
      expect((await api("PATCH", `/api/bots/${bot.id}`, { pinned: false })).status).toBe(200);
    } finally {
      memberStream.close();
      ownerStream.close();
    }
    // Clearing the field falls back to the default server.
    const cleared = await api("PATCH", `/api/bots/${bot.id}`, { vpsAlias: null });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect(cleared.body.bot.vpsAlias).toBeUndefined();
    expect((await api("PATCH", "/api/config", { vps: { sshAlias: "" } })).status).toBe(200);
  });
});

describe("computer control API (who is driving)", () => {
  let botId = "";

  beforeAll(async () => {
    const created = await api("POST", "/api/bots", {});
    botId = created.body.bot.id;
  });

  it("starts disengaged", async () => {
    const res = await api("GET", `/api/bots/${botId}/computer/control`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ held: false, helpReason: null, heldSinceMs: null });
  });

  it("take → held, broadcast on the wire, release → disengaged", async () => {
    const sse = await openSse(`${BASE}/api/events`);
    try {
      const took = await api("POST", `/api/bots/${botId}/computer/control`, { action: "take" });
      expect(took.status).toBe(200);
      expect(took.body.held).toBe(true);
      const frame = await sse.until(
        (f) => f.kind === "computer-control" && f.botId === botId && f.held === true,
      );
      expect(frame.helpReason).toBeNull();
      const hydrated = await api("GET", "/api/bots");
      expect(hydrated.body.computerControl[botId]).toEqual({ held: true, helpReason: null });
      const released = await api("POST", `/api/bots/${botId}/computer/control`, { action: "release" });
      expect(released.body.held).toBe(false);
    } finally {
      sse.close();
    }
  });

  it("atomically owns and conditionally releases a workspace lease without returning its id", async () => {
    const owner = "lease_5b6bbbd2-b88b-4c50-a748-ec87f332662f";
    const other = "lease_ed602995-306f-480a-8817-e8d8c8fe7d90";
    const took = await api("POST", `/api/bots/${botId}/computer/control`, {
      action: "take",
      controlLeaseId: owner,
    });
    expect(took.body).toMatchObject({ held: true, owned: true, acquired: true });
    expect(JSON.stringify(took.body)).not.toContain(owner);

    const blocked = await api("POST", `/api/bots/${botId}/computer/control`, {
      action: "take",
      controlLeaseId: other,
    });
    expect(blocked.body).toMatchObject({ held: true, owned: false, acquired: false });

    const wrongRelease = await api("POST", `/api/bots/${botId}/computer/control`, {
      action: "release",
      controlLeaseId: other,
    });
    expect(wrongRelease.body).toMatchObject({ held: true, released: false });

    const released = await api("POST", `/api/bots/${botId}/computer/control`, {
      action: "release",
      controlLeaseId: owner,
    });
    expect(released.body).toMatchObject({ held: false, released: true });
    expect(JSON.stringify(released.body)).not.toContain(owner);
  });

  it("rejects malformed workspace leases without echoing them", async () => {
    const invalid = "bad lease value";
    const res = await api("POST", `/api/bots/${botId}/computer/control`, {
      action: "take",
      controlLeaseId: invalid,
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain(invalid);
  });

  it("refuses an unknown action and an unknown bot", async () => {
    const bad = await api("POST", `/api/bots/${botId}/computer/control`, { action: "hijack" });
    expect(bad.status).toBe(400);
    const ghost = await api("GET", "/api/bots/nope/computer/control");
    expect(ghost.status).toBe(404);
  });

  it("refuses a form-shaped POST: control mutations are JSON-only", async () => {
    const res = await fetch(`${BASE}/api/bots/${botId}/computer/control`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "action=take",
    });
    expect(res.status).toBe(415);
  });
});
