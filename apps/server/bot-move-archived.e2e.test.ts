import { describe, expect, it } from "vite-plus/test";

import type { LinkedServer } from "./testing/linked-servers.ts";
import { OWN_ONLY, POLL, laptopC, desktopF, ok, made, recordOn, waitsOn, says, idle, moved, twoDevicesThatMoveBots } from "./testing/bot-move-keeps-rig.ts";

twoDevicesThatMoveBots();

describe.skipIf(process.platform === "win32")("what a bot keeps when it moves", () => {
  it("an archived bot's routine and webhook run again once it is unarchived, each on the device it lives on", async () => {
    const bot = await made("Wren");
    const { routine } = await ok(laptopC, "POST", "/api/routines", { name: "Rounds", prompt: "Do the rounds.", target: "bot", botId: bot.id, runOn: "here", durationMinutes: 30, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() } });
    const { webhook } = await ok(laptopC, "POST", "/api/webhooks", { name: "Feeder", prompt: "Read it.", botId: bot.id });
    const isOn = async (server: LinkedServer, kind: "routines" | "webhooks", id: string) => ((await ok(server, "GET", `/api/${kind}`, undefined, OWN_ONLY))[kind] as any[]).find((one) => one.id === id)?.enabled;
    await ok(desktopF, "PATCH", `/api/bots/${bot.id}`, { hidden: true });
    expect([await isOn(laptopC, "routines", routine.id), await isOn(laptopC, "webhooks", webhook.id)]).toEqual([false, false]);
    const resumesAsSeenOn = async (server: LinkedServer) => ((await ok(server, "GET", "/api/bots?messages=0")).bots as any[]).find((one) => one.id === bot.id)?.pausedByArchive;
    await expect.poll(() => resumesAsSeenOn(desktopF), POLL).toEqual([`routine:${routine.id}`, `webhook:${webhook.id}`]);

    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await moved(bot, laptopC, desktopF, confirm);
    await expect.poll(async () => (await recordOn(desktopF, bot))?.movedTo, POLL).toBeUndefined();
    expect(await recordOn(desktopF, bot)).toMatchObject({ hidden: true });
    expect(await isOn(desktopF, "routines", routine.id)).toBe(false);
    await expect.poll(() => resumesAsSeenOn(laptopC), POLL).toEqual([`routine:${routine.id}`, `webhook:${webhook.id}`]);

    await ok(desktopF, "PATCH", `/api/routines/${routine.id}`, { schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 15_000 } }, OWN_ONLY);
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { hidden: false });
    expect(await isOn(desktopF, "routines", routine.id)).toBe(true);
    await expect.poll(async () => ((await ok(desktopF, "GET", "/api/routines", undefined, OWN_ONLY)).runs as any[]).filter((run) => run.routineId === routine.id && run.status === "completed").length, { ...POLL, timeout: 120_000 }).toBeGreaterThan(0);
    await ok(desktopF, "PATCH", `/api/routines/${routine.id}`, { enabled: false }, OWN_ONLY);
    await idle(desktopF, bot);

    await moved(bot, desktopF, laptopC);
    await expect.poll(() => isOn(laptopC, "webhooks", webhook.id), POLL).toBe(true);

    const again = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await moved(bot, laptopC, desktopF, again.confirm);
    await ok(desktopF, "PATCH", `/api/bots/${bot.id}`, { hidden: true });
    await moved(bot, desktopF, laptopC);
    await expect.poll(async () => (await recordOn(laptopC, bot))?.movedTo, POLL).toBeUndefined();
    expect(await isOn(laptopC, "webhooks", webhook.id)).toBe(false);
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { hidden: false });
    expect(await isOn(laptopC, "webhooks", webhook.id)).toBe(true);
  }, 300_000);

  it("a reminder due while its bot was archived arrives once and late, on the device the bot moved to meanwhile", async () => {
    const bot = await made("Dunnock");
    const due = Date.now() + 10_000;
    await says(laptopC, bot, "Remind me.", [{ tool: "wait_until", arguments: { label: "Water the ferns", kind: "time", at: new Date(due).toISOString() } }]);
    await expect.poll(async () => (await waitsOn(laptopC, bot)).length, POLL).toBe(1);
    await idle(laptopC, bot);
    await ok(desktopF, "PATCH", `/api/bots/${bot.id}`, { hidden: true });
    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await moved(bot, laptopC, desktopF, confirm);
    await expect.poll(async () => (await recordOn(desktopF, bot))?.movedTo, POLL).toBeUndefined();
    const heard = async () => ((await ok(desktopF, "GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, OWN_ONLY)).messages as any[]).filter((message) => message.wait || message.tool?.name.startsWith("notice:")).map((message) => message.text ?? message.tool.name);
    expect(Date.now()).toBeLessThan(due);
    await new Promise((resolve) => setTimeout(resolve, due + 6_000 - Date.now()));
    expect(await heard()).toEqual([]);
    expect(await waitsOn(desktopF, bot)).toHaveLength(1);
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { hidden: false });
    await expect.poll(heard, POLL).toEqual(["notice: “Water the ferns” is late because the bot was archived.", "Reminder: Water the ferns."]);
    expect(await waitsOn(desktopF, bot)).toEqual([]);
  }, 240_000);
});
