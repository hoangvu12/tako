import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako, verificationServerEnvironment } from "../../scripts/control-tako.ts";
import { request } from "../../scripts/mcp-server.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { readHandoffs, saveHandoffs } from "./testing/handoff-rows.ts";

it("keeps a routine waiting through a restart, reruns its cut teammate once, and completes it, also when another routine in that chat was cut", async () => {
  const fixture = await launchVerificationServer();
  const { url, dataDir, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  try {
    const cli = (...args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
    const { bot: chief } = await cli("new-bot", "--name", "Clive", "--section", "Leadership");
    const { bot: mate } = await cli("new-bot", "--name", "Mira", "--section", "Engineering");
    await request(`/api/bots/${chief.id}`, { method: "PATCH", body: JSON.stringify({ chiefOfStaff: true }) }, url);
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const at = Date.now() - 60_000;
    writeFileSync(join(dataDir, "routines.json"), JSON.stringify({ version: 1, routines: [], runs: [{
      id: "cut-run", routineId: "cut-routine", routineName: "Weekly export", botId: chief.id, target: "bot", runOn: "here",
      threadId: chief.activeTaskId, status: "running", prompt: "Have Engineering build the export", createdAt: at, scheduledFor: at, startedAt: at,
    }, {
      id: "other-cut-run", routineId: "other-routine", routineName: "Water the plants", botId: chief.id, target: "bot", runOn: "here",
      threadId: chief.activeTaskId, status: "running", prompt: "Remind me to water the plants", createdAt: at, scheduledFor: at, startedAt: at + 3, retried: "restarted",
    }] }));
    saveHandoffs(dataDir, [
      { id: "cut-root", rootId: "cut-root", requester: { kind: "routine_run", runId: "cut-run", threadId: chief.activeTaskId, botId: chief.id },
        assignee: { botId: chief.id, destination: { kind: "standing_thread", threadId: chief.activeTaskId } },
        brief: "Have Engineering build the export", status: "running", executions: 1, createdAt: at },
      { id: "cut-work", rootId: "cut-root", parentId: "cut-root", requester: { kind: "bot_turn", botId: chief.id, threadId: chief.activeTaskId },
        assignee: { botId: mate.id, destination: { kind: "work_thread", threadId: mate.activeTaskId } },
        brief: "Build the export", status: "running", executions: 0, createdAt: at + 1, startedAt: at + 2 },
    ]);
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)),
      env: { ...verificationServerEnvironment(process.env, dataDir, Number(new URL(url).port)), FAKE_CLAUDE_MODE: "happy" },
      stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      if (restarted?.exitCode !== null) throw new Error(readFileSync(logPath, "utf8"));
      return fetch(url + "/api/health").then(r => r.ok).catch(() => false);
    }, { timeout: 10_000, interval: 150 }).toBe(true);
    const run = async () => ((await request("/api/routines", {}, url) as any).runs as any[]).find((r) => r.id === "cut-run");
    const nodes = () => readHandoffs(dataDir);
    // the restart kept the run: waiting for its cut teammate, or, on a busy machine, already finished by the time the
    // server answers (the resumed fake turn takes no time); never failed by the restart
    expect(["waiting", "completed"]).toContain((await run()).status);
    expect((await run()).error).toBeUndefined();
    await expect.poll(() => nodes().find((n: any) => n.id === "cut-work")?.status, { timeout: 20_000 }).toBe("completed");
    expect(nodes().find((n: any) => n.id === "cut-work")).toMatchObject({ restarts: 1, executions: 1, result: expect.stringContaining("hello from fake claude") });
    const mates = (await request(`/api/threads/${mate.activeTaskId}/messages`, {}, url) as any).messages as any[];
    expect(mates.filter((m) => m.tool?.name === "Resuming after a restart")).toHaveLength(1);
    await expect.poll(async () => (await run())?.status, { timeout: 30_000 }).toBe("completed");
    expect((await run()).output).toContain("hello from fake claude");
    await expect.poll(() => nodes().find((n: any) => n.id === "cut-root")?.status, { timeout: 15_000 }).toBe("completed");
    const chiefs = (await request(`/api/threads/${chief.activeTaskId}/messages`, {}, url) as any).messages as any[];
    expect(chiefs.find((m) => m.botJob)?.botJob).toMatchObject({ side: "asked", state: "replied", peer: { name: "Mira" } });
    expect(nodes().map((n: any) => [n.id, n.status, n.executions])).toEqual([["cut-root", "completed", 2], ["cut-work", "completed", 1]]);
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 45_000);
