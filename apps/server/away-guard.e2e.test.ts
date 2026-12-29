import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { lookEverySecond } from "./testing/due-clock.ts";
import { leaveCardsOpen } from "./testing/leave-cards-open.ts";

const DAY = 24 * 60 * 60_000;

it("asks a person who has been gone a week, pauses their routines three days later, and turns them back on when they return and say so", async () => {
  leaveCardsOpen();
  const fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_RESUME_CLOCK: "1", TAKO_TEST_DUE_CLOCK: "1" });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const value = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(value)}`).toBe(true);
    return value;
  };
  const daysOn = (days: number) => writeFileSync(join(dataDir, "resume-clock-ms"), String(days * DAY));
  try {
    const seen = () => api("POST", "/api/presence/active", {});
    const bots = (await api("GET", "/api/bots")).bots as any[];
    const main = bots.find((bot) => bot.defaultBot) ?? bots[0];
    const { routine } = await api("POST", "/api/routines", { name: "Yearly report", prompt: "Write it.", botId: main.id, enabled: true, schedule: { type: "once", at: Date.now() + 60 * DAY } });
    const isOn = async () => (await api("GET", "/api/routines")).routines.find((one: any) => one.id === routine.id).enabled;
    const cards = async () => ((await api("GET", `/api/threads/${main.threadId}/messages?limit=100`)).messages as any[]).filter((message) => message.card?.requestId?.startsWith("away-")).map((message) => message.card);
    await seen();

    lookEverySecond(dataDir);
    daysOn(7.1);
    await expect.poll(async () => (await cards()).length, { timeout: 90_000, interval: 500 }).toBe(1);
    expect(await isOn()).toBe(true);
    daysOn(10.2);
    await expect.poll(isOn, { timeout: 90_000, interval: 500 }).toBe(false);

    await seen();
    const back = (await cards()).at(-1);
    await api("POST", `/api/threads/${main.threadId}/respond`, { requestId: back.requestId, behavior: "answer", message: back.options[0] });
    expect(await isOn()).toBe(true);
  } finally {
    await fixture.close();
  }
}, 300_000);
