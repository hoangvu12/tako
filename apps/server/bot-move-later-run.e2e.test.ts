import { writeFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";

import { POLL, laptopC, desktopF, api, ok, moveState, gone, threeDevicesOneMayDisappear } from "./testing/bot-move-stops-rig.ts";

threeDevicesOneMayDisappear();

it("a run set for later still happens at its time, once, when the move fails before the hand-over", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Redshank" });
  const { routine } = await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, schedule: { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" } });
  const script = (key: string, reply: string, steps: unknown[]) => writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key, match: ["Say good morning"], reply, steps }] } }));
  const runs = async () => ((await ok(laptopC, "GET", "routines")).runs as any[]).filter((run) => run.routineId === routine.id);
  const later = async () => (await runs()).filter((run) => run.againOf);
  script("first", "Again in a minute.", [{ tool: "trigger", arguments: { action: "again", in_minutes: 1 } }]);
  await ok(laptopC, "POST", `routines/${routine.id}/run`);
  await expect.poll(async () => (await runs()).map((run) => run.status).sort(), POLL).toEqual(["completed", "queued"]);
  const [{ retryAt }] = await later();
  script("second", "Good morning.", []);

  gone(desktopF, ["bot-move-done"]);
  const { status, body } = await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });
  expect(status).toBe(409);
  await ok(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id, confirm: body.confirm });
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");

  await expect.poll(async () => (await later()).map((run) => run.status), { timeout: 120_000, interval: 250 }).toEqual(["completed"]);
  const [run] = await later();
  expect(run.startedAt).toBeGreaterThanOrEqual(retryAt);
  expect(await runs()).toHaveLength(2);
}, 240_000);
