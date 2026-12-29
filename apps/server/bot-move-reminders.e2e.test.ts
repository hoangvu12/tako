import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

import { OWN_ONLY, POLL, linked, laptopC, desktopF, ok, made, recordOn, waitsOn, moveOf, says, idle, twoDevicesThatMoveBots } from "./testing/bot-move-keeps-rig.ts";

twoDevicesThatMoveBots();

describe.skipIf(process.platform === "win32")("what a bot keeps when it moves", () => {
  it.each([
    ["on the new device when the move goes through", "Dotterel", "bot-move-live", "moved"],
    ["on the old device when the new one had taken the bot in but the move fails", "Whimbrel", "bot-move-done", "failed"],
  ] as const)("a reminder whose time comes during the move fires exactly once, %s", async (_where, name, route, ends) => {
    const bot = await made(name);
    const due = Date.now() + 10_000;
    const at = new Date(due).toISOString();
    await says(laptopC, bot, "Remind me twice.", [
      { tool: "wait_until", arguments: { label: "tea", kind: "time", at } },
      { tool: "wait_until", arguments: { label: "stretch", kind: "time", at, follow_up: "Stretch along." } },
    ]);
    await expect.poll(async () => (await waitsOn(laptopC, bot)).length, POLL).toBe(2);
    await idle(laptopC, bot);
    const said = async () => {
      const chats = await Promise.all(linked.servers.map(async (server) => (await recordOn(server, bot)) ? (await ok(server, "GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, OWN_ONLY)).messages as any[] : []));
      return linked.servers.flatMap(({ host }, at) => chats[at]!.flatMap(({ text }) => (text === "Reminder: tea." || text === "Stretching." ? [`${host}: ${text}`] : []))).sort();
    };
    for (const server of linked.servers) writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "stretch", match: ["Stretch along."], steps: [], reply: "Stretching." }] } }));
    const toDesktop = linked.wires[1]!;
    toDesktop.passed.length = 0;
    const undo = ends === "failed" ? toDesktop.replaceAnswer((sent) => sent.route === route, { status: 409, error: "No." }) : () => {};
    const heldBack = toDesktop.hold((sent) => sent.route === (ends === "failed" ? "bot-move-abandon" : route));
    try {
      await ok(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id });
      await expect.poll(() => toDesktop.passed.some((sent) => sent.route === route), POLL).toBe(true);
      expect(Date.now()).toBeLessThan(due);
      await new Promise((resolve) => setTimeout(resolve, due + 3_000 - Date.now()));
      expect(await recordOn(desktopF, bot)).toMatchObject({ movedTo: { state: "moving" } });
      expect((await said()).filter((line) => line.startsWith(desktopF.host))).toEqual([]);
    } finally {
      heldBack();
      undo();
    }
    await expect.poll(async () => (await moveOf(laptopC, bot))?.state, POLL).toBe(ends);
    const { host } = ends === "moved" ? desktopF : laptopC;
    const once = [`${host}: Reminder: tea.`, `${host}: Stretching.`];
    await expect.poll(said, { ...POLL, timeout: 90_000 }).toEqual(once);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect(await said()).toEqual(once);
    expect(await Promise.all(linked.servers.map((server) => waitsOn(server, bot)))).toEqual([[], []]);
  }, 300_000);
});
