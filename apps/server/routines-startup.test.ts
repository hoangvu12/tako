import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { RoutineManager, type RoutineRun } from "./routines.ts";
import { waitForExit } from "./testing/cleanup.ts";

it("recovers queued and due work after a restart", async () => {
  const fixture = await launchVerificationServer();
  const { url, dataDir, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const api = async (method: string, path: string, body?: unknown) => {
    const startedAt = Date.now();
    try {
      const response = await fetch(`${url}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(2_000),
      });
      expect(response.ok, `${method} ${path}`).toBe(true);
      return await response.json() as any;
    } catch (cause) {
      throw new Error(`${method} ${path} failed after ${Date.now() - startedAt}ms (${restarted ? "after" : "before"} restart)`, { cause });
    }
  };
  try {
    const scheduledBot = (await api("POST", "/api/bots", { name: "Restart scheduled" })).bot;
    const cronBot = (await api("POST", "/api/bots", { name: "Restart cron" })).bot;
    const queuedBot = (await api("POST", "/api/bots", { name: "Restart queued" })).bot;
    const scheduled = (await api("POST", "/api/routines", {
      name: "Due at startup", prompt: "Report after the restart", botId: scheduledBot.id,
      schedule: { type: "once", at: Date.now() + 60 * 60_000 },
    })).routine;
    const cron = (await api("POST", "/api/routines", {
      name: "Cron due at startup", prompt: "Recover one cron run, not every missed minute", botId: cronBot.id,
      enabled: false,
      schedule: { type: "cron", expression: "* * * * *", timeZone: "UTC" },
    })).routine;
    const manual = (await api("POST", "/api/routines", {
      name: "Queued before restart", prompt: "Finish the queued request", botId: queuedBot.id,
      enabled: false, schedule: { type: "daily", time: "09:00", weekdays: [1] },
    })).routine;
    const startupBot = (await api("POST", "/api/bots", { name: "Restart on startup" })).bot;
    const onStartup = (await api("POST", "/api/routines", {
      name: "Runs when the app starts", prompt: "Report once at startup", botId: startupBot.id,
      runOnStartup: true, schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 2 * 24 * 60 * 60_000 },
    })).routine;
    expect(onStartup.runOnStartup).toBe(true);
    expect((await api("GET", "/api/routines")).runs.some((run: RoutineRun) => run.routineId === onStartup.id)).toBe(false);
    await waitForExit(fixture.child, { signal: "SIGTERM" });

    const file = join(dataDir, "routines.json");
    const scheduler = new RoutineManager({
      file, botState: () => "busy", createTask: () => null, startTurn: async () => {},
    });
    const queued = scheduler.runNow(manual.id)!;
    await scheduler.tick();
    expect(scheduler.listRuns().find((run) => run.id === queued.id)?.status).toBe("queued");
    const disk = JSON.parse(readFileSync(file, "utf8"));
    disk.startupLaunchId = "previous-desktop-launch";
    const dueAt = Date.now() - 1_000;
    const cronDueAt = Math.floor(Date.now() / 60_000) * 60_000 - 5 * 60_000;
    disk.routines.find((routine: { id: string }) => routine.id === cron.id).enabled = true;
    disk.routines.find((routine: { id: string }) => routine.id === cron.id).nextRunAt = cronDueAt;
    disk.routines.find((routine: { id: string }) => routine.id === scheduled.id).schedule.at = dueAt;
    disk.routines.find((routine: { id: string }) => routine.id === scheduled.id).nextRunAt = dueAt;
    writeFileSync(file, JSON.stringify(disk));
    const env: NodeJS.ProcessEnv = {};
    for (const key of ["SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "LC_ALL", "TZ"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    Object.assign(env, {
      HOME: dataDir, USERPROFILE: dataDir, TAKO_DATA_DIR: dataDir,
      APPDATA: join(dataDir, "AppData", "Roaming"), LOCALAPPDATA: join(dataDir, "AppData", "Local"),
      XDG_CONFIG_HOME: join(dataDir, ".config"), XDG_CACHE_HOME: join(dataDir, ".cache"),
      XDG_DATA_HOME: join(dataDir, ".local", "share"), HERMES_HOME: join(dataDir, ".hermes"),
      TEMP: join(dataDir, "tmp"), TMP: join(dataDir, "tmp"), TMPDIR: join(dataDir, "tmp"),
      TAKO_PORT: new URL(url).port, TAKO_WEBHOOK_PORT: String(Number(new URL(url).port) + 1),
      PATH: dirname(process.execPath), FAKE_CLAUDE_MODE: "happy",
      TAKO_DESKTOP_LAUNCH_ID: "previous-desktop-launch",
    });
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    const deadline = Date.now() + 30_000;
    let runs: RoutineRun[] = [];
    while (Date.now() < deadline) {
      expect(restarted.exitCode, `restarted server exited; see ${logPath}`).toBeNull();
      try {
        runs = (await api("GET", "/api/routines")).runs;
        if ([scheduled.id, manual.id, cron.id, onStartup.id].every((id) => runs.some((run) => run.routineId === id && run.status === "completed"))) break;
      } catch {
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    expect(runs, readFileSync(logPath, "utf8").slice(-4_000)).toEqual(expect.arrayContaining([
      expect.objectContaining({ routineId: scheduled.id, scheduledFor: dueAt, status: "completed" }),
      expect.objectContaining({ routineId: cron.id, scheduledFor: cronDueAt, status: "completed" }),
      expect.objectContaining({ id: queued.id, routineId: manual.id, status: "completed" }),
      expect.objectContaining({ routineId: onStartup.id, triggerSource: "startup", status: "completed" }),
    ]));
    expect(runs.filter(run => run.routineId === onStartup.id)).toHaveLength(1);
    expect(runs.filter(run => run.routineId === cron.id && run.scheduledFor < Math.floor(Date.now() / 60_000) * 60_000)).toHaveLength(1);
    const restoredCron = (await api("GET", "/api/routines")).routines.find((routine: { id: string }) => routine.id === cron.id);
    expect(restoredCron.schedule).toEqual(cron.schedule);
    expect(restoredCron.nextRunAt).toBeGreaterThan(Date.now());
    const scheduledRun = runs.find((run) => run.routineId === scheduled.id)!;
    const wait = await runControlTako(["wait", "--bot", scheduledBot.id, "--task", scheduledRun.threadId!, "--url", url]);
    const messages = await runControlTako(["messages", "--bot", scheduledBot.id, "--task", scheduledRun.threadId!, "--url", url]);
    expect(wait).toMatchObject({ status: "settled" });
    const evidence = { fixture: fixture.info, restartPid: restarted.pid, runs, wait, messages };
    writeFileSync(`${logPath}.routines-restart.json`, JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify({ logPath, evidencePath: `${logPath}.routines-restart.json` }));
  } catch (error) {
    try { console.error(`Routine startup fixture ${logPath}\n${readFileSync(logPath, "utf8").slice(-8_000)}`); }
    catch {}
    throw error;
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 60_000);
