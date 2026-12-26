import { z } from "zod";

import { pointerOf } from "../virtual/bot-pointer.ts";
import type { BotSpot, WindowId } from "./computer-app.ts";
import type { DesktopAnswer } from "./desktop-session.ts";
import type { ProgramCall } from "./desktop-tools.ts";

const windowId = z.custom<WindowId>((id) => typeof id === "string" && /^w-\d{1,18}$/.test(id));
const inWindow = z.object({ window_id: windowId, window_xy: z.string() });

export async function spotOf(asked: ProgramCall, answer: Promise<DesktopAnswer>, desktop: {
  boundsOf(ref: string): Promise<DesktopAnswer>;
  windowOf(ref: string): Promise<string | undefined>;
}): Promise<BotSpot | null> {
  const named = inWindow.safeParse(asked.arguments).data;
  const pointer = await pointerOf(named ? { ...asked, arguments: { xy: named.window_xy } } : asked, answer, desktop.boundsOf);
  if (!pointer || !Number.isFinite(pointer.x + pointer.y)) return null;
  if (named) return { ...pointer, fromCornerOf: named.window_id };
  const ref = asked.arguments.to ?? asked.arguments.ref_id;
  const window = windowId.safeParse(typeof ref === "string" ? await desktop.windowOf(ref) : undefined).data;
  return { ...pointer, ...(window ? { window } : {}) };
}
