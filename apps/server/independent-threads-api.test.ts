// Gates are per model, so two tasks on one bot stay in flight until the test completes or stops each.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk, type VerificationServer } from "../../scripts/control-dusk.ts";
import { handleToolCall, request } from "../../scripts/mcp-server.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

describe("independent bot tasks through the isolated control surface", () => {
  let session: VerificationServer;
  const cuaRecordDir = mkdtempSync(join(tmpdir(), "dusk-independent-cua-"));
  const cuaRecord = join(cuaRecordDir, "cua-connection.json");
  afterAll(() => rmSync(cuaRecordDir, { recursive: true, force: true }));
  let models: string[];
  const sockets: Socket[] = [];
  let evidence: Array<Record<string, unknown>>;

  const api = async (method: string, path: string, body?: unknown, fromApp = false) => {
    const response = await fetch(`${session.info.url}${path}`, {
      method, headers: { "content-type": "application/json", ...(fromApp ? { origin: session.info.url } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (method !== "GET") evidence.push({ method, path, ...(path.startsWith("/api/auth/") ? {} : { body }), status: response.status });
    return { status: response.status, body: await response.json() as any };
  };
  const tool = async (name: string, args: Record<string, unknown>) => {
    const result: any = await handleToolCall(name, args, (path, options) => request(path, options, session.info.url));
    if (name !== "list_bots" && name !== "list_available_models") evidence.push({ tool: name, args, result });
    return result;
  };
  const control = async (args: string[]) => {
    const result = await runControlDusk([...args, "--url", session.info.url]);
    evidence.push({ command: args, result });
    return result as any;
  };
  const internal = async (token: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${session.info.url}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const result = { status: response.status, body: await response.json() as any };
    // Record the exercised authorization boundary, never the bearer itself.
    evidence.push({ authority: "captured provider capability", method, path, body, result });
    return result;
  };
  const jobLine = async (bot: { activeTaskId: string }) => ((await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).body.messages as any[]).find((message) => message.botJob)?.botJob;
  const chatWith = async (bot: { id: string }, other: { name: string }): Promise<string> => (await api("GET", "/api/bots")).body.bots.find((one: any) => one.id === bot.id).tasks.find((task: any) => task.title === `@${other.name}`).threadId;
  const botState = async (botId: string) => (await tool("list_bots", {})).bots.find((bot: any) => bot.id === botId);
  const modelFile = (model: string, extension: string) => join(session.info.dataDir, `${model.replace(/[^\w-]/g, "_")}.${extension}`);
  const dump = async (model: string) => {
    await expect.poll(() => existsSync(modelFile(model, "json")), { timeout: 15_000 }).toBe(true);
    return JSON.parse(readFileSync(modelFile(model, "json"), "utf8"));
  };
  const permission = async (model: string, id: string, input: Record<string, unknown> = { command: "ls -la ./dist" }) => {
    const launched = await dump(model);
    const socketPath = launched.askSocket;
    const socket = connect(socketPath);
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("error", reject);
    });
    const answers: any[] = [];
    createInterface({ input: socket }).on("line", (line) => answers.push(JSON.parse(line)));
    socket.write(`${JSON.stringify({ t: "ask", id, kind: "permission", tool: "Bash", input })}\n`);
    return answers;
  };

  beforeEach(async () => {
    // The approval deadline fires only on a marker file.
    // Each server hears the desktop app's driver record from its parent, as the app's own server does; absent, there is none.
    rmSync(cuaRecord, { force: true });
    session = await launchVerificationServer({ ...process.env, DUSK_TEST_APPROVAL_CLOCK: "1", DUSK_TEST_DESKTOP_CUA_CONNECTION: cuaRecord });
    evidence = [{ fixture: session.info }];
    const wrapper = join(session.info.dataDir, "gated-claude.mjs");
    const fake = pathToFileURL(join(process.cwd(), "apps/server/testing/fake-claude-cli.ts")).href;
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      'import { join } from "node:path";',
      'const at = process.argv.indexOf("--model");',
      'const model = (at < 0 ? "probe" : process.argv[at + 1]).replace(/[^\\w-]/g, "_");',
      'process.env.FAKE_CLAUDE_MODE = "slow";',
      'process.env.DUSK_FIXTURE_CWD = process.cwd();',
      `process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = join(${JSON.stringify(session.info.dataDir)}, model + ".gate");`,
      `process.env.FAKE_CLAUDE_DUMP = join(${JSON.stringify(session.info.dataDir)}, model + ".json");`,
      `await import(${JSON.stringify(fake)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await api("PATCH", "/api/instances/claude", { cli: wrapper })).status).toBe(200);
    const catalog = await tool("list_available_models", {});
    models = catalog.instances.find((instance: any) => instance.instanceId === "claude").models.options.map((model: any) => model.id);
    expect(models.length).toBeGreaterThanOrEqual(2);
  }, 30_000);

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.destroy();
    if (!session) return;
    const evidencePath = `${session.info.logPath}.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ ...session.info, evidencePath }));
    await session.close();
  });

  it("holds a job behind the working bot's approval while that card holds its last slot, says so, and delivers it once", async () => {
    const chief = (await tool("create_bot", { name: "Mailbox Chief", instance_id: "claude", model: models[0] })).bot;
    const peer = (await tool("create_bot", { name: "Mailbox Peer", instance_id: "claude", model: models[1] })).bot;
    await api("PATCH", `/api/bots/${peer.id}/tasks/${peer.activeTaskId}`, { approvalMode: "ask" });
    await control(["send", "--bot", peer.id, "--text", "Hold this review until I approve the check."]);
    const answers = await permission(models[1], "mailbox-approval");
    await expect.poll(async () => (await botState(peer.id)).activity).toBe("waiting-on-you");
    // One thread per bot: the card's thread holds the peer's only slot.
    expect((await api("PATCH", "/api/config", { threads: { maxConcurrentPerBot: 1 } })).status).toBe(200);
    await control(["send", "--bot", chief.id, "--text", "Ask the reviewer to check the release notes, then return the result here."]);
    const token = agentsEnv((await dump(models[0])).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN;
    const roster = await internal(token, "GET", "/api/internal/agents");
    expect(roster.body.bots.find((bot: any) => bot.id === peer.id)).toMatchObject({
      status: "waiting-on-user", state: expect.stringMatching(/^waiting on the person/),
    });
    const tooLong = await internal(token, "POST", "/api/internal/coordinate-bots", { botIds: [peer.id], title: "Release notes", message: "x".repeat(120_001) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toContain("a message of 1-120000 characters");
    const notes = "Release note line to review.\n".repeat(200);
    const sent = await internal(token, "POST", "/api/internal/coordinate-bots", {
      botIds: [peer.id], title: "Release notes", message: `MAILBOX_REVIEW: check the release notes.\n\n${notes}END_OF_NOTES`,
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const [{ requestId, ...receipt }] = sent.body.receipts;
    expect(receipt).toEqual({ botId: peer.id, botName: "Mailbox Peer", outcome: "queued",
      detail: expect.stringMatching(/waiting for a free slot: that bot is waiting on the person's approval in its thread ".+"; tell the person to open it\.$/) });
    const status = await internal(token, "GET", `/api/internal/assignment-status?id=${requestId}`);
    expect(status.body.assignment).toMatchObject({ status: "queued", waiting: expect.stringContaining("waiting for a free slot: that bot is waiting on the person's approval in its thread") });
    writeFileSync(modelFile(models[0], "gate"), "finish");
    await expect.poll(async () => (await botState(chief.id)).busy).toBe(false);
    expect(await jobLine(chief)).toMatchObject({ id: requestId, side: "asked", state: "waiting" });

    expect((await api("PATCH", "/api/config", { threads: { maxConcurrentPerBot: 3 } })).status).toBe(200);
    await expect.poll(async () => (await jobLine(chief)).state, { timeout: 10_000 }).toBe("working");
    expect(answers).toEqual([]);
    const allowed = await api("POST", `/api/threads/${peer.activeTaskId}/respond`, { requestId: "mailbox-approval", behavior: "allow" });
    expect(allowed.body.outcome).toBe("allowed-once");
    await expect.poll(() => answers.some((answer) => answer.id === "mailbox-approval")).toBe(true);
    writeFileSync(modelFile(models[1], "gate"), "finish");
    await expect.poll(async () => (await jobLine(chief)).state, { timeout: 20_000 }).toBe("replied");
    const cardThread = (await api("GET", `/api/threads/${peer.activeTaskId}/messages?limit=100`)).body.messages;
    expect(cardThread.some((message: any) => message.text?.includes("MAILBOX_REVIEW"))).toBe(false);
    const between = (await api("GET", `/api/threads/${await chatWith(peer, chief)}/messages?limit=100`)).body.messages;
    expect(between.filter((message: any) => message.jobPart?.part === "request").map((message: any) => message.text)).toEqual([`MAILBOX_REVIEW: check the release notes.\n\n${notes}END_OF_NOTES`]);
  }, 60_000);

  it("shows an approval a job waits on, and tells the asking bot that an unanswered one did not run", async () => {
    const chief = (await tool("create_bot", { name: "Release Chief", instance_id: "claude", model: models[0] })).bot;
    const peer = (await tool("create_bot", { name: "Release Peer", instance_id: "claude", model: models[1] })).bot;
    expect((await api("PATCH", `/api/bots/${peer.id}`, { approvalMode: "ask" })).status).toBe(200);
    await control(["send", "--bot", chief.id, "--text", "Ask the reviewer to run the release checks, then report back."]);
    const token = agentsEnv((await dump(models[0])).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN;
    const sent = await internal(token, "POST", "/api/internal/coordinate-bots", { botIds: [peer.id], title: "Release checks", message: "RELEASE_CHECKS: run the release checks." });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const { requestId } = sent.body.receipts[0];
    const threadId = await chatWith(peer, chief);
    writeFileSync(modelFile(models[0], "gate"), "finish");
    const card = async (id: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).body.messages
      .find((message: any) => message.card?.requestId === id);
    const expiry = join(session.info.dataDir, "expire-approvals");
    const ask = async (id: string, command: string) => {
      const answers = await permission(models[1], id, { command });
      await expect.poll(async () => (await card(id))?.id).toBeTruthy();
      await expect.poll(() => jobLine(chief)).toMatchObject({ state: "needs-ok", at: { botId: peer.id, threadId, messageId: (await card(id)).id } });
      return () => answers.find((answer) => answer.id === id);
    };
    const nobodyAnswers = async (answer: () => unknown) => {
      writeFileSync(expiry, "expire");
      await expect.poll(answer).toMatchObject({ behavior: "deny", message: expect.stringContaining("nobody answered this permission request in time") });
      rmSync(expiry, { force: true });
      await expect.poll(async () => (await jobLine(chief)).state).toBe("working");
    };

    const denied = await ask("denied-approval", "git push --force");
    expect((await api("POST", `/api/threads/${threadId}/respond`, { requestId: "denied-approval", behavior: "deny" })).status).toBeLessThan(300);
    await expect.poll(denied).toMatchObject({ behavior: "deny" });
    await expect.poll(async () => (await jobLine(chief)).state).toBe("working");
    await nobodyAnswers(await ask("unanswered-approval", "npm run release-check"));
    expect((await card("unanswered-approval")).card).toMatchObject({ answered: "deny", dismissed: true });
    await nobodyAnswers(await ask("lint-approval", "npm run lint"));
    const retried = await ask("lint-retry", "npm run lint");
    expect((await api("POST", `/api/threads/${threadId}/respond`, { requestId: "lint-retry", behavior: "allow" })).status).toBeLessThan(300);
    await expect.poll(retried).toMatchObject({ behavior: "allow" });

    writeFileSync(modelFile(models[1], "gate"), "finish");
    await expect.poll(async () => (await jobLine(chief)).state, { timeout: 20_000 }).toBe("replied");
    const { text: result } = (await api("GET", `/api/threads/${chief.activeTaskId}/messages?limit=100`)).body.messages.find((message: any) => message.forModel && message.jobPart?.id === requestId);
    expect(result).toMatch(/"result":"\(Takodachi: nobody answered the approval for “Bash: npm run release-check” in time, so it did not run\. Do not report it as done;/);
    expect(result).toContain("reply to:");
    expect(result).not.toContain("git push");
    expect(result).not.toContain("npm run lint");
  }, 60_000);

  it("wakes a routine's run when the job it gave fails", async () => {
    const chief = (await tool("create_bot", { name: "Delegating Chief", instance_id: "claude", model: models[0] })).bot;
    const peer = (await tool("create_bot", { name: "Delegated Peer", instance_id: "claude", model: models[1] })).bot;
    const routine = await api("POST", "/api/routines", {
      name: "Release checks", prompt: "Delegate the release checks to the reviewer.", botId: chief.id, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(routine.status).toBe(201);
    const run = (await api("POST", `/api/routines/${routine.body.routine.id}/run`)).body.run;
    const runThread = async () => (await api("GET", "/api/routines")).body.runs.find((candidate: any) => candidate.id === run.id)?.threadId as string | undefined;
    await expect.poll(runThread, { timeout: 20_000 }).toBeTruthy();
    const token = agentsEnv((await dump(models[0])).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN;
    const sent = await internal(token, "POST", "/api/internal/coordinate-bots", { botIds: [peer.id], title: "Release checks", message: "RELEASE_CHECKS: run the release checks." });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    writeFileSync(modelFile(models[0], "gate"), "finish");
    await dump(models[1]);
    // whole, so the engine never reads the gate half-written
    writeFileSync(`${modelFile(models[1], "gate")}.tmp`, "fail");
    renameSync(`${modelFile(models[1], "gate")}.tmp`, modelFile(models[1], "gate"));
    const at = { activeTaskId: (await runThread())! };
    await expect.poll(async () => (await jobLine(at)).state, { timeout: 20_000 }).toBe("failed");
    expect((await jobLine(at)).why).toContain("Fixture turn failed.");
    await expect.poll(async () => JSON.stringify((await dump(models[0])).prompt), { timeout: 20_000 }).toContain(`@Delegated Peer failed job ${sent.body.receipts[0].requestId}. Read it with assignment_status`);
  }, 60_000);

  it("replaces the final worked thread with blank context but refuses to delete it while running", async () => {
    const created = await tool("create_bot", { name: "Last thread fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const threadId = created.bot.activeTaskId;
    await control(["send", "--bot", botId, "--task", threadId, "--text", "LAST_THREAD_WORK"]);
    await dump(models[0]);
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(409);
    writeFileSync(modelFile(models[0], "gate"), "finish");
    expect((await control(["wait", "--bot", botId, "--task", threadId, "--timeout", "15"])).status).toBe("settled");
    const before = (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === botId);
    expect(before.tasks).toHaveLength(1);
    expect(before.messages.some((message: any) => message.role === "user" && message.text === "LAST_THREAD_WORK")).toBe(true);
    const artifact = join(session.info.dataDir, "task-workspaces", botId, threadId, "result.txt");
    writeFileSync(artifact, "Retain generated project files");

    const deleted = await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`);
    expect(deleted.status).toBe(200);
    const fresh = deleted.body.bot;
    expect(fresh.tasks).toHaveLength(1);
    expect(fresh.threadId).not.toBe(threadId);
    expect(fresh.tasks[0]).toMatchObject({ threadId: fresh.threadId, title: "New thread", busy: false });
    expect(fresh.messages).toEqual([]);
    expect(fresh.modelSelection).toEqual(before.modelSelection);
    expect(readFileSync(artifact, "utf8")).toBe("Retain generated project files");
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(404);
    const loaded = (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === botId);
    expect(loaded.threadId).toBe(fresh.threadId);
    expect(loaded.messages).toEqual([]);
    await control(["send", "--bot", botId, "--task", fresh.threadId, "--text", "NEW_THREAD_WORK"]);
    expect((await control(["wait", "--bot", botId, "--task", fresh.threadId, "--timeout", "15"])).status).toBe("settled");
    const messages = (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === botId).messages;
    expect(messages.some((message: any) => message.text === "NEW_THREAD_WORK")).toBe(true);
    expect(messages.some((message: any) => message.text === "LAST_THREAD_WORK")).toBe(false);
    evidence.push({ deletedThreadId: threadId, replacementThreadId: fresh.threadId, blankReplacement: true, artifactRetained: true });
  }, 30_000);

  it("caps new titles, and retains project files after deletion", async () => {
    const created = await tool("create_bot", { name: "Release review fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const task = await api("POST", `/api/bots/${botId}/tasks`, { title: `  ${"t".repeat(120)}  ` });
    expect(task.status).toBe(201);
    expect(task.body.task.title).toBe("t".repeat(80));
    const threadId = task.body.task.threadId;
    await control(["send", "--bot", botId, "--task", threadId, "--text", "REVIEW_MEMORY_OWNER"]);
    await dump(models[0]);
    const project = join(session.info.dataDir, "task-workspaces", botId, threadId, "result.txt");
    writeFileSync(project, "Generated project files are retained.");
    await control(["interrupt", "--bot", botId, "--task", threadId]);
    await expect.poll(async () => (await botState(botId)).busy, { timeout: 10_000 }).toBe(false);
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(200);
    expect((await api("DELETE", `/api/bots/${botId}`)).status).toBe(200);
    expect(readFileSync(project, "utf8")).toBe("Generated project files are retained.");
    evidence.push({ cappedTitleLength: 80, blankMemoryReplacementRejected: true, generatedFilesRetained: true });
  }, 30_000);

  it("exposes background waiting threads and pins paired approval answers to the displayed request", async () => {
    const created = await tool("create_bot", { name: "Phone approval fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const threadA = created.bot.activeTaskId;
    await api("PATCH", `/api/bots/${botId}/tasks/${threadA}`, { approvalMode: "ask" });
    await control(["send", "--bot", botId, "--task", threadA, "--text", "Hold thread A for approval"]);
    const answersA = await permission(models[0], "phone-approval-a");

    const second = await tool("create_task", { bot_id: botId, title: "Phone background B" });
    const threadB = second.task.taskId;
    await control(["set-model", "--bot", botId, "--task", threadB, "--instance", "claude", "--model", models[1]]);
    await api("PATCH", `/api/bots/${botId}/tasks/${threadB}`, { approvalMode: "ask" });
    await control(["send", "--bot", botId, "--task", threadB, "--text", "Hold thread B for approval"]);
    const answersB = await permission(models[1], "phone-approval-b");
    await expect.poll(async () => (await botState(botId)).tasks.filter((task: any) => task.activity === "waiting-on-you").length).toBe(2);
    await tool("switch_task", { bot_id: botId, task_id: threadA });

    const invitation = await api("POST", "/api/auth/pairing", { label: "Isolated iOS approval fixture", scopes: ["client", "admin"] });
    expect(invitation.status).toBe(200);
    const accepted = await api("POST", "/api/auth/pair", { code: invitation.body.code, label: "Isolated iOS client" });
    expect(accepted.status).toBe(200);
    const paired = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${session.info.url}${path}`, {
        method, headers: { "content-type": "application/json", authorization: `Bearer ${accepted.body.token}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() as any };
    };
    const fleet = await paired("GET", "/api/bots?messages=50");
    const bot = fleet.body.bots.find((candidate: any) => candidate.id === botId);
    expect(bot.threadId).toBe(threadA);
    expect(bot.tasks.find((task: any) => task.threadId === threadB)?.activity).toBe("waiting-on-you");
    expect(bot.messages.some((message: any) => message.card?.requestId === "phone-approval-b")).toBe(false);
    const background = await paired("GET", `/api/threads/${threadB}/messages?limit=50`);
    expect(background.body.messages.some((message: any) => message.card?.requestId === "phone-approval-b" && !message.card.answered)).toBe(true);

    const stale = await paired("POST", `/api/threads/${threadA}/respond`, { requestId: "phone-approval-b", behavior: "allow" });
    expect(stale.body.outcome).toBe("unavailable");
    expect(answersA).toEqual([]);
    expect(answersB).toEqual([]);
    const answered = await paired("POST", `/api/threads/${threadB}/respond`, { requestId: "phone-approval-b", behavior: "allow" });
    expect(answered.status).toBe(200);
    expect(answered.body.outcome).toBe("allowed-once");
    await expect.poll(() => answersB.some((answer) => answer.id === "phone-approval-b")).toBe(true);
    expect(answersA).toEqual([]);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === threadA)?.activity).toBe("waiting-on-you");
    evidence.push({ phoneApproval: { botId, threadA, threadB, backgroundActivity: "waiting-on-you", staleOutcome: stale.body.outcome, displayedOutcome: answered.body.outcome } });
    await control(["interrupt", "--bot", botId, "--task", threadA]);
    await control(["interrupt", "--bot", botId, "--task", threadB]);
  }, 45_000);

  it("keeps A and B independent across selection, models, approvals, and stopping A", async () => {
    const created = await tool("create_bot", { name: "Independent fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const taskA = created.bot.activeTaskId;
    expect((await api("PATCH", `/api/bots/${botId}/tasks/${taskA}`, { approvalMode: "ask" })).status).toBe(200);
    await control(["send", "--bot", botId, "--task", taskA, "--text", "ONLY_A"]);
    const launchedA = await dump(models[0]);

    const second = await tool("create_task", { bot_id: botId, title: "Independent B" });
    const taskB = second.task.taskId;
    await control(["set-model", "--bot", botId, "--task", taskB, "--instance", "claude", "--model", models[1]]);
    // This settings action models the trusted app's same-origin request.
    expect((await api("PATCH", `/api/bots/${botId}/tasks/${taskB}`, { approvalMode: "auto" })).status).toBe(409);
    expect((await api("PATCH", `/api/bots/${botId}/tasks/${taskB}`, { approvalMode: "auto" }, true)).status).toBe(200);
    await control(["send", "--bot", botId, "--task", taskB, "--text", "ONLY_B"]);
    const launchedB = await dump(models[1]);
    expect(launchedA.pid).not.toBe(launchedB.pid);
    expect(launchedA.argv[launchedA.argv.indexOf("--model") + 1]).toBe(models[0]);
    expect(launchedB.argv[launchedB.argv.indexOf("--model") + 1]).toBe(models[1]);
    expect(launchedA.argv[launchedA.argv.indexOf("--permission-mode") + 1]).toBe("default");
    expect(launchedB.argv[launchedB.argv.indexOf("--permission-mode") + 1]).toBe("auto");
    evidence.push({ providerSelections: [models[0], models[1]], distinctProcesses: true });
    expect(launchedA.env.DUSK_FIXTURE_CWD).toBe(realpathSync(join(session.info.dataDir, "task-workspaces", botId, taskA)));
    expect(launchedB.env.DUSK_FIXTURE_CWD).toBe(realpathSync(join(session.info.dataDir, "task-workspaces", botId, taskB)));

    const tokenA = agentsEnv(launchedA.mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN;
    const tokenB = agentsEnv(launchedB.mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN;
    expect(tokenA).not.toBe(tokenB);
    const foreign = await tool("create_bot", { name: "Foreign memory owner" });
    expect((await internal(tokenA, "POST", "/api/internal/memory", { botId: foreign.bot.id, action: "write", type: "workstream", fact: "Apollo foreign write", meta: { name: "Apollo" } })).status).toBe(403);
    expect((await internal(tokenA, "POST", "/api/internal/memory", { botId, threadId: taskB, action: "write", type: "workstream", fact: "Apollo wrong conversation", meta: { name: "Apollo" } })).status).toBe(403);
    expect((await api("GET", `/api/bots/${foreign.bot.id}/library`)).body.facts).toEqual([]);

    await tool("switch_task", { bot_id: botId, task_id: taskA });
    await tool("switch_task", { bot_id: botId, task_id: taskB });
    expect((await botState(botId)).tasks.filter((task: any) => task.busy)).toHaveLength(2);
    expect((await control(["wait", "--bot", botId, "--task", taskA, "--timeout", "1"])).status).toBe("timed-out");
    const changeBusy = await api("PATCH", `/api/bots/${botId}/tasks/${taskA}`, { modelSelection: { instanceId: "claude", model: models[1] } });
    expect(changeBusy.status).toBe(409);

    const answerA = await permission(models[0], "approval-a");
    await expect.poll(async () => (await botState(botId)).tasks.find((task: any) => task.taskId === taskA)?.activity).toBe("waiting-on-you");
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === taskB)?.activity).toBe("working");
    expect((await api("POST", `/api/bots/${botId}/respond`, { threadId: taskA, requestId: "approval-a", behavior: "allow" })).status).toBe(200);
    await expect.poll(() => answerA.some((answer) => answer.id === "approval-a")).toBe(true);

    await control(["interrupt", "--bot", botId, "--task", taskA]);
    await expect.poll(async () => (await botState(botId)).tasks.find((task: any) => task.taskId === taskA)?.busy).toBe(false);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === taskB)?.busy).toBe(true);
    expect((await internal(tokenA, "POST", "/api/internal/memory", { action: "write", type: "workstream", fact: "Apollo expired write", meta: { name: "Apollo" } })).status).toBe(401);
    expect((await internal(tokenB, "POST", "/api/internal/memory", { action: "write", type: "workstream", fact: "Apollo: B is still authorized.", meta: { name: "Apollo" } })).status).toBe(200);
    expect((await control(["wait", "--bot", botId, "--task", taskA, "--timeout", "1"])).status).toBe("settled");
    writeFileSync(modelFile(models[1], "gate"), "finish B");
    expect((await control(["wait", "--bot", botId, "--task", taskB, "--timeout", "10"])).status).toBe("settled");
    const messagesA = await control(["messages", "--bot", botId, "--task", taskA]);
    const messagesB = await control(["messages", "--bot", botId, "--task", taskB]);
    expect(JSON.stringify(messagesA.messages)).not.toContain("ONLY_B");
    expect(JSON.stringify(messagesB.messages)).not.toContain("ONLY_A");
    expect(messagesB.messages.some((message: any) => message.role === "bot" && message.text?.includes("ONLY_B"))).toBe(true);

    const userA = messagesA.messages.find((message: any) => message.role === "user");
    expect((await api("POST", `/api/bots/${botId}/messages/${userA.id}/edit`, { threadId: taskB, text: "wrong task" })).status).toBe(404);
    expect((await api("POST", `/api/bots/${botId}/active-branch`, { threadId: taskB, messageId: userA.id })).status).toBe(404);

    await tool("switch_task", { bot_id: botId, task_id: taskA });
    const legacyModel = models.at(-1)!;
    expect((await api("PATCH", `/api/bots/${botId}`, { modelSelection: { instanceId: "claude", model: legacyModel } })).status).toBe(200);
    const final = await botState(botId);
    expect(final.tasks.find((task: any) => task.taskId === taskA).modelSelection.model).toBe(legacyModel);
    expect(final.tasks.find((task: any) => task.taskId === taskB).modelSelection.model).toBe(models[1]);
  }, 45_000);

  it("cancels a detached routine on its captured provider after an idle sibling changes the default", async () => {
    const created = await tool("create_bot", { name: "Routine provider fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const selectedThread = created.bot.activeTaskId;
    const routine = await api("POST", "/api/routines", {
      // a run delivered to the brief keeps a conversation of its own, apart from the chat the person has selected
      name: "Captured routine provider", prompt: "ROUTINE_PROVIDER_OWNER", botId, runOn: "maus", enabled: false, deliver: "brief",
      schedule: { type: "daily", time: "10:00", weekdays: [1] },
    });
    expect(routine.status).toBe(201);
    const launched = await api("POST", `/api/routines/${routine.body.routine.id}/run`);
    expect(launched.status).toBe(201);
    await dump(models[0]);
    const run = (await api("GET", "/api/routines")).body.runs.find((item: any) => item.id === launched.body.run.id);
    expect(run.threadId).not.toBe(selectedThread);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === run.threadId)?.busy).toBe(true);
    expect((await api("PATCH", `/api/bots/${botId}`, {
      modelSelection: { instanceId: "offline-fixture", model: "offline-model" },
    })).status).toBe(200);
    expect((await api("POST", `/api/routine-runs/${run.id}/cancel`)).status).toBe(200);
    await expect.poll(async () => (await botState(botId)).tasks.find((task: any) => task.taskId === run.threadId)?.busy,
      { timeout: 10_000 }).toBe(false);
    const final = await botState(botId);
    expect(final.tasks.find((task: any) => task.taskId === run.threadId)?.modelSelection.instanceId).toBe("offline-fixture");
    expect(final.tasks.find((task: any) => task.taskId === selectedThread)?.modelSelection.instanceId).toBe("offline-fixture");
    evidence.push({ routineCancelledOnOriginalProvider: true, runId: run.id, taskId: run.threadId });
  }, 30_000);

  it("lets a chat-only session change its thread's model, never the bot's default", async () => {
    const created = await tool("create_bot", { name: "Client default fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const threadId = created.bot.activeTaskId;
    const opened = await api("POST", "/api/auth/pairing", { scopes: ["client"] });
    const token = (await api("POST", "/api/auth/pair", { code: opened.body.code })).body.token as string;
    const asClient = async (method: string, path: string, body: unknown) => {
      const response = await fetch(`${session.info.url}${path}`, {
        method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
      });
      evidence.push({ authority: "client-only session", method, path, body, status: response.status });
      return { status: response.status, body: await response.json() as any };
    };
    const selection = { instanceId: "claude", model: models[1] };
    expect((await asClient("PATCH", `/api/bots/${botId}`, { modelSelection: selection })).status).toBe(403);
    const refused = await asClient("PATCH", `/api/bots/${botId}/tasks/${threadId}`, { modelSelection: selection, updateBotDefault: true });
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect((await botState(botId)).modelSelection.model).toBe(models[0]);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === threadId)?.modelSelection.model).toBe(models[0]);
    const threadOnly = await asClient("PATCH", `/api/bots/${botId}/tasks/${threadId}`, { modelSelection: selection });
    expect(threadOnly.status, JSON.stringify(threadOnly.body)).toBe(200);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === threadId)?.modelSelection).toEqual(selection);
    expect((await botState(botId)).modelSelection.model).toBe(models[0]);
  }, 30_000);

  it("runs a second engine of the same bot in the selected project folder at the same time", async () => {
    const created = await tool("create_bot", { name: "Shared project fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const taskA = created.bot.activeTaskId;
    const cwd = join(session.info.dataDir, "selected-project");
    mkdirSync(cwd);
    expect((await api("PATCH", `/api/bots/${botId}`, { cwd })).status).toBe(200);
    await control(["send", "--bot", botId, "--task", taskA, "--text", "PROJECT_A"]);
    expect((await dump(models[0])).env.DUSK_FIXTURE_CWD).toBe(realpathSync(cwd));
    const second = await tool("create_task", { bot_id: botId, title: "Project sibling" });
    const taskB = second.task.taskId;
    await control(["set-model", "--bot", botId, "--task", taskB, "--instance", "claude", "--model", models[1]]);
    await control(["send", "--bot", botId, "--task", taskB, "--text", "PROJECT_B_PARALLEL"]);
    expect((await dump(models[1])).env.DUSK_FIXTURE_CWD).toBe(realpathSync(cwd));
    const both = await botState(botId);
    expect(both.tasks.find((task: any) => task.taskId === taskA)?.busy).toBe(true);
    expect(both.tasks.find((task: any) => task.taskId === taskB)?.busy).toBe(true);
    expect(JSON.stringify((await control(["messages", "--bot", botId, "--task", taskB])).messages)).not.toContain("project folder");
    await control(["interrupt", "--bot", botId, "--task", taskA]);
    await control(["interrupt", "--bot", botId, "--task", taskB]);
    evidence.push({ parallelThreadsInOneProjectFolder: true, botId, taskA, taskB });
  }, 45_000);

  it.skipIf(process.platform !== "darwin")("claims the shared computer only on first use and keeps a sibling stop from releasing it", async () => {
    // The fake provider only receives this inert descriptor; no UI driver is launched.
    writeFileSync(cuaRecord, JSON.stringify({
      mode: "embedded", socketPath: join(session.info.dataDir, "never-used.sock"),
      mcpCommand: join(session.info.dataDir, "never-launched-computer"), mcpArgs: ["mcp"], mcpEnv: {},
    }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const created = await tool("create_bot", { name: "Computer lease fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    const taskA = created.bot.activeTaskId;
    expect((await api("PATCH", `/api/bots/${botId}`, { computer: "local" })).status).toBe(200);
    await control(["send", "--bot", botId, "--task", taskA, "--text", "COMPUTER_A"]);
    const launchedA = await dump(models[0]);
    const second = await tool("create_task", { bot_id: botId, title: "Computer sibling" });
    const taskB = second.task.taskId;
    await control(["set-model", "--bot", botId, "--task", taskB, "--instance", "claude", "--model", models[1]]);
    await control(["send", "--bot", botId, "--task", taskB, "--text", "COMPUTER_B"]);
    const launchedB = await dump(models[1]);
    const gate = (launched: any) => {
      const env = launched.mcpConfig.mcpServers.computer.env;
      const url = new URL(env.DUSK_CONTROL_URL);
      expect(url.origin).toBe(session.info.url);
      return internal(env.DUSK_CONTROL_TOKEN, "GET", `${url.pathname}${url.search}`);
    };
    expect((await gate(launchedB)).body.held).toBe(false);
    const waitingA = gate(launchedA);
    await expect.poll(async () => ((await api("GET", `/api/threads/${taskA}/messages`)).body.messages as any[])
      .some((message) => String(message.tool?.name ?? "").startsWith("Waiting for its turn on this computer")), { timeout: 15_000 }).toBe(true);
    await control(["interrupt", "--bot", botId, "--task", taskA]);
    expect((await waitingA).body.held).toBe(true);
    expect((await gate(launchedA)).status).toBe(401);
    expect((await gate(launchedB)).body.held).toBe(false);
    await control(["interrupt", "--bot", botId, "--task", taskB]);
    expect((await gate(launchedB)).status).toBe(401);

    await control(["send", "--bot", botId, "--task", taskA, "--text", "COMPUTER_A_NEW_GENERATION"]);
    await expect.poll(async () => (await dump(models[0])).pid !== launchedA.pid).toBe(true);
    const relaunchedA = await dump(models[0]);
    expect((await gate(relaunchedA)).body.held).toBe(false);
    await control(["interrupt", "--bot", botId, "--task", taskA]);
  }, 45_000);

  it("runs an unattended task in the bot's own level, still carding what the provider asks, while a sibling runs attended", async () => {
    const created = await tool("create_bot", { name: "Unattended fixture", instance_id: "claude", model: models[0] });
    const botId = created.bot.id;
    expect((await api("PATCH", `/api/bots/${botId}`, { approvalMode: "auto" })).status).toBe(200);
    const hook = await api("POST", "/api/webhooks", { name: "Fixture event", prompt: "UNATTENDED_ONLY", botId, runOn: "maus" });
    expect(hook.status).toBe(201);
    const delivered = await fetch(hook.body.credential.url, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    expect(delivered.status).toBe(202);
    const { runId } = await delivered.json() as { runId: string };
    let unattendedTask = "";
    await expect.poll(async () => {
      unattendedTask = (await api("GET", "/api/routines")).body.runs.find((run: any) => run.id === runId)?.threadId ?? "";
      return Boolean(unattendedTask);
    }, { timeout: 15_000 }).toBe(true);
    const unattendedLaunch = await dump(models[0]);
    const second = await tool("create_task", { bot_id: botId, title: "Attended sibling" });
    const attendedTask = second.task.taskId;
    await control(["set-model", "--bot", botId, "--task", attendedTask, "--instance", "claude", "--model", models[1]]);
    await control(["send", "--bot", botId, "--task", attendedTask, "--text", "ATTENDED_ONLY"]);
    const attendedLaunch = await dump(models[1]);
    expect(unattendedLaunch.argv[unattendedLaunch.argv.indexOf("--permission-mode") + 1]).toBe("auto");
    expect(attendedLaunch.argv[attendedLaunch.argv.indexOf("--permission-mode") + 1]).toBe("auto");

    const unattendedAnswers = await permission(models[0], "unattended-permission");
    expect((await control(["wait", "--bot", botId, "--task", unattendedTask, "--timeout", "5"])).status).toBe("needs-user");
    const card = (await api("GET", `/api/threads/${unattendedTask}/messages`)).body.messages
      .find((message: any) => message.card?.requestId === "unattended-permission");
    expect(card.card.heldCode).toBe("approval.held.native");
    expect(unattendedAnswers).toEqual([]);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === attendedTask)?.activity).toBe("working");
    await control(["interrupt", "--bot", botId, "--task", attendedTask]);
    expect((await botState(botId)).tasks.find((task: any) => task.taskId === unattendedTask)?.activity).toBe("waiting-on-you");
    await control(["messages", "--bot", botId, "--task", unattendedTask]);
    await control(["interrupt", "--bot", botId, "--task", unattendedTask]);
  }, 45_000);
});
