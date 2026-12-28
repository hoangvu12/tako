import type { ServerResponse } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type { PreviewRoute } from "./preview-fixture.ts";

const READS = { presets: "/api/voice/presets", voices: "/api/voice/presets/in-use/voices" } as const;

interface Shooting {
  open(view: string, ready: string): Promise<void>;
  save(name: string): Promise<void>;
  press(selector: string): Promise<unknown>;
  page: { until(expression: string, withinMs: number): Promise<unknown> };
}

const busy = (res: ServerResponse) => { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "The server is busy." })); };

export async function shootReadsThatFail(routes: PreviewRoute[], { open, save, press, page }: Shooting): Promise<void> {
  let notRead: keyof typeof READS | null = null;
  for (const route of routes) {
    const answers = route.handler;
    route.handler = (req, res, match) => (route.method === "GET" && notRead !== null && route.path === READS[notRead] ? busy(res) : answers(req, res, match));
  }
  const there = (selector: string) => page.until(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, 30_000);
  const tryAgain = async (button: string, back: string) => {
    notRead = null;
    await press(button);
    await there(back);
    await delay(600);
  };
  notRead = "presets";
  await open("settings", "[data-settings-block=voice-unread] button");
  await save("unread-voice-page");
  await tryAgain("[data-settings-block=voice-unread] button", "[data-voice-preset]");
  await save("unread-voice-page-after-try-again");
  notRead = "voices";
  await open("bot", '[data-panel-tabs] [data-tab="advanced"]');
  await press('[data-panel-tabs] [data-tab="advanced"]');
  await there("[data-voice-read-again]");
  await delay(600);
  await save("unread-bot-voice-row");
  await tryAgain("[data-voice-read-again]", "[data-speed-slider]");
  await save("unread-bot-voice-row-after-try-again");
}
