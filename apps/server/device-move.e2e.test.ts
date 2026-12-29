import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { openSse } from "./testing/sse.ts";
import { laptopC, desktopF, watcher, OWN_ONLY, CAPABILITY_KEY, api, until, botsOn, botOn, lines, routinesOn, move, memory, busyBot, threeDevicesWithBots } from "./testing/device-move-rig.ts";

threeDevicesWithBots();

describe("moving a bot to another device", () => {
  it("carries its chats, memory notes, files, place and routine, leaves nothing active behind, and its routine fires there", async () => {
    const at = Date.now() + 15_000;
    const bot = await busyBot("Scout", 1_500_000, at);
    expect(bot.said.length).toBeGreaterThanOrEqual(2);

    expect((await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(202);
    const done = await until(60_000, () => move(bot.id), (view) => view?.state !== "moving");
    expect(done).toEqual({ state: "moved", device: { id: desktopF.id, name: "desktop-f" } });

    const there = await botOn(desktopF, bot.id);
    expect(there).toMatchObject({ name: "Scout", section: "Research", pinned: true, threadId: bot.threadId });
    expect(there.movedTo).toBeUndefined();
    expect((await lines(desktopF, bot.threadId)).map((line) => line.text)).toEqual(bot.said.map((line) => line.text));
    expect(await memory(desktopF, bot.id)).toContain("green tea");
    expect(await memory(desktopF, bot.id)).toContain("garden plan");
    expect(readFileSync(join(desktopF.dataDir, "workspaces", bot.id, "notes", "plan.txt"), "utf8")).toBe("dig, plant, water\n");
    expect(readFileSync(join(desktopF.dataDir, "workspaces", bot.id, "notes", "photos.bin")).equals(bot.photos)).toBe(true);
    expect((await routinesOn(desktopF)).routines.find((routine) => routine.id === bot.routine.id)).toMatchObject({ enabled: true, nextRunAt: at, botId: bot.id });

    expect(await botOn(laptopC, bot.id, OWN_ONLY)).toBeUndefined();
    expect(existsSync(join(laptopC.dataDir, "workspaces", bot.id))).toBe(false);
    expect((await routinesOn(laptopC)).routines.some((routine) => routine.botId === bot.id)).toBe(false);
    expect(await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "are you still here?" }, OWN_ONLY)).toEqual({ status: 409, body: { error: "Scout lives on desktop-f now." } });
    const listed = await until(10_000, () => botsOn(laptopC, bot.id), (shown) => shown.length === 1 && shown[0].movedTo === undefined);
    expect(listed).toMatchObject([{ name: "Scout", deviceOffline: false }]);
    expect(listed[0].movedTo).toBeUndefined();
    expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "asked from Laptop C" })).status).toBe(202);
    expect((await until(30_000, () => lines(desktopF, bot.threadId), (said) => said.some((line) => line.text === "asked from Laptop C"))).map((line) => line.text)).toContain("asked from Laptop C");

    const ran = await until(at - Date.now() + 45_000, () => routinesOn(desktopF), (state) => state.runs.some((run) => run.routineId === bot.routine.id && run.status === "completed"));
    expect(ran.runs.filter((run) => run.routineId === bot.routine.id).map((run) => run.status)).toContain("completed");
    expect((await routinesOn(laptopC)).runs.some((run) => run.routineId === bot.routine.id)).toBe(false);
  }, 240_000);

  it("keeps the bot shown on a third device, which never hears it was moved away or hidden", async () => {
    const bot = (await api(laptopC, "POST", "/api/bots", { name: "Scout" })).body.bot as { id: string };
    await until(10_000, () => botsOn(watcher, bot.id), (shown) => shown.length === 1);
    const live = await openSse(`${watcher.url}/api/events`);
    try {
      expect((await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(202);
      expect(await until(60_000, () => move(bot.id), (view) => view?.state !== "moving")).toEqual({ state: "moved", device: { id: desktopF.id, name: "desktop-f" } });
      const later = (await api(laptopC, "POST", "/api/bots", { name: "Later" })).body.bot as { id: string };
      await live.until((frame) => frame.kind === "bot" && frame.bot?.id === later.id && !frame.bot.fromIndex, 20_000);
      expect(live.frames.filter((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && (frame.bot.hidden || frame.bot.movedTo?.state === "moved"))).toEqual([]);
    } finally {
      live.close();
    }
  }, 120_000);

  it.each(["only on the device it leaves", "also on the third device"])("takes a message sent from a third device the moment the bot has moved, with threads %s", async (where) => {
    const bot = (await api(laptopC, "POST", "/api/bots", { name: "Plover" })).body.bot as { id: string; threadId: string };
    await until(10_000, () => botsOn(watcher, bot.id), (shown) => shown.length === 1);
    if (where === "also on the third device") {
      const started = await api(laptopC, "POST", `/api/bots/${bot.id}/device-threads`, { device: "desktop-e", threadId: bot.threadId, message: "Count the reeds." });
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      const hosted = (shown: any) => shown?.tasks?.find((task: any) => task.threadId === started.body.threadId);
      expect(hosted(await until(30_000, () => botOn(laptopC, bot.id), (shown) => hosted(shown)?.busy === false))).toMatchObject({ busy: false });
    }
    expect((await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(202);
    let state = "moving";
    while (state === "moving") state = (await move(bot.id)).state;
    expect(state).toBe("moved");
    expect(await api(watcher, "POST", `/api/bots/${bot.id}/messages`, { text: "from desktop-e" })).toMatchObject({ status: 202 });
    expect((await until(30_000, () => lines(desktopF, bot.threadId), (said) => said.some((line) => line.text === "from desktop-e"))).map((line) => line.text)).toContain("from desktop-e");
  }, 120_000);

  it("shows the bot in the app of the device it left as the other device lists it, never as archived, moved away or deleted", async () => {
    const bot = (await api(laptopC, "POST", "/api/bots", { name: "Robin" })).body.bot as { id: string };
    const live = await openSse(`${laptopC.url}/api/events`);
    try {
      expect((await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(202);
      expect(await until(60_000, () => move(bot.id), (view) => view?.state !== "moving")).toEqual({ state: "moved", device: { id: desktopF.id, name: "desktop-f" } });
      await live.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && frame.bot.fromIndex, 20_000);
      expect(live.frames.filter((frame) => (frame.kind === "bot.deleted" && frame.botId === bot.id)
        || (frame.kind === "bot" && frame.bot?.id === bot.id && (frame.bot.hidden || frame.bot.movedTo?.state === "moved")))).toEqual([]);
    } finally {
      live.close();
    }
  }, 120_000);

  it("lists the bot to a bot on the device it left as on the device it went to, and hands it work there", async () => {
    const lead = (await api(laptopC, "POST", "/api/bots", { name: "Lead" })).body.bot as { id: string; threadId: string };
    const bot = (await api(laptopC, "POST", "/api/bots", { name: "Heron" })).body.bot as { id: string };
    expect((await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(202);
    expect(await until(60_000, () => move(bot.id), (view) => view?.state !== "moving")).toEqual({ state: "moved", device: { id: desktopF.id, name: "desktop-f" } });
    await until(10_000, () => botsOn(laptopC, bot.id), (shown) => shown.length === 1 && shown[0].movedTo === undefined);
    const minted = await api(laptopC, "POST", "/api/testing/internal-capability", { botId: lead.id, threadId: lead.threadId, kind: "agents" }, { "x-tako-test-capability": CAPABILITY_KEY });
    expect(minted.status).toBe(201);
    const asLead = { authorization: `Bearer ${minted.body.token}` };

    const listed = await api(laptopC, "GET", `/api/internal/agents?self=${lead.id}`, undefined, asLead);
    expect((listed.body.bots as any[]).filter((one) => one.id === bot.id)).toEqual([expect.objectContaining({ name: "Heron", device: "desktop-f", online: true })]);

    const handed = await api(laptopC, "POST", "/api/internal/coordinate-bots", { title: "Work", botIds: [bot.id], message: "Count the shelves 3b8e." }, asLead);
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    expect(handed.body.receipts).toEqual([expect.objectContaining({ botId: bot.id, outcome: "queued", detail: expect.stringContaining("it runs on desktop-f") })]);
  }, 120_000);
});
