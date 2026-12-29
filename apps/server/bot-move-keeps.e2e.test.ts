import { readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import type { DeviceMovePlan } from "../../packages/shared/device-move.ts";
import { setMode } from "./testing/permission-mode.ts";
import { FAKE_MCP, scratch, OWN_ONLY, POLL, laptopC, desktopF, api, ok, made, recordOn, waitsOn, cardOf, moveOf, says, idle, kept, moved, twoDevicesThatMoveBots } from "./testing/bot-move-keeps-rig.ts";

twoDevicesThatMoveBots();

describe.skipIf(process.platform === "win32")("what a bot keeps when it moves", () => {
  it("names what stays before anything changes, then carries the rest there and back", async () => {
    const [bot, friend] = [await made("Kestrel"), await made("Finch")];
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { limitMode: "ask", readsOtherChats: false, peers: [friend.id], acknowledgePeerScope: true });
    await ok(laptopC, "PUT", "/api/connectors/gmail/account-choice", { accountId: "ca_work", botId: bot.id });
    await ok(laptopC, "PUT", "/api/usage/caps", { kind: "bot", id: bot.id, usd: 7 });
    await says(laptopC, bot, "Set things up.", [
      { tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600, follow_up: "Say it is lunch." } },
      { tool: "wait_until", arguments: { label: "the export", kind: "file_exists", path: join(scratch, "export.csv"), follow_up: "Send it." } },
      { tool: "create_tracked_tasks", arguments: { tasks: [{ title: "Order seeds", body: "Tomatoes and beans" }] } },
    ]);
    await expect.poll(async () => (await kept(laptopC, bot)).tasks.length, { ...POLL, timeout: 20_000 }).toBe(1);
    await idle(laptopC, bot);
    const { webhook } = await ok(laptopC, "POST", "/api/webhooks", { name: "Sales form", prompt: "Read it.", botId: bot.id });
    const before = await kept(laptopC, bot);
    expect(before).toMatchObject({ record: { limitMode: "ask", readsOtherChats: false, peers: [friend.id] }, accounts: { gmail: "ca_work" }, cap: 7, waits: [{ label: "lunch" }], tasks: [{ title: "Order seeds" }] });

    const asked = await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id });
    expect(asked).toMatchObject({ status: 409, body: { staysBehind: [{ kind: "webhook", names: ["Sales form"] }, { kind: "wait", names: ["the export"] }] } });
    expect(await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`)).toEqual({ staysBehind: asked.body.staysBehind, confirm: asked.body.confirm });
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { cwd: scratch });
    const again = await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id, confirm: asked.body.confirm });
    expect(again.status).toBe(409);
    expect((again.body as DeviceMovePlan).staysBehind).toEqual([...asked.body.staysBehind, { kind: "folder", names: [scratch] }]);
    expect(await moveOf(laptopC, bot)).toBeNull();
    expect((await waitsOn(laptopC, bot)).map((wait) => wait.label).sort()).toEqual(["lunch", "the export"]);
    expect(await recordOn(desktopF, bot)).toBeUndefined();

    await moved(bot, laptopC, desktopF, again.body.confirm);
    expect(await kept(desktopF, bot)).toEqual(before);
    expect(await waitsOn(desktopF, bot)).toMatchObject([{ label: "lunch" }]);
    expect((await cardOf(desktopF, bot, "the export")).waitRequest).toMatchObject({ settled: "cancelled" });
    expect((await cardOf(desktopF, bot, "lunch")).waitRequest.settled).toBeUndefined();
    expect(await waitsOn(laptopC, bot)).toEqual([]);
    expect((await ok(laptopC, "GET", "/api/connectors/account-choices", undefined, OWN_ONLY)).bots).toEqual({});
    const hook = async () => ((await ok(laptopC, "GET", "/api/webhooks", undefined, OWN_ONLY)).webhooks as any[]).find((one) => one.id === webhook.id)?.enabled;
    expect(await hook()).toBe(false);

    const back = await ok(desktopF, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${laptopC.id}`);
    expect(back.staysBehind).toEqual([]);
    await moved(bot, desktopF, laptopC);
    expect(await kept(laptopC, bot)).toEqual(before);
    expect(await waitsOn(desktopF, bot)).toEqual([]);
    expect(await hook()).toBe(true);
  }, 240_000);

  it("keeps every wait on the device it was leaving when the move stops halfway, they still fire there, and the person hears why it did not move", async () => {
    const bot = await made("Osprey");
    const report = join(scratch, "report.txt");
    await says(laptopC, bot, "Watch the report.", [
      { tool: "wait_until", arguments: { label: "the report", kind: "file_exists", path: report } },
      { tool: "list_waits", arguments: {}, delayMs: 15_000 },
    ]);
    await expect.poll(async () => (await waitsOn(laptopC, bot)).length, POLL).toBe(1);
    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await ok(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id, confirm });
    await expect.poll(() => recordOn(desktopF, bot), POLL).toBeDefined();
    await desktopF.stop();
    try {
      await expect.poll(async () => (await moveOf(laptopC, bot))?.state, { ...POLL, timeout: 150_000 }).toBe("failed");
      const { notifications } = await ok(laptopC, "GET", "/api/notifications");
      const told = "Osprey didn't move to desktop-f and is still on laptop-c. desktop-f stopped answering.";
      expect((notifications as any[]).filter((one) => one.botId === bot.id && one.body.startsWith(told))).toHaveLength(1);
      expect(JSON.stringify((await ok(laptopC, "GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages)).toContain(told);
      expect(await waitsOn(laptopC, bot)).toMatchObject([{ label: "the report" }]);
      writeFileSync(report, "done");
      await expect.poll(async () => JSON.stringify((await ok(laptopC, "GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages), POLL).toContain("the report: done.");
    } finally {
      await desktopF.start();
    }
  }, 240_000);

  it.runIf(process.platform === "linux")("what stays stops working on the device it left, and is not back in force when the bot returns", async () => {
    const bot = await made("Heron");
    const engines = () => readdirSync("/proc").filter((pid) => {
      try { return /^\d+$/u.test(pid) && readlinkSync(`/proc/${pid}/cwd`).includes(bot.id); } catch { return false; }
    });
    await says(laptopC, bot, "Hello.", []);
    await expect.poll(async () => JSON.stringify((await ok(laptopC, "GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages), POLL).toContain("Done.");
    await idle(laptopC, bot);
    expect(engines()).not.toEqual([]);
    await ok(laptopC, "POST", "/api/mcp/servers", { name: "herons", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP], bot: bot.id });
    await ok(laptopC, "PATCH", "/api/mcp/servers/herons", { enabled: true });
    const toolServerOn = async () => ((await ok(laptopC, "GET", "/api/mcp/servers")).servers as any[]).find((server) => server.name === "herons")?.enabled;
    expect(await toolServerOn()).toBe(true);

    const plan = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    expect(plan.staysBehind).toEqual([{ kind: "toolServer", names: ["herons"] }]);
    await moved(bot, laptopC, desktopF, plan.confirm);
    expect(await toolServerOn()).toBe(false);
    await expect.poll(engines, { timeout: 10_000, interval: 250 }).toEqual([]);

    await moved(bot, desktopF, laptopC);
    expect(await toolServerOn()).toBe(false);
  }, 240_000);

  it("a bot cannot confirm what stays behind: on Supervised the person sees the list and answers", async () => {
    const [lead, bot] = [await made("Lead"), await made("Plover")];
    await setMode(laptopC.url, "supervised");
    await ok(laptopC, "POST", "/api/webhooks", { name: "Orders", prompt: "Read it.", botId: bot.id });
    const start = { action: "device-move.start", input: { botId: bot.id, deviceId: desktopF.id } };
    const answer = async (behavior: "allow" | "deny") => {
      await says(laptopC, lead, `Move Plover, ${behavior}.`, [
        { tool: "tako_action", arguments: { ...start, input: { ...start.input, confirm: "0".repeat(32) } }, expectError: true },
        { tool: "tako_action", arguments: start, anyOutcome: true },
      ]);
      let card: any;
      await expect.poll(async () => {
        card = ((await ok(laptopC, "GET", `/api/threads/${lead.threadId}/messages?limit=100`)).messages as any[]).map((message) => message.card).find((one) => one?.requestId && !one.answered);
        return Boolean(card);
      }, POLL).toBe(true);
      expect(card.subtitle).toContain("Orders");
      await ok(laptopC, "POST", `/api/threads/${lead.threadId}/respond`, { requestId: card.requestId, behavior }, { "sec-fetch-site": "same-origin", origin: laptopC.url });
      await idle(laptopC, lead);
    };
    await answer("deny");
    expect(await moveOf(laptopC, bot)).toBeNull();
    await answer("allow");
    await expect.poll(async () => (await moveOf(laptopC, bot))?.state, POLL).toBe("moved");
  }, 180_000);
});
