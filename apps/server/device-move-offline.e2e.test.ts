import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import type { DevicesView } from "../../packages/shared/device-link.ts";
import { OFFLINE_WITHIN_MS } from "./device-link/link.ts";
import { recentlyOfflineError, type LinkedServer } from "./testing/linked-servers.ts";
import { TOOL_CALLS_END_ONCE_THIS_EXISTS, laptopC, desktopF, OWN_ONLY, api, until, botOn, lines, routinesOn, move, memory, busyBot, threeDevicesWithBots } from "./testing/device-move-rig.ts";

threeDevicesWithBots();

describe("moving a bot to another device", () => {
  it("leaves the bot working where it was, with everything it had, when the other device stops mid-move", async () => {
    const bot = await busyBot("Wren", 1_500_000, Date.now() + 3_600_000);
    rmSync(TOOL_CALLS_END_ONCE_THIS_EXISTS);
    expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "keep working on the plan" })).status).toBe(202);
    await until(30_000, () => botOn(laptopC, bot.id), (held) => held.busy === true);
    expect((await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(202);
    const copyWhileWorkingEndsWithTheRoutine = () => until(30_000, () => routinesOn(desktopF), (state) => state.routines.some((routine) => routine.id === bot.routine.id));
    await copyWhileWorkingEndsWithTheRoutine();
    await desktopF.stop();
    writeFileSync(TOOL_CALLS_END_ONCE_THIS_EXISTS, "");

    const stopped = await until(60_000, () => move(bot.id), (view) => view?.state !== "moving");
    expect(stopped).toMatchObject({ state: "failed", device: { id: desktopF.id } });
    const here = await botOn(laptopC, bot.id);
    expect(here.movedTo).toBeUndefined();
    expect(here).toMatchObject({ name: "Wren", section: "Research", pinned: true });
    expect((await lines(laptopC, bot.threadId)).slice(0, bot.said.length).map((line) => line.text)).toEqual(bot.said.map((line) => line.text));
    expect(await memory(laptopC, bot.id)).toContain("green tea");
    expect(readFileSync(join(laptopC.dataDir, "workspaces", bot.id, "notes", "plan.txt"), "utf8")).toBe("dig, plant, water\n");
    expect((await routinesOn(laptopC)).routines.find((routine) => routine.id === bot.routine.id)).toMatchObject({ enabled: true, nextRunAt: bot.routine.nextRunAt });
    await until(30_000, () => botOn(laptopC, bot.id), (held) => !held.busy);
    const before = (await lines(laptopC, bot.threadId)).length;
    expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "still with me?" })).status).toBe(202);
    await until(30_000, () => lines(laptopC, bot.threadId), (said) => said.length >= before + 2);

    await desktopF.start();
    const back = await until(OFFLINE_WITHIN_MS * 3, () => api(laptopC, "GET", "/api/devices"), (view) => (view.body as DevicesView).devices.some((device) => device.id === desktopF.id && device.online));
    expect((back.body as DevicesView).devices.find((device) => device.id === desktopF.id)?.online).toBe(true);
    const leftoverCopy = await until(30_000, () => botOn(desktopF, bot.id, OWN_ONLY), (held) => held === undefined);
    expect(leftoverCopy).toBeUndefined();
  }, 240_000);

  it("refuses to move a bot to a device that is offline", async () => {
    const bot = (await api(laptopC, "POST", "/api/bots", { name: "Finch" })).body.bot as { id: string };
    await desktopF.stop();
    await until(OFFLINE_WITHIN_MS * 2, () => api(laptopC, "GET", "/api/devices"), (view) => (view.body as DevicesView).devices.some((device) => device.id === desktopF.id && !device.online));
    const refused = await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id });
    expect(refused).toEqual({ status: 409, body: { error: expect.stringMatching(recentlyOfflineError("desktop-f", ". A bot moves only to a device Tako can reach.")) } });
    expect((await botOn(laptopC, bot.id)).movedTo).toBeUndefined();
    expect(await move(bot.id)).toBeNull();
    await desktopF.start();
  }, 120_000);

  it("holds a bot to its weekly cap wherever it spent, counts each turn once there and back, and each device reports only its own", async () => {
    const bot = (await api(laptopC, "POST", "/api/bots", { name: "Plover" })).body.bot as { id: string; threadId: string };
    const spentOn = async (server: LinkedServer) =>
      ((await api(server, "GET", "/api/usage/battery", undefined, OWN_ONLY)).body.rows as any[]).find((row) => row.kind === "bot" && row.id === bot.id)?.usd ?? 0;
    const spends = async (server: LinkedServer, usd: number) => expect(await until(30_000, () => spentOn(server), (spent) => spent > usd - 0.005)).toBeCloseTo(usd);
    const idle = (server: LinkedServer) => until(30_000, () => botOn(server, bot.id, OWN_ONLY), (held) => !held.busy);
    const capAt = async (server: LinkedServer, usd: number) => expect((await api(server, "PUT", "/api/usage/caps", { kind: "bot", id: bot.id, usd }, OWN_ONLY)).status).toBe(200);
    const moves = async (from: LinkedServer, to: LinkedServer) => {
      expect((await api(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id })).status).toBe(202);
      expect(await until(60_000, async () => (await api(from, "GET", `/api/device-moves/${bot.id}`)).body.move, (view) => view?.state !== "moving")).toMatchObject({ state: "moved" });
    };
    const scheduledRun = async (server: LinkedServer, name: string) => {
      const { routine } = (await api(server, "POST", "/api/routines", { name, prompt: name, botId: bot.id, schedule: { type: "once", at: Date.now() + 2_000 } }, OWN_ONLY)).body;
      const { runs } = await until(40_000, () => routinesOn(server), (state) => state.runs.some((run) => run.routineId === routine.id && run.finishedAt));
      await idle(server);
      const { status, error } = runs.find((run) => run.routineId === routine.id);
      return error ?? status;
    };
    const HELD = "Not started: its bot reached its weekly cap";

    await capAt(laptopC, 0.02);
    expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "Hello" })).status).toBe(202);
    const THE_TURN_AND_THE_CHATS_TITLE = 0.02;
    await spends(laptopC, THE_TURN_AND_THE_CHATS_TITLE);
    await idle(laptopC);

    await moves(laptopC, desktopF);
    expect(await scheduledRun(desktopF, "Water the beds")).toBe(HELD);
    expect(await spentOn(desktopF)).toBe(0);
    await capAt(desktopF, 0.03);
    expect(await scheduledRun(desktopF, "Rake the path")).toBe("completed");
    await spends(desktopF, 0.01);
    expect(await scheduledRun(desktopF, "Trim the hedge")).toBe(HELD);

    await moves(desktopF, laptopC);
    expect(await scheduledRun(laptopC, "Sweep the shed")).toBe(HELD);
    await capAt(laptopC, 0.04);
    expect(await scheduledRun(laptopC, "Oil the gate")).toBe("completed");
    await spends(laptopC, 0.03);
    expect(await scheduledRun(laptopC, "Feed the birds")).toBe(HELD);
    await spends(desktopF, 0.01);
  }, 240_000);
});
