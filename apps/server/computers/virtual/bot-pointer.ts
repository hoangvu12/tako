import { z } from "zod";

import type { DesktopAnswer } from "../device-control/desktop-session.ts";
import type { ProgramCall } from "../device-control/desktop-tools.ts";

/** Where a bot acts on its screen, in the screen's own pixels: the app draws its pointer there. */
export interface BotPointer { x: number; y: number; phase: "move" | "click" }

const PRESSES = new Set(["desktop_click", "desktop_double_click", "desktop_triple_click", "desktop_right_click", "desktop_mouse_click"]);
const ACTS = new Set([
  ...PRESSES, "desktop_type", "desktop_set_value", "desktop_clear", "desktop_select", "desktop_toggle", "desktop_check", "desktop_uncheck",
  "desktop_expand", "desktop_collapse", "desktop_scroll", "desktop_hover", "desktop_drag", "desktop_mouse_move", "desktop_mouse_wheel",
]);
const place = z.object({ xy: z.string().optional(), to_xy: z.string().optional(), ref_id: z.string().optional(), to: z.string().optional() });
const pointAnswer = z.object({ data: z.object({ x: z.number(), y: z.number() }) });
const boundsAnswer = z.object({ data: z.object({ value: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }) }) });

function read<T>(shape: z.ZodType<T>, { content: [first] }: DesktopAnswer): T | undefined {
  if (first?.type !== "text") return undefined;
  try { return shape.safeParse(JSON.parse(first.text)).data; } catch { return undefined; }
}

/** An element's place is read beside the action, not after it: a click often makes its element go away. */
export async function pointerOf({ name, arguments: args }: ProgramCall, answer: Promise<DesktopAnswer>, boundsOf: (ref: string) => Promise<DesktopAnswer>): Promise<BotPointer | null> {
  if (!ACTS.has(name)) return null;
  const phase = PRESSES.has(name) ? "click" : "move";
  const at = (x: number, y: number): BotPointer => ({ x: Math.round(x), y: Math.round(y), phase });
  const target = place.safeParse(args).data;
  const [x, y] = (target?.to_xy ?? target?.xy ?? "").split(",").map(Number);
  if (x !== undefined && y !== undefined) return at(x, y);
  const ref = target?.to ?? target?.ref_id;
  if (ref) {
    const bounds = read(boundsAnswer, await boundsOf(ref))?.data.value;
    return bounds ? at(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) : null;
  }
  const point = read(pointAnswer, await answer)?.data;
  return point ? at(point.x, point.y) : null;
}
