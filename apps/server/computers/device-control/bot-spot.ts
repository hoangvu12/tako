import { z } from "zod";

import { middleOf, pointedSteps, pointerOf } from "../virtual/bot-pointer.ts";
import type { BotSpot, WindowId } from "./computer-app.ts";
import type { DesktopAnswer } from "./desktop-session.ts";
import type { ProgramCall } from "./desktop-tools.ts";
import type { KeptElement } from "./kept-sessions.ts";

const windowId = z.custom<WindowId>((id) => typeof id === "string" && /^w-\d{1,18}$/.test(id));
const inWindow = z.object({ window_id: windowId, window_xy: z.string() });

/** Where a call acts, in order. Its first element is told at once from where the bot last saw it, and again once its place is
 * looked up, which agent-desktop 1.4.1 does only beside or after the step itself. */
export async function* spotsOf(asked: ProgramCall, answer: Promise<DesktopAnswer>, desktop: {
  boundsOf(ref: string): Promise<DesktopAnswer>;
  keptOf(ref: string): Promise<KeptElement | null>;
}): AsyncGenerator<BotSpot> {
  const named = inWindow.safeParse(asked.arguments).data;
  const steps = pointedSteps(named ? { ...asked, arguments: { ...asked.arguments, xy: named.window_xy } } : asked);
  for (const [index, step] of steps.entries()) {
    const kept = step.ref && !step.at ? await desktop.keptOf(step.ref) : null;
    const window = windowId.safeParse(kept?.source_window_id).data;
    const where = named ? { fromCornerOf: named.window_id } : window ? { window } : {};
    if (index === 0 && kept?.bounds) yield { ...middleOf(kept.bounds), phase: "move", ...where };
    const pointer = await pointerOf(step, answer, desktop.boundsOf);
    if (pointer && Number.isFinite(pointer.x + pointer.y)) for (let press = 0; press < step.times; press++) yield { ...pointer, ...where };
  }
}
