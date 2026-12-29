import { z } from "zod";

import { pageAsker, type AskPage } from "./page-things.ts";

type Args = Record<string, unknown>;
type Result = { isError?: boolean } | null;

export interface PressedBrowser {
  command(command: Args): Promise<{ data: Args | null }>;
  beforeRetry(): Promise<void>;
}

const BOX = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });
const PRESS_TRIES = 4;

const keepsMovingAway = (inTheWay: string) => ({
  isError: true,
  content: [{ type: "text", text: `Not pressed: the page kept moving it away, and ${JSON.stringify(inTheWay)} was under the pointer each time, so this call did nothing.` }],
});

async function holdTarget(selector: string, page: AskPage, command: PressedBrowser["command"]): Promise<void> {
  const hold = async () => {
    const box = BOX.safeParse((await command({ action: "boundingbox", selector })).data).data;
    return box ? page("hold", box) : "unknown";
  };
  if (await hold() !== "outside") return;
  await command({ action: "scrollintoview", selector });
  await hold();
}

export async function pressSurely(selector: string, { command, beforeRetry }: PressedBrowser, press: () => Promise<unknown>): Promise<unknown> {
  const page = pageAsker(async (script) => (await command({ action: "evaluate", script })).data?.result);
  let inTheWay = "";
  for (let tries = 0; tries < PRESS_TRIES; tries++) {
    if (tries) await beforeRetry();
    await holdTarget(selector, page, command).catch(() => null);
    const result = await press();
    const landed = await page("landed").catch(() => null);
    if ((result as Result)?.isError === true || !landed || landed.missed === null) return result;
    inTheWay = landed.missed;
  }
  return keepsMovingAway(inTheWay);
}
