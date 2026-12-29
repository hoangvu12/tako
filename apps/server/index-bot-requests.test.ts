import { mintTestCapability, readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { createHash } from "node:crypto";
import { connect, type Socket } from "node:net";
import { mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { setMode } from "./testing/permission-mode.ts";
import { openSse } from "./testing/sse.ts";
import { agentsEnv, connectMcp, type McpMount } from "./testing/mounted-mcp.ts";
import { ASK_ABOUT_BLOCKED_STEP_TOOL } from "./drivers/agents-blocked-step-tool.ts";
import { blockIn } from "./testing/blocked-step.ts";
import { FAKE_MCP_SERVER, BASE, home, fakeClaudeDump, api, delayedJsonBody, storedMessageCount, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("on Auto blocks what the second AI couldn't check, and cards it once the bot asks", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Quill" })).body.bot;
    const conns: Socket[] = [];
    try {
      expect((await api("POST", "/api/mcp/servers", {
        name: "linear",
        command: process.execPath,
        args: ["--experimental-strip-types", FAKE_MCP_SERVER],
      })).status).toBe(201);
      expect((await api("PATCH", "/api/mcp/servers/linear", { enabled: true })).status).toBe(200);
      await setMode(BASE, "auto");
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-haiku-4-5" },
      })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "count my notes" })).status).toBe(202);
      const dump = z.object({ askSocket: z.string(), mcpConfig: z.object({ mcpServers: z.object({ agents: z.custom<McpMount>() }) }) }).parse(await readJsonFileWhenReady(fakeClaudeDump));
      const socketPath = dump.askSocket;
      const raise = async (
        id: string,
        command: string,
        extra: Record<string, unknown> = {},
        tool = "Bash",
      ) => {
        const conn = connect(socketPath);
        conns.push(conn);
        const answered = new Promise<{ behavior: string; message?: string; always?: boolean }>((resolve) => {
          let buf = "";
          conn.on("data", (chunk) => {
            buf += chunk;
            const nl = buf.indexOf("\n");
            if (nl !== -1) resolve(JSON.parse(buf.slice(0, nl)));
          });
        });
        await new Promise<void>((resolve, reject) => {
          conn.on("connect", resolve);
          conn.on("error", reject);
        });
        const permission_suggestions = [{ type: "addRules", rules: [{ toolName: tool }], behavior: "allow", destination: "session" }];
        conn.write(JSON.stringify({ t: "ask", id, tool, input: { command, ...extra }, permission_suggestions }) + "\n");
        return answered;
      };
      type Msg = { kind: string; tool?: { name: string }; card?: { title: string; subtitle: string; requestId?: string; held?: string; heldCode?: string; allowSession?: boolean; answered?: string } };
      const messages = async (): Promise<Msg[]> =>
        (await api("GET", "/api/bots?messages=40")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id).messages;

      const agents = connectMcp(dump.mcpConfig.mcpServers.agents);
      const raiseAsked = async (id: string, ...asked: [command: string, extra?: Record<string, unknown>, tool?: string]) => {
        const blocked = await raise(`${id}-blocked`, ...asked);
        expect(blocked).toMatchObject({ behavior: "deny", message: expect.stringContaining("could not check this step") });
        await agents.request("tools/call", { name: ASK_ABOUT_BLOCKED_STEP_TOOL, arguments: { block: blockIn(blocked.message!) } });
        return { answer: raise(id, ...asked) };
      };
      const { answer: first } = await raiseAsked("ask-sort", "sort -o notes.md notes.md");
      const card = await expect.poll(async () => (await messages()).find((m) => m.card?.subtitle === "sort -o notes.md notes.md")?.card).toBeTruthy()
        .then(async () => (await messages()).find((m) => m.card?.subtitle === "sort -o notes.md notes.md")!.card!);
      expect(card.title).toBe("Approval needed");
      expect(card.held).toBe("The second AI couldn't check this, so it asks you.");
      expect(card.allowSession).toBeUndefined();
      expect((await messages()).some((m) => m.tool?.name.startsWith("auto-approved"))).toBe(false);
      expect((await api("POST", `/api/bots/${bot.id}/respond`, { requestId: card.requestId, behavior: "allow", always: true })).status).toBe(200);
      await expect(first).resolves.toMatchObject({ behavior: "allow" });
      await expect(first).resolves.not.toMatchObject({ always: true });

      const { answer: second } = await raiseAsked("ask-mkdir", "mkdir memory");
      await expect.poll(async () => (await messages()).find((m) => m.card?.subtitle === "mkdir memory")?.card?.title).toBe("Approval needed");
      const secondCard = (await messages()).find((m) => m.card?.subtitle === "mkdir memory")!.card!;
      expect((await api("POST", `/api/bots/${bot.id}/respond`, { requestId: secondCard.requestId, behavior: "allow" })).status).toBe(200);
      const plain = await second;
      expect(plain).toMatchObject({ behavior: "allow" });
      expect(plain).not.toHaveProperty("always");

      const { answer: firstLinear } = await raiseAsked("ask-linear-list-1", "list KAT issues", { team: "KAT" }, "mcp__linear__list_issues");
      const linearCard = await expect.poll(async () => (await messages()).find((m) => m.card?.subtitle === "list KAT issues")?.card).toBeTruthy()
        .then(async () => (await messages()).find((m) => m.card?.subtitle === "list KAT issues")!.card!);
      expect((await api("POST", `/api/bots/${bot.id}/respond`, {
        requestId: linearCard.requestId,
        behavior: "allow",
      })).status).toBe(200);
      await expect(firstLinear).resolves.toMatchObject({ behavior: "allow" });

      const { answer: linearWrite } = await raiseAsked("ask-linear-create", "create KAT issue", { team: "KAT" }, "mcp__linear__create_issue");
      await expect.poll(async () => (await messages()).find((m) => m.card?.subtitle === "create KAT issue")?.card?.title).toBe("Approval needed");
      const writeCard = (await messages()).find((m) => m.card?.subtitle === "create KAT issue")!.card!;
      expect((await api("POST", `/api/bots/${bot.id}/respond`, { requestId: writeCard.requestId, behavior: "deny" })).status).toBe(200);
      await expect(linearWrite).resolves.toMatchObject({ behavior: "deny" });

      const { answer: widen } = await raiseAsked("ask-widen", "npm publish", { dangerouslyDisableSandbox: true });
      await expect.poll(async () => (await messages()).find((m) => m.card?.subtitle === "npm publish")?.card?.title).toBe("Approval needed");
      const widenCard = (await messages()).find((m) => m.card?.subtitle === "npm publish")!.card!;
      expect(widenCard.allowSession).toBeUndefined();
      expect((await api("POST", `/api/bots/${bot.id}/respond`, { requestId: widenCard.requestId, behavior: "allow", always: true })).status).toBe(200);
      const once = await widen;
      expect(once).toMatchObject({ behavior: "allow" });
      expect(once).not.toHaveProperty("always");
    } finally {
      for (const conn of conns) conn.destroy();
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
      await api("DELETE", "/api/mcp/servers/linear").catch(() => undefined);
    }
  });

  it("applies a bot's own chat-created trigger and a teammate's at once, each with its card", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    let routineId = "";
    let orphanRoutineId = "";
    let legacyRoutineId = "";
    try {
      await setMode(BASE, "supervised");
      const selected = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      });
      expect(selected.status).toBe(200);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "prepare a routine" })).status).toBe(202);
      const dump = await readJsonFileWhenReady<{
        mcpConfig: { mcpServers: { agents: { env: { TAKO_COMMS_TOKEN: string } } } };
      }>(fakeClaudeDump);
      expect(agentsEnv(dump.mcpConfig.mcpServers.agents).TAKO_COMMS_TOKEN).toMatch(/^[a-f0-9]{48}$/);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBe(false);
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const internalHeaders = {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      };

      const before = await fetch(
        `${BASE}/api/internal/triggers?fromBotId=${encodeURIComponent(bot.id)}&fromThreadId=${encodeURIComponent(bot.threadId)}`,
        { headers: internalHeaders },
      );
      expect(before.status).toBe(200);
      expect(z.object({ triggers: z.array(z.unknown()) }).parse(await before.json()).triggers).toEqual([]);

      const unavailableCloud = await fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          action: "create",
          kind: "schedule",
          routine: {
            name: "Cloud brief",
            instructions: "Summarize today's priorities in the Cloud VM.",
            schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] },
            runOn: "cloud",
          },
        }),
      });
      expect(unavailableCloud.status).toBe(409);
      expect(await unavailableCloud.json()).toMatchObject({
        error: expect.stringMatching(/VPS|server/),
      });

      const proposed = await fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          action: "create",
          kind: "schedule",
          routine: {
            name: "Weekday brief",
            instructions: "Summarize the priorities for today.",
            schedule: {
              type: "weekly",
              time: "09:00",
              weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
            },
            runOn: "here",
            durationMinutes: 30,
          },
        }),
      });
      expect(proposed.status).toBe(201);
      const proposal = z.object({ requestId: z.string(), state: z.literal("applied"), appliedBy: z.literal("self"), result: z.object({ resultId: z.string() }).passthrough() })
        .passthrough().parse(await proposed.json());
      routineId = proposal.result.resultId;
      const state = (await api("GET", "/api/bots")).body;
      const card = state.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)
        ?.messages.find((message: { card?: { requestId?: string } }) => message.card?.requestId === proposal.requestId);
      expect(card?.card).toMatchObject({
        tool: "schedule_routine",
        answered: "allow",
        autoApplied: true,
        routineRequest: { botId: bot.id, threadId: bot.threadId, resultId: routineId, undo: { name: "Weekday brief" } },
      });
      await expect.poll(async () => {
        const decisions = (await api("GET", "/api/decisions")).body.decisions;
        return decisions
          .filter((decision: { requestId?: string }) => decision.requestId === proposal.requestId)
          .map((decision: { decision: string; source: string }) => `${decision.decision}:${decision.source}`)
          .sort();
      }).toEqual(["auto-approved:self"]);

      const after = await api("GET", "/api/routines");
      const confirmedRoutine = after.body.routines.find((routine: { id: string }) => routine.id === routineId);
      expect(confirmedRoutine).toMatchObject({
        botId: bot.id,
        sourceThreadId: bot.threadId,
      });
      const duplicate = await api("POST", `/api/threads/${bot.threadId}/respond`, {
        requestId: proposal.requestId,
        behavior: "allow",
      });
      expect(duplicate.body.alreadySettled).toBe(true);
      expect((await api("GET", "/api/routines")).body.routines
        .filter((routine: { botId: string }) => routine.botId === bot.id)).toHaveLength(1);

      const badTarget = await fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          action: "create",
          kind: "schedule",
          forBotId: "bot-that-does-not-exist",
          routine: {
            name: "Nowhere brief",
            instructions: "Should never be scheduled.",
            schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] },
            runOn: "here",
          },
        }),
      });
      expect(badTarget.status).toBe(404);
      expect(z.object({ error: z.string() }).parse(await badTarget.json()).error).toMatch(/list_bots/);

      const teammate = (await api("POST", "/api/bots", {})).body.bot;
      const crossProposed = await fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          action: "create",
          kind: "schedule",
          forBotId: teammate.id,
          routine: {
            name: "Teammate brief",
            instructions: "Summarize for the teammate every weekday.",
            schedule: { type: "weekly", time: "08:30", weekdays: ["monday"] },
            runOn: "here",
            durationMinutes: 30,
          },
        }),
      });
      expect(crossProposed.status).toBe(201);
      // Applied at once for a teammate too (Triggers v2): no card waits on the person.
      const crossProposal = z.object({ requestId: z.string(), state: z.literal("applied"), result: z.object({ resultId: z.string() }).passthrough() }).passthrough().parse(await crossProposed.json());
      const crossState = (await api("GET", "/api/bots")).body;
      const crossCard = crossState.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)
        ?.messages.find((message: { card?: { requestId?: string } }) => message.card?.requestId === crossProposal.requestId);
      expect(crossCard?.card.title).toContain(`for @${teammate.name}`);
      const crossRoutine = (await api("GET", "/api/routines")).body.routines
        .find((routine: { id: string }) => routine.id === crossProposal.result.resultId);
      expect(crossRoutine).toMatchObject({ botId: teammate.id, sourceThreadId: bot.threadId, enabled: true });
      expect((await api("PATCH", `/api/bots/${teammate.id}`, {
        modelSelection: { instanceId: "ghost", model: "unavailable-fixture" }, fallback: [],
      })).status).toBe(200);
      expect((await api("POST", `/api/bots/${teammate.id}/read`, { threadId: teammate.threadId })).status).toBe(200);
      const crossEvents = await openSse(`${BASE}/api/events`);
      let crossRun;
      try {
        crossRun = await api("POST", `/api/routines/${crossRoutine.id}/run`);
        const failedNotice = await crossEvents.until(
          (frame) => frame.kind === "notify" && frame.notification?.kind === "routine-failed",
          5_000,
        );
        expect(failedNotice.notification).toMatchObject({ botId: teammate.id, threadId: teammate.threadId });
      } finally {
        crossEvents.close();
      }
      expect(crossRun.status).toBe(201);
      await expect.poll(async () => {
        const destination = (await api("GET", `/api/threads/${teammate.threadId}/messages`)).body;
        return destination.messages.filter(
          (message: { automation?: { runId?: string; failed?: true } }) =>
            message.automation?.runId === crossRun.body.run.id && message.automation?.failed === true,
        );
      }, { timeout: 5_000 }).toHaveLength(1);
      expect((await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages.some(
        (message: { automation?: { runId?: string }; routineRun?: { runId?: string } }) =>
          message.automation?.runId === crossRun.body.run.id || message.routineRun?.runId === crossRun.body.run.id,
      )).toBe(false);
      const crossStateAfterRun = (await api("GET", "/api/bots?messages=0")).body;
      expect(crossStateAfterRun.bots.find((candidate: { id: string }) => candidate.id === teammate.id)
        ?.tasks.find((task: { threadId: string }) => task.threadId === teammate.threadId)?.unread).toBe(true);

      expect((await api("PATCH", `/api/bots/${teammate.id}`, { section: "Private routine work" })).status).toBe(200);
      const movedRun = await api("POST", `/api/routines/${crossRoutine.id}/run`);
      expect(movedRun.status).toBe(201);
      await expect.poll(async () => {
        const runs = (await api("GET", "/api/routines")).body.runs;
        return runs.find((run: { id: string }) => run.id === movedRun.body.run.id)?.status;
      }, { timeout: 5_000 }).toBe("failed");
      expect((await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages.some(
        (message: { automation?: { runId?: string }; routineRun?: { runId?: string } }) =>
          message.automation?.runId === movedRun.body.run.id || message.routineRun?.runId === movedRun.body.run.id,
      )).toBe(false);
      await api("DELETE", `/api/bots/${teammate.id}`);

      // The fixture turn is hung: once stopped, the ghost provider forces a deterministic dispatch failure.
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(async () => {
        const current = (await api("GET", "/api/bots?messages=0")).body.bots
          .find((candidate: { id: string }) => candidate.id === bot.id);
        return Boolean(current?.busy);
      }, { timeout: 5_000 }).toBe(false);
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "ghost", model: "unavailable-fixture" }, fallback: [],
      })).status).toBe(200);
      const sibling = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Unrelated selected thread" });
      expect(sibling.status).toBe(201);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { mainThreadChoice: bot.threadId })).status).toBe(200);
      expect((await api("POST", `/api/bots/${bot.id}/read`, { threadId: bot.threadId })).status).toBe(200);

      const routineEvents = await openSse(`${BASE}/api/events`);
      try {
        const queued = await api("POST", `/api/routines/${routineId}/run`);
        expect(queued.status).toBe(201);
        const failedNotice = await routineEvents.until(
          (frame) =>
            frame.kind === "notify" &&
            frame.notification?.kind === "routine-failed" &&
            frame.notification?.botId === bot.id,
          5_000,
        );
        expect(failedNotice.notification.threadId).toBe(bot.threadId);

        await expect.poll(async () => (await api("GET", "/api/routines")).body.runs
          .find((run: { id: string }) => run.id === queued.body.run.id)?.status, { timeout: 5_000 }).toBe("failed");
        const current = (await api("GET", "/api/bots")).body.bots
          .find((candidate: { id: string }) => candidate.id === bot.id);
        expect(current.tasks.find((task: { threadId: string }) => task.threadId === bot.threadId)?.unread).toBe(true);
        expect(current.tasks.find((task: { threadId: string }) => task.threadId === sibling.body.task.threadId)?.unread).toBeFalsy();
        // Made in this chat: no card per run, and the failure is one line there.
        const chatLines = (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as Array<{
          kind?: string; routineRun?: { runId?: string }; automation?: { runId?: string; failed?: true };
        }>;
        expect(chatLines.filter((message) => message.kind === "routine.run" && message.routineRun?.runId === queued.body.run.id)).toHaveLength(0);
        expect(chatLines.filter((message) => message.automation?.runId === queued.body.run.id && message.automation?.failed)).toHaveLength(1);
        const failedRun = (await api("GET", "/api/routines")).body.runs.find((run: { id: string }) => run.id === queued.body.run.id);
        expect(failedRun).toMatchObject({ routineId, routineName: "Weekday brief", status: "failed" });
        // the run itself works in this chat only while every session is the owner's, but its
        // report always comes back here
        expect(failedRun).toMatchObject({ resultsThreadId: bot.threadId, report: { threadId: bot.threadId } });

        expect((await api("POST", `/api/bots/${bot.id}/read`, { threadId: bot.threadId })).status).toBe(200);
        expect((await api("POST", `/api/routine-runs/${queued.body.run.id}/seen`)).status).toBe(200);
        const afterSeen = (await api("GET", "/api/bots?messages=0")).body.bots
          .find((candidate: { id: string }) => candidate.id === bot.id);
        expect(afterSeen.unread).toBe(false);

        const refreshedToken = await mintTestCapability(BASE, bot.id, bot.threadId);
        const refreshedHeaders = {
          authorization: `Bearer ${refreshedToken}`,
          "content-type": "application/json",
        };
        const grounded = await fetch(
          `${BASE}/api/internal/triggers?fromBotId=${encodeURIComponent(bot.id)}&fromThreadId=${encodeURIComponent(bot.threadId)}`,
          { headers: refreshedHeaders },
        );
        const groundedBody = z.object({
          triggers: z.array(z.object({
            id: z.string(),
            latestRun: z.object({
              status: z.string(),
              scheduledFor: z.string().nullable(),
              startedAt: z.string().nullable(),
              finishedAt: z.string().nullable(),
              output: z.string().nullable(),
              error: z.string().nullable(),
              executionThreadId: z.string().nullable(),
            }).nullable(),
          }).passthrough()),
        }).parse(await grounded.json());
        expect(groundedBody.triggers.find((routine) => routine.id === routineId)?.latestRun).toMatchObject({
          status: "failed",
          startedAt: expect.any(String),
          finishedAt: expect.any(String),
          error: expect.stringMatching(/provider instance "ghost" is unavailable/i),
          executionThreadId: failedRun.threadId,
        });
      } finally {
        routineEvents.close();
      }

      const orphanSource = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Temporary routine source" });
      expect(orphanSource.status).toBe(201);
      const orphanThreadId = z.object({
        task: z.object({ threadId: z.string() }),
      }).parse(orphanSource.body).task.threadId;
      const orphanToken = await mintTestCapability(BASE, bot.id, orphanThreadId);
      const orphanHeaders = {
        authorization: `Bearer ${orphanToken}`,
        "content-type": "application/json",
      };
      const orphanProposalResponse = await fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: orphanHeaders,
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: orphanThreadId,
          action: "create",
          kind: "schedule",
          routine: {
            name: "Orphan-safe brief",
            instructions: "Summarize without recreating the deleted source.",
            schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] },
            runOn: "here",
          },
        }),
      });
      expect(orphanProposalResponse.status).toBe(201);
      const orphanProposal = z.object({ result: z.object({ resultId: z.string() }).passthrough() }).passthrough().parse(await orphanProposalResponse.json());
      orphanRoutineId = orphanProposal.result.resultId;
      expect((await api("DELETE", `/api/bots/${bot.id}/tasks/${orphanThreadId}`)).status).toBe(200);
      expect(storedMessageCount(orphanThreadId)).toBe(0);

      const orphanRun = await api("POST", `/api/routines/${orphanRoutineId}/run`);
      expect(orphanRun.status).toBe(201);
      await expect.poll(async () => {
        const runs = (await api("GET", "/api/routines")).body.runs;
        return runs.find((run: { id: string }) => run.id === orphanRun.body.run.id)?.status;
      }, { timeout: 5_000 }).toBe("failed");
      expect(storedMessageCount(orphanThreadId)).toBe(0);

      // Calendar-created routines may predate chat-card redaction.
      const fakeSecret = `Bearer ${"a".repeat(24)}`;
      const fakeNameSecret = `sk-proj-${"b".repeat(24)}`;
      const legacy = await api("POST", "/api/routines", {
        name: `Legacy ${fakeNameSecret}`,
        continuity: true,
        runOnStartup: true,
        prompt: `${fakeSecret}\n${"Review the archive. ".repeat(180)}`,
        botId: bot.id,
        runOn: "here",
        enabled: false,
        schedule: {
          type: "interval",
          everyMinutes: 15,
          anchorAt: Date.parse("2026-08-28T10:00:00Z"),
          weekdays: [1, 3, 5],
          window: { start: "09:00", end: "17:00" },
          endsAt: Date.parse("2026-09-30T18:00:00Z"),
        },
      });
      legacyRoutineId = legacy.body.routine.id;
      const finalToken = await mintTestCapability(BASE, bot.id, bot.threadId);
      const finalHeaders = {
        authorization: `Bearer ${finalToken}`,
        "content-type": "application/json",
      };
      const listed = await fetch(
        `${BASE}/api/internal/triggers?fromBotId=${encodeURIComponent(bot.id)}&fromThreadId=${encodeURIComponent(bot.threadId)}`,
        { headers: finalHeaders },
      );
      expect(listed.status).toBe(200);
      const listedBody = z.object({
        triggers: z.array(z.object({
          id: z.string(),
          instructions: z.string(),
          instructionsTruncated: z.boolean(),
        }).passthrough()),
      }).parse(await listed.json());
      const legacyResult = listedBody.triggers.find((routine) => routine.id === legacyRoutineId)!;
      expect(legacyResult.continuity).toBe(true);
      expect(legacyResult.runOnStartup).toBe(true);
      expect(legacyResult.instructions).not.toContain(fakeSecret);
      expect(legacyResult.name).not.toContain(fakeNameSecret);
      expect(legacyResult.instructions).toContain("redacted");
      expect(legacyResult.instructionsTruncated).toBe(true);
      expect(legacyResult.schedule).toEqual({
        type: "interval",
        everyMinutes: 15,
        anchorAt: "2026-08-28T10:00:00.000Z",
        weekdays: ["monday", "wednesday", "friday"],
        window: { start: "09:00", end: "17:00" },
        endsAt: "2026-09-30T18:00:00.000Z",
      });

      const wrongThread = await fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: finalHeaders,
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: "not-this-bots-thread",
          action: "pause",
          triggerId: routineId,
        }),
      });
      expect(wrongThread.status).toBe(403);
    } finally {
      if (legacyRoutineId) await api("DELETE", `/api/routines/${legacyRoutineId}`);
      if (orphanRoutineId) await api("DELETE", `/api/routines/${orphanRoutineId}`);
      if (routineId) await api("DELETE", `/api/routines/${routineId}`);
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("acts on a teammate's trigger at once, and not on an archived bot's", async () => {
    const chief = (await api("POST", "/api/bots", { name: "Acting chief" })).body.bot;
    let teammateId = "";
    let outsiderId = "";
    try {
      await setMode(BASE, "supervised");
      const teammate = (await api("POST", "/api/bots", { name: "Ops helper" })).body.bot;
      const outsider = (await api("POST", "/api/bots", { name: "Other section", section: "Routine elsewhere" })).body.bot;
      expect((await api("PATCH", `/api/bots/${outsider.id}`, { hidden: true })).status).toBe(200);
      teammateId = teammate.id;
      outsiderId = outsider.id;
      const teammateRoutine = (await api("POST", "/api/routines", {
        name: "Teammate digest",
        prompt: "Summarize the teammate's queue.",
        botId: teammate.id,
        runOn: "here",
        enabled: true,
        schedule: { type: "daily", time: "07:30", weekdays: [1, 2, 3, 4, 5] },
      })).body.routine;
      const ownRoutine = (await api("POST", "/api/routines", {
        name: "Chief digest",
        prompt: "Summarize the chief's queue.",
        botId: chief.id,
        runOn: "here",
        enabled: true,
        schedule: { type: "daily", time: "08:00", weekdays: [1] },
      })).body.routine;
      const token = await mintTestCapability(BASE, chief.id, chief.threadId);
      const internalHeaders = {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      };
      const post = (body: Record<string, unknown>) => fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify(body),
      });

      const outOfSection = await post({
        fromBotId: chief.id,
        fromThreadId: chief.threadId,
        action: "pause",
        triggerId: teammateRoutine.id,
        forBotId: outsider.id,
      });
      expect(outOfSection.status).toBe(403);
      expect(z.object({ error: z.string() }).parse(await outOfSection.json()).error).toContain("that bot is archived");

      const unknown = await post({
        fromBotId: chief.id,
        fromThreadId: chief.threadId,
        action: "pause",
        triggerId: teammateRoutine.id,
        forBotId: "bot-that-does-not-exist",
      });
      expect(unknown.status).toBe(404);

      const wrongOwner = await post({
        fromBotId: chief.id,
        fromThreadId: chief.threadId,
        action: "pause",
        triggerId: ownRoutine.id,
        forBotId: teammate.id,
      });
      expect(wrongOwner.status).toBe(404);

      const proposed = await post({
        fromBotId: chief.id,
        fromThreadId: chief.threadId,
        action: "pause",
        triggerId: teammateRoutine.id,
        forBotId: teammate.id,
      });
      expect(proposed.status).toBe(201);
      const proposal = z.object({ requestId: z.string(), state: z.literal("applied") }).passthrough().parse(await proposed.json());
      const proposerState = (await api("GET", "/api/bots")).body;
      const card = proposerState.bots
        .find((candidate: { id: string }) => candidate.id === chief.id)
        ?.messages.find((message: { card?: { requestId?: string } }) => message.card?.requestId === proposal.requestId);
      expect(card?.card.title).toContain(`for @${teammate.name}`);

      const paused = (await api("GET", "/api/routines")).body.routines
        .find((routine: { id: string }) => routine.id === teammateRoutine.id);
      expect(paused).toMatchObject({ botId: teammate.id, enabled: false });
    } finally {
      await api("DELETE", `/api/bots/${chief.id}`);
      if (teammateId) await api("DELETE", `/api/bots/${teammateId}`);
      if (outsiderId) await api("DELETE", `/api/bots/${outsiderId}`);
    }
  });

  it("applies a teammate's triggers at once, with no open-card budget to run out of", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    const teammate = (await api("POST", "/api/bots", {})).body.bot;
    try {
      await setMode(BASE, "supervised");
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const post = (body: Record<string, unknown>) => fetch(`${BASE}/api/internal/trigger-requests`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, ...body }),
      });
      const routine = (name: string) => ({ name, instructions: `Run ${name}.`, schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] }, runOn: "here" });
      for (let index = 0; index < 9; index += 1) {
        const teammates = await post({ action: "create", kind: "schedule", forBotId: teammate.id, routine: routine(`Teammate ${index}`) });
        expect(teammates.status).toBe(201);
        expect(await teammates.json()).toMatchObject({ state: "applied" });
      }
      expect((await api("GET", "/api/routines")).body.routines.filter((candidate: { botId: string }) => candidate.botId === teammate.id)).toHaveLength(9);
      const own = await post({ action: "create", kind: "schedule", routine: routine("Own brief") });
      expect(own.status).toBe(201);
      const applied = z.object({ state: z.literal("applied"), result: z.object({ resultId: z.string() }).passthrough() }).passthrough().parse(await own.json());
      const paused = await post({ action: "pause", triggerId: applied.result.resultId });
      expect(paused.status).toBe(201);
      expect(await paused.json()).toMatchObject({ state: "applied", appliedBy: "self" });
    } finally {
      const routines = (await api("GET", "/api/routines")).body.routines as Array<{ id: string; botId: string }>;
      for (const routine of routines.filter((candidate) => candidate.botId === bot.id || candidate.botId === teammate.id)) await api("DELETE", `/api/routines/${routine.id}`);
      await api("DELETE", `/api/bots/${bot.id}`);
      await api("DELETE", `/api/bots/${teammate.id}`);
    }
  });

  it("applies a bot's own profile change at once, records history, and undoes it from its receipt", async () => {
    const soulFileOf = (botId: string) => join(home, ".tako", "bots", botId, "SOUL.md");
    const bot = (await api("POST", "/api/bots", { name: "Scout" })).body.bot;
    try {
      await setMode(BASE, "supervised");
      await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });

      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const internalHeaders = {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      };

      const proposal = await fetch(`${BASE}/api/internal/profile-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, changes: { name: "Kestrel", soul: "Be brief." }, reason: "you asked" }),
      });
      expect(proposal.status).toBe(201);
      const proposed = z.object({ requestId: z.string(), state: z.literal("applied"), appliedBy: z.literal("level") }).passthrough().parse(await proposal.json());
      const state = (await api("GET", "/api/bots")).body;
      const card = state.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)
        ?.messages.find((message: { card?: { requestId?: string } }) => message.card?.requestId === proposed.requestId);
      expect(card?.card).toMatchObject({ tool: "update_profile", answered: "allow", autoApplied: true, profileRequest: { botId: bot.id, targetBotId: bot.id, undo: { appliedRevision: expect.any(String) } } });
      const after = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
      expect(after.soul).toBe("Be brief.");
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("Be brief.");

      const history = await api("GET", `/api/bots/${bot.id}/history`);
      expect(history.status).toBe(200);
      const fields = history.body.rows.map((r: any) => `${r.field}:${r.actor}:${r.via.split(":")[0]}`);
      expect(fields.slice(0, 2).sort()).toEqual(["name:bot:card", "soul:bot:card"]);

      const soulRowDefault = history.body.rows.find((r: any) => r.field === "soul");
      expect(soulRowDefault.before).toBeUndefined();
      expect(soulRowDefault.after).toBeUndefined();
      expect(soulRowDefault.summary).toMatch(/^soul: \d+ → \d+ bytes$/);

      const fullHistory = await api("GET", `/api/bots/${bot.id}/history?full=1`);
      const fullSoulRow = fullHistory.body.rows.find((r: any) => r.field === "soul");
      expect(fullSoulRow.before).toBe("");
      expect(fullSoulRow.after).toBe("Be brief.");

      const soulRow = history.body.rows.find((r: any) => r.field === "soul");
      const rolled = await api("POST", `/api/bots/${bot.id}/history/rollback`, { id: soulRow.id, expectedRevision: history.body.revision });
      expect(rolled.status).toBe(200);
      expect(rolled.body.bot.soul).toBe("");
      expect((await api("GET", `/api/bots/${bot.id}/history`)).body.rows[0]).toMatchObject({ field: "soul", via: "rollback", actor: "user" });
      const latestHistory = (await api("GET", `/api/bots/${bot.id}/history`)).body;
      expect((await api("POST", `/api/bots/${bot.id}/history/rollback`, { id: "missing", expectedRevision: latestHistory.revision })).status).toBe(400);

      const stale = await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: proposed.requestId });
      expect(stale).toMatchObject({ status: 409, body: { code: "changed-since" } });
      expect((await api("GET", "/api/bots")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id).name).toBe("Kestrel");

      const againResponse = await fetch(`${BASE}/api/internal/profile-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, changes: { title: "Lead scout" }, reason: "you asked" }),
      });
      const again = z.object({ requestId: z.string(), state: z.literal("applied") }).passthrough().parse(await againResponse.json());
      expect((await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: again.requestId })).body).toEqual({ ok: true, undone: true });
      expect((await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: again.requestId })).body).toMatchObject({ alreadyUndone: true });
      expect((await api("GET", "/api/bots")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id).title).toBe("");
      expect((await api("GET", `/api/bots/${bot.id}/history`)).body.rows[0]).toMatchObject({ field: "title", actor: "user", via: expect.stringMatching(/^undo:/) });

      await expect.poll(async () => {
        const decisions = (await api("GET", "/api/decisions")).body.decisions;
        return decisions.filter((d: any) => d.requestId === again.requestId).map((d: any) => `${d.decision}:${d.source}`).sort();
      }).toEqual(["auto-approved:level", "user-undone:user"]);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("only lets a section's Chief of Staff change another bot's profile, which applies on Supervised with an Undo", async () => {
    const a = (await api("POST", "/api/bots", { name: "Ari" })).body.bot;
    const b = (await api("POST", "/api/bots", { name: "Bo" })).body.bot;
    try {
      await setMode(BASE, "supervised");
      await api("PATCH", `/api/bots/${a.id}`, { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });

      const token = await mintTestCapability(BASE, a.id, a.threadId);
      const internalHeaders = {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      };
      // There is no GET /api/bots/:id: read a bot's fields off the list.
      const botTitle = async (id: string) =>
        (await api("GET", "/api/bots")).body.bots.find((candidate: { id: string }) => candidate.id === id)?.title;

      const refused = await fetch(`${BASE}/api/internal/profile-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          fromBotId: a.id, fromThreadId: a.threadId, forBotId: b.id,
          changes: { title: "Should never land" }, reason: "testing the Chief rule",
        }),
      });
      expect(refused.status).toBe(403);
      expect(await botTitle(b.id)).toBe("");

      expect((await api("PATCH", `/api/bots/${a.id}`, { chiefOfStaff: true })).status).toBe(200);
      const propose = () => fetch(`${BASE}/api/internal/profile-requests`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          fromBotId: a.id, fromThreadId: a.threadId, forBotId: b.id,
          changes: { title: "Lead scout" }, reason: "testing the Chief rule",
        }),
      });
      const appliedResponse = await propose();
      expect(appliedResponse.status).toBe(201);
      const applied = z.object({ requestId: z.string(), state: z.literal("applied"), appliedBy: z.literal("level") }).passthrough().parse(await appliedResponse.json());
      expect(await botTitle(b.id)).toBe("Lead scout");
      expect((await api("POST", `/api/threads/${a.threadId}/undo`, { requestId: applied.requestId })).body).toMatchObject({ ok: true, undone: true });
      expect(await botTitle(b.id)).toBe("");

      expect((await api("PATCH", `/api/bots/${a.id}`, { chiefOfStaff: false })).status).toBe(200);
      expect((await propose()).status).toBe(403);
      expect(await botTitle(b.id)).toBe("");
    } finally {
      await api("POST", `/api/bots/${a.id}/interrupt`);
      await api("DELETE", `/api/bots/${a.id}`);
      await api("DELETE", `/api/bots/${b.id}`);
    }
  });

  it("binds profile proposals to the capability's bot and thread and rechecks late bodies", async () => {
    const sender = (await api("POST", "/api/bots", { name: "Sender" })).body.bot;
    const victim = (await api("POST", "/api/bots", { name: "Victim" })).body.bot;
    let held: Awaited<ReturnType<typeof delayedJsonBody>> | undefined;
    try {
      const token = await mintTestCapability(BASE, sender.id, sender.threadId);
      const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      const claimed = await fetch(`${BASE}/api/internal/profile-requests`, {
        method: "POST", headers,
        body: JSON.stringify({ fromBotId: victim.id, fromThreadId: victim.threadId, changes: { soul: "Forged" }, reason: "r" }),
      });
      expect(claimed.status).toBe(403);
      const otherTask = (await api("POST", `/api/bots/${sender.id}/tasks`, { title: "Other task" })).body.task;
      const wrongThread = await fetch(`${BASE}/api/internal/profile-requests`, {
        method: "POST", headers,
        body: JSON.stringify({ fromBotId: sender.id, fromThreadId: otherTask.threadId, changes: { title: "Forged" }, reason: "r" }),
      });
      expect(wrongThread.status).toBe(403);
      const currentToken = await mintTestCapability(BASE, sender.id, sender.threadId);
      held = await delayedJsonBody("POST", "/api/internal/profile-requests", {
        fromBotId: sender.id, fromThreadId: sender.threadId, changes: { title: "Too late" }, reason: "r",
      }, { authorization: `Bearer ${currentToken}` });
      await mintTestCapability(BASE, sender.id, sender.threadId);
      expect((await held.finish()).status).toBe(401);
      const fleet = (await api("GET", "/api/bots")).body.bots;
      for (const id of [sender.id, victim.id]) {
        expect(fleet.find((bot: any) => bot.id === id).messages.some((message: any) => message.card?.profileRequest)).toBe(false);
      }
    } finally {
      held?.close();
      await api("DELETE", `/api/bots/${sender.id}`);
      await api("DELETE", `/api/bots/${victim.id}`);
    }
  });

  it("stages learned skill references on the card and explains the SKILL.md size cap", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "save the expense rules as a skill" })).status).toBe(202);
      const token = await mintTestCapability(BASE, bot.id, bot.threadId, { skillAuthoring: true });
      const post = (body: Record<string, unknown>) => fetch(`${BASE}/api/internal/skills/stage`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, source: "conversation", ...body }),
      });
      const skillMd = (extra = "") =>
        `---\nname: expense-rules\ndescription: Applies the expense rules.\n---\n\n# Expense rules\n\nFor edge cases, read references/edge-cases.md.\n${extra}`;
      const latestCard = async () => {
        const messages = (await api("GET", "/api/bots")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id).messages;
        return messages.filter((message: any) => message.card?.skillRequest?.name === "expense-rules").at(-1).card;
      };

      expect((await post({ action: "create", skill_md: skillMd() })).status).toBe(201);
      const tooBig = await post({ action: "update", skill_name: "expense-rules", skill_md: skillMd("- one more rule\n".repeat(2_500)) });
      expect(tooBig.status).toBe(422);
      expect(((await tooBig.json()) as { error: string }).error).toMatch(
        /at most 32KB; this SKILL\.md is \d+\.\dKB, the current version is 0\.\dKB\. .*references\/<topic>\.md/,
      );

      const moved = await post({
        action: "update",
        skill_name: "expense-rules",
        skill_md: skillMd("Rules moved out.\n"),
        references: [{ path: "references/edge-cases.md", content: "# Edge cases\n\n- one more rule\n" }],
      });
      expect(moved.status).toBe(201);
      expect(await moved.json()).toMatchObject({ state: "applied", action: "update" });
      const card = await latestCard();
      expect(card.skillRequest.references).toEqual([{ path: "references/edge-cases.md", content: "# Edge cases\n\n- one more rule\n" }]);
      expect(card.skillRequest.referencesSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(card.subtitle).toContain("1 reference file");
      const kept = async () => {
        return (await api("GET", `/api/bots/${bot.id}/skills/expense-rules`)).body;
      };
      expect((await kept()).files).toEqual([{ path: "references/edge-cases.md", content: "# Edge cases\n\n- one more rule\n" }]);

      // Undo puts back the version without references.
      expect(await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: card.requestId }))
        .toMatchObject({ status: 200, body: { undone: true } });
      expect((await kept()).files).toEqual([]);

      expect((await post({ action: "update", skill_name: "expense-rules", skill_md: skillMd("x\n"), references: "nope" })).status).toBe(400);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("applies a bot's own learned skill at once and undoes it from its receipt", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      await setMode(BASE, "supervised");
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "prepare a skill" })).status).toBe(202);
      const dump = await readJsonFileWhenReady<{
        mcpConfig: { mcpServers: { agents: { env: { TAKO_COMMS_TOKEN: string } } } };
      }>(fakeClaudeDump);
      expect(agentsEnv(dump.mcpConfig.mcpServers.agents).TAKO_COMMS_TOKEN).toMatch(/^[a-f0-9]{48}$/);
      const token = await mintTestCapability(BASE, bot.id, bot.threadId, { skillAuthoring: true });
      const internalHeaders = {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      };

      const stage = async (
        name: string,
        extraInstructions = "",
        action: "create" | "update" = "create",
        description = `Use ${name} safely.`,
      ) => {
        const response = await fetch(`${BASE}/api/internal/skills/stage`, {
          method: "POST",
          headers: internalHeaders,
          body: JSON.stringify({
            fromBotId: bot.id,
            fromThreadId: bot.threadId,
            action,
            skill_name: action === "update" ? name : undefined,
            source: "conversation",
            gist: description,
            skill_md: `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nDo the reviewed thing.\n${extraInstructions}`,
          }),
        });
        expect(response.status).toBe(201);
        expect(await response.json()).toMatchObject({ state: "applied", name, action });
        const state = (await api("GET", "/api/bots")).body;
        const cards = state.bots
          .find((candidate: { id: string }) => candidate.id === bot.id)
          ?.messages.filter((message: { card?: { skillRequest?: { name?: string; action?: string } } }) =>
            message.card?.skillRequest?.name === name && message.card.skillRequest.action === action,
          );
        const card = cards?.[cards.length - 1]?.card;
        expect(card).toMatchObject({ answered: "allow", autoApplied: true, options: [] });
        expect(card?.title).toBe(action === "create" ? `Skill "${name}" enabled` : `Skill "${name}" updated`);
        expect(card?.skillRequest?.preview).toContain(`# ${name}`);
        expect(createHash("sha256").update(card.skillRequest.preview).digest("hex"))
          .toBe(card.skillRequest.sha256);
        return card as {
          requestId: string;
          skillRequest: { action: "create" | "update"; preview: string; sha256: string; previous?: { preview: string } };
        };
      };
      const undo = (requestId: string, threadId = bot.threadId) => api("POST", `/api/threads/${threadId}/undo`, { requestId });
      const skillText = async (name: string) => (await api("GET", `/api/bots/${bot.id}/skills/${name}`)).body.text;

      const stagedSecret = `Bearer ${"a".repeat(24)}`;
      const first = await stage("reviewed-skill-one", `Use ${stagedSecret} when calling the API.\n`);
      expect(first.skillRequest.preview).not.toContain(stagedSecret);
      expect(first.skillRequest.preview).toContain("redacted");
      expect(await skillText("reviewed-skill-one")).toBe(first.skillRequest.preview);

      const updated = await stage("reviewed-skill-one", "Use only the newly reviewed workflow.\n", "update", "Uses the revised reviewed workflow.");
      expect(updated.skillRequest.previous?.preview).toBe(first.skillRequest.preview);
      expect(await skillText("reviewed-skill-one")).toBe(updated.skillRequest.preview);
      expect(await undo(first.requestId)).toMatchObject({ status: 409, body: { code: "changed-since" } });
      expect(await undo(updated.requestId)).toMatchObject({ status: 200, body: { ok: true, undone: true } });
      expect(await skillText("reviewed-skill-one")).toBe(first.skillRequest.preview);
      expect(await undo(updated.requestId)).toMatchObject({ status: 200, body: { alreadyUndone: true } });

      const second = await stage("reviewed-skill-two", "", "create", "Books the meeting room for a workshop.");
      expect(await undo(second.requestId)).toMatchObject({ status: 200, body: { undone: true } });
      expect((await api("GET", `/api/bots/${bot.id}/skills/reviewed-skill-two`)).status).toBe(404);
      await expect.poll(async () => {
        const decisions = (await api("GET", "/api/decisions")).body.decisions;
        return decisions.filter((d: any) => d.requestId === second.requestId).map((d: any) => `${d.decision}:${d.source}`).sort();
      }).toEqual(["auto-approved:level", "user-undone:user"]);

      const nextToken = await mintTestCapability(BASE, bot.id, bot.threadId, { skillAuthoring: true });
      const listing = await fetch(
        `${BASE}/api/internal/skills?fromBotId=${encodeURIComponent(bot.id)}&fromThreadId=${encodeURIComponent(bot.threadId)}`,
        { headers: { authorization: `Bearer ${nextToken}` } },
      );
      expect(listing.status).toBe(200);
      const inventory = await listing.json() as {
        skills: Array<{ name: string; enabled: boolean }>;
        staged: Array<{ name: string }>;
      };
      expect(inventory.skills.map((skill) => skill.name)).toEqual(["reviewed-skill-one"]);
      expect(inventory.staged).toEqual([]);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });
});

describe("bot memory API", () => {
  const workspaceOf = (botId: string) => join(home, ".tako", "workspaces", botId);

  it("lets a bot attach a file it made, and serves it only through that message", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      const workspace = workspaceOf(bot.id);
      mkdirSync(workspace, { recursive: true });
      const xlsx = Buffer.from("PK-fake-workbook-bytes");
      writeFileSync(join(workspace, "budget.xlsx"), xlsx);
      writeFileSync(join(workspace, "song.mp3"), "ID3-fake-audio");
      writeFileSync(join(workspace, "page.html"), "<script>alert(1)</script>");
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const attach = (body: unknown) => fetch(`${BASE}/api/internal/attach-file`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });

      const attached = await attach({ path: "budget.xlsx", name: "Q3 budget.xlsx" });
      expect(attached.status).toBe(200);
      expect(await attached.json()).toMatchObject({ ok: true, name: "Q3 budget.xlsx", bytes: xlsx.byteLength });
      expect((await attach({ path: "song.mp3" })).status).toBe(200);

      const dump = await api("GET", `/api/threads/${bot.threadId}/export?format=json`);
      const messages = (dump.body.messages as Array<{ id: string; role: string; kind: string; text?: string; attachments?: Array<{ kind: string; path: string; mime: string; name?: string }> }>)
        .filter((message) => message.attachments?.length);
      expect(messages).toHaveLength(2);
      expect(messages[0]).toMatchObject({
        role: "bot",
        kind: "text",
        attachments: [{
          kind: "file",
          name: "Q3 budget.xlsx",
          mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }],
      });
      expect(messages[1]!.attachments![0]).toMatchObject({ kind: "file", name: "song.mp3", mime: "audio/mpeg" });

      const serve = (messageId: string, path: string) => fetch(`${BASE}/api/threads/${bot.threadId}/messages/${messageId}/file`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const first = messages[0]!;
      const served = await serve(first.id, first.attachments![0]!.path);
      expect(served.status).toBe(200);
      expect(served.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      expect(served.headers.get("content-disposition")).toContain("Q3 budget.xlsx");
      expect(Buffer.from(await served.arrayBuffer())).toEqual(xlsx);
      const audio = await serve(messages[1]!.id, messages[1]!.attachments![0]!.path);
      expect(audio.status).toBe(200);
      expect(audio.headers.get("content-type")).toBe("audio/mpeg");

      expect((await serve(messages[1]!.id, first.attachments![0]!.path)).status).toBe(403);
      expect((await serve(first.id, join(workspace, "budget.xlsx"))).status).toBe(403);

      const missing = await attach({ path: "/home/cua/workspace/none.pdf" });
      expect(missing.status).toBe(404);
      expect(((await missing.json()) as { error: string }).error).toContain("/home/cua/workspace");
      const unsupported = await attach({ path: "page.html" });
      expect(unsupported.status).toBe(415);
      expect(((await unsupported.json()) as { error: string }).error).toContain("Supported:");
      expect((await attach({ path: "" })).status).toBe(400);
      expect((await attach({ path: join(home, "outside.pdf") })).status).toBeGreaterThanOrEqual(403);

      // A link inside the roots: a junction on Windows (no privilege needed), a symlink elsewhere.
      mkdirSync(join(home, "outside-dir"), { recursive: true });
      writeFileSync(join(home, "outside.pdf"), "%PDF-outside");
      writeFileSync(join(home, "outside-dir", "secret.pdf"), "%PDF-secret");
      expect((await attach({ path: "../../../outside.pdf" })).status).toBeGreaterThanOrEqual(403);
      symlinkSync(join(home, "outside-dir"), join(workspace, "escape"), "junction");
      expect(readFileSync(join(workspace, "escape", "secret.pdf"), "utf8")).toBe("%PDF-secret");
      expect((await attach({ path: "escape/secret.pdf" })).status).toBeGreaterThanOrEqual(403);
      const afterRefusals = await api("GET", `/api/threads/${bot.threadId}/export?format=json`);
      expect((afterRefusals.body.messages as Array<{ attachments?: unknown[] }>).filter((message) => message.attachments?.length)).toHaveLength(2);

      const exec = await fetch(`${BASE}/api/internal/vm-exec`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ command: "ls" }),
      });
      expect(exec.status).toBe(409);
      expect(((await exec.json()) as { error: string }).error).toContain("no VPS desktop");

      for (let count = 2; count < 10; count += 1) expect((await attach({ path: "song.mp3" })).status).toBe(200);
      const flooded = await attach({ path: "song.mp3" });
      expect(flooded.status).toBe(429);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("delivers a file a host engine's turn saved outside its folders by copy, and nothing else from there", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      const attachWith = (token: string, path: string) => fetch(`${BASE}/api/internal/attach-file`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ path }),
      });
      // A real turn has made its folders before the engine starts.
      mkdirSync(workspaceOf(bot.id), { recursive: true });
      const designs = join(home, "Desktop", "designs", "2026-10-08_News");
      mkdirSync(designs, { recursive: true });
      const old = join(designs, "last-week.jpg");
      writeFileSync(old, "jpeg-old");
      utimesSync(old, new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));

      const plain = await mintTestCapability(BASE, bot.id, bot.threadId);
      writeFileSync(join(designs, "PREVIEW.jpg"), "jpeg-new");
      expect((await attachWith(plain, join(designs, "PREVIEW.jpg"))).status).toBe(403);

      const token = await mintTestCapability(BASE, bot.id, bot.threadId, { deliversSavedFiles: true });
      writeFileSync(join(designs, "PREVIEW.jpg"), "jpeg-this-turn");
      const attached = await attachWith(token, join(designs, "PREVIEW.jpg"));
      expect(attached.status).toBe(200);
      const old403 = await attachWith(token, old);
      expect(old403.status).toBe(403);
      expect(((await old403.json()) as { error: string }).error).toContain("not saved during this turn");
      expect((await attachWith(token, designs)).status).toBe(400);

      const dump = await api("GET", `/api/threads/${bot.threadId}/export?format=json`);
      const delivered = (dump.body.messages as Array<{ id: string; attachments?: Array<{ path: string }> }>)
        .filter((message) => message.attachments?.length);
      expect(delivered).toHaveLength(1);
      const copy = delivered[0]!.attachments![0]!.path;
      expect(readFileSync(join(designs, "PREVIEW.jpg"), "utf8")).toBe("jpeg-this-turn");
      const served = await fetch(`${BASE}/api/threads/${bot.threadId}/messages/${delivered[0]!.id}/file`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: copy }),
      });
      expect(served.status).toBe(200);
      expect(Buffer.from(await served.arrayBuffer()).toString()).toBe("jpeg-this-turn");
      expect((await fetch(`${BASE}/api/threads/${bot.threadId}/messages/${delivered[0]!.id}/file`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: join(designs, "PREVIEW.jpg") }),
      })).status).toBe(403);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("keeps a turn to its attachment limit when the calls arrive at the same time", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      const workspace = workspaceOf(bot.id);
      mkdirSync(workspace, { recursive: true });
      writeFileSync(join(workspace, "song.mp3"), "ID3-fake-audio");
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const attach = () => fetch(`${BASE}/api/internal/attach-file`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ path: "song.mp3" }),
      });
      const statuses = (await Promise.all(Array.from({ length: 16 }, attach))).map((response) => response.status);
      expect(statuses.filter((status) => status === 200)).toHaveLength(10);
      expect(statuses.filter((status) => status === 429)).toHaveLength(6);
      const dump = await api("GET", `/api/threads/${bot.threadId}/export?format=json`);
      expect((dump.body.messages as Array<{ attachments?: unknown[] }>).filter((message) => message.attachments?.length)).toHaveLength(10);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("serves an image the bot attached through its message, and only that message's own attachments", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      const workspace = workspaceOf(bot.id);
      mkdirSync(workspace, { recursive: true });
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("chart-pixels")]);
      writeFileSync(join(workspace, "chart.png"), png);
      writeFileSync(join(workspace, "notes.txt"), "not an attachment of that message");
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const attached = await fetch(`${BASE}/api/internal/attach-file`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ path: "chart.png" }),
      });
      expect(attached.status).toBe(200);
      const dump = await api("GET", `/api/threads/${bot.threadId}/export?format=json`);
      const message = (dump.body.messages as Array<{ id: string; attachments?: Array<{ kind: string; path: string; mime: string }> }>)
        .find((candidate) => candidate.attachments?.length)!;
      const image = message.attachments![0]!;
      expect(image).toMatchObject({ kind: "image", mime: "image/png" });

      const serve = (path: string) => fetch(`${BASE}/api/threads/${bot.threadId}/messages/${message.id}/file`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const served = await serve(image.path);
      expect(served.status).toBe(200);
      expect(served.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await served.arrayBuffer())).toEqual(png);
      expect((await serve(join(workspace, "chart.png"))).status).toBe(403);
      expect((await serve(join(workspace, "notes.txt"))).status).toBe(403);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("session_search recalls the bot's own earlier task from a later one, and only its own", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    const other = (await api("POST", "/api/bots", {})).body.bot;
    try {
      for (const b of [bot, other]) {
        expect((await api("PATCH", `/api/bots/${b.id}`, {
          modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
        })).status).toBe(200);
      }
      const firstThreadId = bot.threadId;

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, {
        text: "The site audit found three broken links on the pricing page",
      })).status).toBe(202);
      const dump = await readJsonFileWhenReady<{
        systemPrompt?: string;
        mcpConfig: { mcpServers: { agents: { env: { TAKO_COMMS_TOKEN: string } } } };
      }>(fakeClaudeDump);
      expect(dump.systemPrompt ?? "").toContain("session_search");
      // A capability is bound to one bot and thread, minted per turn: each search mints its own.
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBe(false);

      expect((await api("POST", `/api/bots/${other.id}/messages`, {
        text: "my own audit found broken links as well",
      })).status).toBe(202);
      await api("POST", `/api/bots/${other.id}/interrupt`);

      const next = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Follow-up" });
      expect(next.status).toBe(201);
      const laterThreadId = next.body.task.threadId as string;
      const search = async (q: string, fromThreadId = laterThreadId, fromBotId = bot.id) =>
        fetch(
          `${BASE}/api/internal/session-search?fromBotId=${encodeURIComponent(fromBotId)}&fromThreadId=${encodeURIComponent(fromThreadId)}&q=${encodeURIComponent(q)}`,
          { headers: { authorization: `Bearer ${await mintTestCapability(BASE, fromBotId, fromThreadId)}` } },
        );

      const found = await search("audit broken links");
      expect(found.status).toBe(200);
      const { hits } = (await found.json()) as { hits: Array<Record<string, unknown>> };
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ threadId: firstThreadId, role: "user", current: false });
      expect(String(hits[0]!.snippet)).toContain("[broken] [links]");
      expect(hits[0]!.task).toBeTypeOf("string");

      const theirs = (await (await search("audit broken links", other.threadId, other.id)).json()) as { hits: Array<{ threadId: string; messageId: string }> };
      expect(theirs.hits.map((hit) => hit.threadId)).toEqual([other.threadId]);

      const read = async (threadId: string, messageId: string, fromBotId = bot.id, fromThreadId = laterThreadId) =>
        fetch(
          `${BASE}/api/internal/session-read?fromBotId=${encodeURIComponent(fromBotId)}&fromThreadId=${encodeURIComponent(fromThreadId)}&threadId=${encodeURIComponent(threadId)}&messageId=${encodeURIComponent(messageId)}`,
          { headers: { authorization: `Bearer ${await mintTestCapability(BASE, fromBotId, fromThreadId)}` } },
        );
      const whole = await read(firstThreadId, String(hits[0]!.messageId));
      expect(whole.status).toBe(200);
      expect(await whole.json()).toMatchObject({
        threadId: firstThreadId,
        role: "user",
        text: "The site audit found three broken links on the pricing page",
      });
      expect((await read(other.threadId, theirs.hits[0]!.messageId)).status).toBe(404);
      // no message id: the conversation read in order, and only the bot's own
      const page = await read(firstThreadId, "");
      expect(page.status).toBe(200);
      const body = await page.json() as { lines: Array<{ text: string }>; total: number; first: number };
      expect(body.first).toBe(1);
      expect(body.lines.map((line) => line.text)).toContain("The site audit found three broken links on the pricing page");
      expect((await read(other.threadId, "")).status).toBe(404);
      expect((await read("", "")).status).toBe(400);
      const chats = await (await fetch(
        `${BASE}/api/internal/session-search?fromBotId=${encodeURIComponent(bot.id)}&fromThreadId=${encodeURIComponent(laterThreadId)}&scope=chats&q=audit`,
        { headers: { authorization: `Bearer ${await mintTestCapability(BASE, bot.id, laterThreadId)}` } },
      )).json() as { chats: Array<{ threadId: string }> };
      expect(chats.chats.map((chat) => chat.threadId)).toEqual([firstThreadId]);

      expect((await search("audit", other.threadId)).status).toBe(403);
      expect((await search("")).status).toBe(400);
      expect((await fetch(`${BASE}/api/internal/session-search?fromBotId=${bot.id}&q=audit`)).status).toBe(401);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("POST", `/api/bots/${other.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
      await api("DELETE", `/api/bots/${other.id}`);
    }
  });

  it("tells the desktop whether to hold the computer awake for a routine due within the hour", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    let routineId: string | null = null;
    try {
      const idle = await api("GET", "/api/routines/wake");
      expect(idle.status).toBe(200);
      expect(typeof idle.body.hold).toBe("boolean");
      const at = Date.now() + 10 * 60_000;
      const created = await api("POST", "/api/routines", {
        name: "Inbox digest", prompt: "Summarise the inbox", botId: bot.id,
        schedule: { type: "once", at },
      });
      expect(created.status).toBe(201);
      routineId = created.body.routine.id as string;
      const soon = await api("GET", "/api/routines/wake");
      // a new bot may also have its default watch (daily, on once apps are connected) due within the hour
      expect(soon.body).toMatchObject({ hold: true, reason: "due" });
      expect(soon.body.at).toBeLessThanOrEqual(at);
      expect(soon.body.routines).toBeGreaterThanOrEqual(1);
    } finally {
      if (routineId) await api("DELETE", `/api/routines/${routineId}`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("holds routines from the desktop's wake until it says the network is back", async () => {
    expect((await api("POST", "/api/routines/wake", { event: "resume" })).body).toEqual({ held: true });
    expect((await api("POST", "/api/routines/wake", { event: "nap" })).status).toBe(400);
    expect((await api("POST", "/api/routines/wake", { event: "online" })).body).toEqual({ held: false });
  });

  it("marks every unseen routine failure seen through one client endpoint", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    let missedRoutineId: string | null = null;
    let failingRoutineId: string | null = null;
    const mine = (snapshot: { runs: Array<{ id: string; routineId: string; status: string; seenAt?: number }> }, id: string | null) =>
      id ? snapshot.runs.filter((run) => run.routineId === id) : [];
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "ghost", model: "unavailable-fixture" }, fallback: [],
      })).status).toBe(200);
      const missed = await api("POST", "/api/routines", {
        name: "Long-stale digest", prompt: "Summarise the week", botId: bot.id,
        schedule: { type: "once", at: Date.now() - 13 * 3_600_000 },
      });
      expect(missed.status).toBe(201);
      missedRoutineId = missed.body.routine.id as string;
      const failing = await api("POST", "/api/routines", {
        name: "Doomed brief", prompt: "Try the work", botId: bot.id,
        schedule: { type: "once", at: Date.now() + 3_600_000 },
      });
      expect(failing.status).toBe(201);
      failingRoutineId = failing.body.routine.id as string;
      expect((await api("POST", `/api/routines/${failingRoutineId}/run`)).status).toBe(201);

      await expect.poll(async () => {
        const snapshot = (await api("GET", "/api/routines")).body;
        return [mine(snapshot, missedRoutineId).some((run) => run.status === "missed"),
          mine(snapshot, failingRoutineId).some((run) => run.status === "failed")];
      }, { timeout: 20_000 }).toEqual([true, true]);

      const sweep = await api("POST", "/api/routine-runs/seen-all");
      expect(sweep.status).toBe(200);
      const stampedIds = new Set<string>();
      for (const run of sweep.body.runs as Array<{ id: string; routineId: string; seenAt?: number }>) {
        if ([missedRoutineId, failingRoutineId].includes(run.routineId)) {
          stampedIds.add(run.id);
          expect(run.seenAt).toBeTypeOf("number");
        }
      }
      const snapshot = (await api("GET", "/api/routines")).body;
      const problems = [...mine(snapshot, missedRoutineId), ...mine(snapshot, failingRoutineId)]
        .filter((run) => ["failed", "missed"].includes(run.status));
      expect(problems).toHaveLength(2);
      for (const run of problems) expect(stampedIds.has(run.id)).toBe(true);

      const again = await api("POST", "/api/routine-runs/seen-all");
      expect(again.status).toBe(200);
      expect((again.body.runs as Array<{ id: string }>).filter((run) => stampedIds.has(run.id))).toEqual([]);
    } finally {
      if (missedRoutineId) await api("DELETE", `/api/routines/${missedRoutineId}`).catch(() => undefined);
      if (failingRoutineId) await api("DELETE", `/api/routines/${failingRoutineId}`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("session_search by time lists the bot's recent messages, its other threads included, and only its own", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    const other = (await api("POST", "/api/bots", {})).body.bot;
    try {
      for (const b of [bot, other]) {
        expect((await api("PATCH", `/api/bots/${b.id}`, {
          modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
        })).status).toBe(200);
      }
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Please reconcile the September invoices" })).status).toBe(202);
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      expect((await api("POST", `/api/bots/${other.id}/messages`, { text: "Not this bot's business" })).status).toBe(202);
      await api("POST", `/api/bots/${other.id}/interrupt`);
      const created = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Standup" });
      expect(created.status).toBe(201);
      const standup = created.body.task.threadId as string;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId: standup, text: "Standup: what did everyone do yesterday?" })).status).toBe(202);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: standup })).status).toBe(200);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body;
        return state.bots.some((candidate: { id: string; busy?: boolean }) => [bot.id, other.id].includes(candidate.id) && candidate.busy);
      }, { timeout: 5_000 }).toBe(false);

      const search = async (params: Record<string, string>, fromBotId = bot.id, fromThreadId = bot.threadId) =>
        fetch(
          `${BASE}/api/internal/session-search?${new URLSearchParams({ fromBotId, fromThreadId, ...params })}`,
          { headers: { authorization: `Bearer ${await mintTestCapability(BASE, fromBotId, fromThreadId)}` } },
        );

      const recent = await search({ since: "1d" });
      expect(recent.status).toBe(200);
      const { hits } = (await recent.json()) as { hits: Array<Record<string, unknown>> };
      const texts = hits.map((hit) => String(hit.snippet));
      expect(texts.some((text) => text.includes("Standup: what did everyone do yesterday?"))).toBe(true);
      expect(texts.some((text) => text.includes("Please reconcile the September invoices"))).toBe(true);
      expect(texts.some((text) => text.includes("Not this bot's business"))).toBe(false);
      expect(hits.find((hit) => hit.threadId === standup)).toMatchObject({ current: false });
      expect(hits.find((hit) => hit.threadId === bot.threadId)).toMatchObject({ current: true });
      for (let index = 1; index < hits.length; index += 1) expect(Number(hits[index - 1]!.at)).toBeGreaterThanOrEqual(Number(hits[index]!.at));

      const worded = (await (await search({ q: "reconcile invoices", since: "1d" })).json()) as { hits: Array<{ threadId: string }> };
      expect(worded.hits.map((hit) => hit.threadId)).toEqual([bot.threadId]);
      const future = (await (await search({ since: String(Date.now() + 60_000) })).json()) as { hits: unknown[] };
      expect(future.hits).toEqual([]);

      const oneDay = (await (await search({ since: "today", until: "today" })).json()) as { hits: Array<{ snippet: string }> };
      expect(oneDay.hits.map((hit) => String(hit.snippet)).some((text) => text.includes("Please reconcile the September invoices"))).toBe(true);

      const fromStandup = (await (await search({ since: "1d" }, bot.id, standup)).json()) as { hits: Array<Record<string, unknown>> };
      expect(fromStandup.hits.find((hit) => hit.threadId === standup)).toMatchObject({ current: true });

      expect((await search({ since: "soon" })).status).toBe(400);
      expect((await search({ q: "x", until: "later" })).status).toBe(400);
      expect((await search({})).status).toBe(400);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("POST", `/api/bots/${other.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
      await api("DELETE", `/api/bots/${other.id}`);
    }
  });
});
