import { writeFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";

import type { LinkedServer } from "./testing/linked-servers.ts";
import { POLL, laptopC, desktopF, deskA, lettingThrough, api, ok, botOn, livesOn, moveState, routineOn, waitsOn, heard, wireTo, gone, botWithItsThings, startMove, threeDevicesOneMayDisappear } from "./testing/bot-move-stops-rig.ts";

threeDevicesOneMayDisappear();

it("a bot whose new device disappears as it arrives lives on where it was, and the copy that did arrive never wakes and is discarded later without its access", async () => {
  const bot = await botWithItsThings("Kestrel");
  await expect.poll(async () => (await api(laptopC, "POST", "saved-secrets", { label: "Shop key", bots: [bot.id], value: "fake-shop-key" })).status, POLL).toBe(200);
  expect(await heard(laptopC, bot.id)).toEqual(["Done."]);
  const answers = wireTo(desktopF).replaceAnswer(({ route }) => route === "bot-move-done", { status: 504, error: "Too slow." });
  lettingThrough.push(answers);
  const back = gone(desktopF, ["bot-move-abandon"]);
  await startMove(bot);
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect(await livesOn(bot.id)).toEqual(["laptop-c"]);
  expect(await routineOn(laptopC, bot.id)).toEqual([true]);
  expect(await waitsOn(laptopC, bot.id)).toEqual(["lunch"]);
  expect((await heard(laptopC, bot.id)).filter((body) => body.includes("Kestrel didn't move to desktop-f and is still on laptop-c."))).toHaveLength(1);
  await ok(laptopC, "PATCH", `bots/${bot.id}`, { name: "Kes" });

  expect((await botOn(desktopF, bot.id)).movedTo).toMatchObject({ state: "moving" });
  expect(await routineOn(desktopF, bot.id)).toEqual([false]);
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  await expect.poll(() => heard(desktopF, bot.id), POLL).toEqual(["Kestrel is on desktop-f but not active yet. It waits for laptop-c to finish the move."]);
  await desktopF.stop();
  await desktopF.start();
  expect((await botOn(desktopF, bot.id)).movedTo).toMatchObject({ state: "moving" });

  back();
  await expect.poll(() => botOn(desktopF, bot.id), POLL).toBeUndefined();
  expect(await routineOn(desktopF, bot.id)).toEqual([]);
  expect(await waitsOn(desktopF, bot.id)).toEqual([]);
  expect(await livesOn(bot.id)).toEqual(["laptop-c"]);
  expect(((await ok(laptopC, "GET", "saved-secrets")).secrets as any[]).find((one) => one.label === "Shop key")?.bots).toEqual([bot.id]);
  answers();
  await startMove(bot);
  await expect.poll(() => moveState(bot.id), POLL).toBe("moved");
  expect(await botOn(desktopF, bot.id)).toMatchObject({ name: "Kes" });
  expect(await heard(desktopF, bot.id)).toContain("Done.");
}, 240_000);

it("a reminder cancelled and a routine deleted after a failed move leave every list, though the new device is off with its copies", async () => {
  const bot = await botWithItsThings("Whimbrel");
  const listed = async (server: LinkedServer) => {
    const lists = await Promise.all(["waits", "routines"].map(async (list) => (await fetch(`${server.url}/api/${list}`)).json() as Promise<any>));
    return { away: lists[0].missingDevices.map((device: any) => device.name), names: [...lists[0].waits, ...lists[1].routines].filter((row) => row.botId === bot.id).map((row) => row.name ?? row.label) };
  };
  lettingThrough.push(wireTo(desktopF).replaceAnswer(({ route }) => route === "bot-move-done", { status: 504, error: "Too slow." }));
  gone(desktopF, ["bot-move-abandon"]);
  await startMove(bot);
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  for (const server of [laptopC, deskA]) await expect.poll(() => listed(server), POLL).toEqual({ away: [], names: ["lunch", "Morning note"] });
  await desktopF.stop();
  for (const server of [laptopC, deskA]) await expect.poll(() => listed(server), POLL).toEqual({ away: ["desktop-f"], names: ["lunch", "Morning note"] });

  const [wait] = ((await ok(laptopC, "GET", "waits")).waits as any[]).filter((one) => one.botId === bot.id);
  const [routine] = ((await ok(laptopC, "GET", "routines")).routines as any[]).filter((one) => one.botId === bot.id);
  await ok(laptopC, "POST", `waits/${wait.id}/cancel`);
  await ok(laptopC, "DELETE", `routines/${routine.id}`);
  for (const server of [laptopC, deskA]) await expect.poll(() => listed(server), { timeout: 15_000, interval: 250 }).toEqual({ away: ["desktop-f"], names: [] });
  await desktopF.start();
}, 240_000);

async function stopsMidMove(bot: { id: string }, route: string): Promise<() => void> {
  const letThrough = wireTo(desktopF).hold((asked) => asked.route === route);
  lettingThrough.push(letThrough);
  const earlier = wireTo(desktopF).passed.filter((asked) => asked.route === route).length;
  await startMove(bot);
  await expect.poll(() => wireTo(desktopF).passed.filter((asked) => asked.route === route).length, POLL).toBeGreaterThan(earlier);
  await desktopF.stop();
  return letThrough;
}

it.each([["while it is copied", "bot-move-part", "Dunlin"], ["as it is handed over", "bot-move-done", "Curlew"]])("a new device that goes away for good %s ends the move, and the bot works on where it was", async (_when, route, name) => {
  const bot = await botWithItsThings(name);
  await stopsMidMove(bot, route);
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect((await botOn(laptopC, bot.id)).movedTo).toBeUndefined();
  expect(await routineOn(laptopC, bot.id)).toEqual([true]);
  expect(await waitsOn(laptopC, bot.id)).toEqual(["lunch"]);
  expect((await heard(laptopC, bot.id)).filter((body) => body.includes(`${name} didn't move to desktop-f and is still on laptop-c.`))).toHaveLength(1);
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "still", match: ["Still there"], reply: "Still here.", steps: [] }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Still there?" });
  await expect.poll(async () => ((await ok(laptopC, "GET", `threads/${bot.threadId}/messages?limit=100`)).messages as any[]).map((message) => message.text), POLL).toContain("Still here.");
  await desktopF.start();
}, 180_000);

it.each([["while it is copied", "bot-move-part", "Godwit"], ["as it is handed over", "bot-move-done", "Knot"]])("a restart of the new device %s leaves the bot working in one place", async (_when, route, name) => {
  const bot = await botWithItsThings(name);
  const letThrough = await stopsMidMove(bot, route);
  await desktopF.start();
  letThrough();
  await expect.poll(() => moveState(bot.id), POLL).toMatch(/^(?:moved|failed)$/u);
  await expect.poll(() => livesOn(bot.id), POLL).toHaveLength(1);
  const [host] = await livesOn(bot.id);
  const [there, other] = host === "laptop-c" ? [laptopC, desktopF] : [desktopF, laptopC];
  await expect.poll(() => routineOn(there, bot.id), POLL).toEqual([true]);
  expect(await waitsOn(there, bot.id)).toEqual(["lunch"]);
  await expect.poll(() => botOn(other, bot.id), POLL).toBeUndefined();
  expect(await routineOn(other, bot.id)).toEqual([]);
  expect(await waitsOn(other, bot.id)).toEqual([]);
}, 180_000);

it("only a lost answer does not stop the move", async () => {
  const bot = await botWithItsThings("Siskin");
  const answers = wireTo(desktopF).replaceAnswer(({ route }) => route === "bot-move-done", { status: 504, error: "Too slow." });
  lettingThrough.push(answers);
  const handOvers = () => wireTo(desktopF).passed.filter(({ route }) => route === "bot-move-done").length;
  const earlier = handOvers();
  await startMove(bot);
  await expect.poll(handOvers, POLL).toBeGreaterThan(earlier + 1);
  answers();
  await expect.poll(() => moveState(bot.id), POLL).toBe("moved");
  expect(await livesOn(bot.id)).toEqual(["desktop-f"]);
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  expect(await routineOn(desktopF, bot.id)).toEqual([true]);
}, 120_000);
