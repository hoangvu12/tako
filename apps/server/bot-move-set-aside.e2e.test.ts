import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { POLL, laptopC, desktopF, api, botOn, livesOn, moveState, routineOn, waitsOn, heard, asideOn, wireTo, gone, botWithItsThings, startMove, threeDevicesOneMayDisappear } from "./testing/bot-move-stops-rig.ts";

threeDevicesOneMayDisappear();

it("a restart of the old device before the bot is handed over leaves the bot there, working", async () => {
  const bot = await botWithItsThings("Plover");
  gone(desktopF, ["bot-move-done"]);
  await startMove(bot);
  await expect.poll(() => wireTo(desktopF).passed.filter(({ route }) => route === "bot-move-done").length, POLL).toBeGreaterThan(0);
  await laptopC.stop();
  await laptopC.start();
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect(await livesOn(bot.id)).toEqual(["laptop-c"]);
  expect(await routineOn(laptopC, bot.id)).toEqual([true]);
  expect(await waitsOn(laptopC, bot.id)).toEqual(["lunch"]);
  await expect.poll(() => botOn(desktopF, bot.id), POLL).toBeUndefined();
}, 120_000);

it("once handed over the bot lives nowhere twice: the old copy is set aside, through a restart, until the new device says it goes on", async () => {
  const bot = await botWithItsThings("Wren");
  const back = gone(desktopF, ["bot-move-live"]);
  await startMove(bot);
  await expect.poll(() => botOn(laptopC, bot.id), POLL).toBeUndefined();
  await laptopC.stop();
  await laptopC.start();
  expect(await livesOn(bot.id)).toEqual([]);
  expect(await routineOn(laptopC, bot.id)).toEqual([]);
  expect(await waitsOn(laptopC, bot.id)).toEqual([]);
  expect(await routineOn(desktopF, bot.id)).toEqual([false]);

  await expect.poll(() => asideOn(laptopC, "Wren").length, POLL).toBe(1);
  const [folder] = asideOn(laptopC, "Wren") as [string];
  expect(folder).toContain("Wren");
  expect(readFileSync(join(folder, "workspaces", bot.id, "plan.txt"), "utf8")).toBe("dig");
  const chats = JSON.parse(readFileSync(join(folder, "chats.json"), "utf8")) as Array<{ messages: any[] }>;
  expect(chats.flatMap(({ messages }) => messages.map((message) => message.text))).toContain("Wait for lunch");
  await expect.poll(async () => (await heard(laptopC, bot.id)).find((body) => body.startsWith("desktop-f hasn't confirmed yet that Wren started there.")), POLL).toContain(folder);
  expect((await api(laptopC, "PATCH", `bots/${bot.id}`, { name: "Renamed" })).status).toBe(409);

  const unreadable = join(laptopC.dataDir, "set-aside-bots", "An old copy");
  mkdirSync(unreadable);
  writeFileSync(join(unreadable, "not-needed-since.json"), "{");
  back();
  await expect.poll(() => livesOn(bot.id), POLL).toEqual(["desktop-f"]);
  await expect.poll(() => heard(laptopC, bot.id), POLL).toContain("Wren started on desktop-f.");
  const confirmed = join(folder, "not-needed-since.json");
  const daysAgo = (days: number) => writeFileSync(confirmed, String(Date.now() - days * 86_400_000));
  expect(Date.now() - Number(readFileSync(confirmed, "utf8"))).toBeLessThan(POLL.timeout);
  daysAgo(29);
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  expect(readFileSync(join(folder, "workspaces", bot.id, "plan.txt"), "utf8")).toBe("dig");
  daysAgo(31);
  await expect.poll(() => asideOn(laptopC, "Wren"), POLL).toEqual([]);
  expect(existsSync(unreadable)).toBe(true);
  expect(await routineOn(desktopF, bot.id)).toEqual([true]);
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  expect(readFileSync(join(desktopF.dataDir, "workspaces", bot.id, "plan.txt"), "utf8")).toBe("dig");
}, 240_000);

it("keeps the set-aside copy and says where it is when the new device lost the bot, and a copy left there is no bot", async () => {
  const bot = await botWithItsThings("Finch");
  const back = gone(desktopF, ["bot-move-live"]);
  await startMove(bot);
  await expect.poll(() => botOn(laptopC, bot.id), POLL).toBeUndefined();
  await desktopF.stop();
  rmSync(join(desktopF.dataDir, "device-moves-in.json"));
  await desktopF.start();
  back();
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  const [folder] = asideOn(laptopC, "Finch") as [string];
  expect((await heard(laptopC, bot.id)).filter((body) => body.startsWith("Finch was handed over to desktop-f, but isn't there any more.") && body.includes(folder))).toHaveLength(1);
  await laptopC.stop();
  await laptopC.start();
  expect(await botOn(laptopC, bot.id)).toBeUndefined();
  expect((await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(404);
  expect(asideOn(laptopC, "Finch")).toEqual([folder]);
  expect(existsSync(join(folder, "not-needed-since.json"))).toBe(false);
}, 240_000);
