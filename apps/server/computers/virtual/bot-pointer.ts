import { z } from "zod";

import type { DesktopAnswer } from "../device-control/desktop-session.ts";
import type { ProgramCall } from "../device-control/desktop-tools.ts";

export interface BotPointer { x: number; y: number; phase: "move" | "click" | "drag" }
interface Bounds { x: number; y: number; width: number; height: number }
/** One thing the mouse does for a call, at a place on the screen or on an element. */
export interface PointedStep { phase: BotPointer["phase"]; times: number; at?: { x: number; y: number }; ref?: string }

const MOST_PRESSES = 3;
const PRESSES = new Map([["desktop_click", 1], ["desktop_double_click", 2], ["desktop_triple_click", 3], ["desktop_right_click", 1], ["desktop_mouse_click", 1]]);
const MOVES = new Set([
  "desktop_type", "desktop_set_value", "desktop_clear", "desktop_select", "desktop_toggle", "desktop_check", "desktop_uncheck",
  "desktop_expand", "desktop_collapse", "desktop_scroll", "desktop_hover", "desktop_mouse_move", "desktop_mouse_wheel",
]);
const xy = z.string().transform((words) => { const [x, y] = words.split(",").map(Number); return { x: x!, y: y! }; }).optional();
const place = z.object({ xy, from_xy: xy, to_xy: xy, x: z.number().optional(), y: z.number().optional(), ref_id: z.string().optional(), from: z.string().optional(), to: z.string().optional(), count: z.number().optional() });
const pointAnswer = z.object({ data: z.object({ x: z.number(), y: z.number() }) });
const boundsAnswer = z.object({ data: z.object({ value: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }) }) });

function read<T>(shape: z.ZodType<T>, { content: [first] }: DesktopAnswer): T | undefined {
  if (first?.type !== "text") return undefined;
  try { return shape.safeParse(JSON.parse(first.text)).data; } catch { return undefined; }
}

export const middleOf = ({ x, y, width, height }: Bounds) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) });

export function pointedSteps({ name, arguments: args }: ProgramCall): PointedStep[] {
  const target = place.safeParse(args).data;
  if (!target) return [];
  if (name === "desktop_drag") return [{ phase: "move", times: 1, at: target.from_xy, ref: target.from }, { phase: "drag", times: 1, at: target.to_xy, ref: target.to }];
  const presses = PRESSES.get(name);
  if (!presses && !MOVES.has(name)) return [];
  const { x, y } = target;
  const at = target.xy ?? (x !== undefined && y !== undefined ? { x, y } : undefined);
  return [{ phase: presses ? "click" : "move", times: Math.min(target.count ?? presses ?? 1, MOST_PRESSES), at, ref: target.ref_id }];
}

export async function pointerOf({ phase, at, ref }: PointedStep, answer: Promise<DesktopAnswer>, boundsOf: (ref: string) => Promise<DesktopAnswer>): Promise<BotPointer | null> {
  if (at) return { x: Math.round(at.x), y: Math.round(at.y), phase };
  if (ref) {
    const bounds = read(boundsAnswer, await boundsOf(ref))?.data.value;
    return bounds ? { ...middleOf(bounds), phase } : null;
  }
  const point = read(pointAnswer, await answer)?.data;
  return point ? { x: Math.round(point.x), y: Math.round(point.y), phase } : null;
}
