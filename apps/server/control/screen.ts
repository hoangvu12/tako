import { z } from "zod";

import type { Acted } from "../browser/control-step.ts";
import type { Found, Scene, Thing, Wanted } from "../browser/page-things.ts";
import type { Picture } from "../computers/code-mode/run-script.ts";

export type Place = { x: number; y: number };
export interface Numbered extends Wanted { page?: number; beside?: string }
export interface How { answer: { dialog?: "accept"; promptText?: string }; isReal: boolean }

const TEXT = z.string();
export const SPOT = z.object({
  at: z.templateLiteral([z.enum(["top", "middle", "bottom"]), "-", z.enum(["left", "middle", "right"])]).optional(),
  rightOf: TEXT.optional(), leftOf: TEXT.optional(),
});
export type Spot = z.infer<typeof SPOT>;
export interface Drawing { drawn: string; isOnly: boolean; spot: Spot }

const third = <const Name extends string>(at: number, size: number, names: readonly [Name, Name, Name]): Name | undefined => at >= 0 && at < size ? names[Math.floor(3 * at / size)] : undefined;
export function partOf({ x, y }: Place, { width, height }: { width: number; height: number }): Pick<Spot, "at"> {
  const row = third(y, height, ["top", "middle", "bottom"]), column = third(x, width, ["left", "middle", "right"]);
  return row && column ? { at: `${row}-${column}` } : {};
}

export interface Screen {
  readonly source: string;
  scene(asLastSeen?: boolean): Promise<Scene>;
  find(wanted: Numbered, waitMs: number, knownQuestion: string | null): Promise<{ found: Found; question: string | null; isBusy: boolean }>;
  shows(text: string, waitMs: number): Promise<{ shows: boolean; isBusy: boolean }>;
  read(near?: string): Promise<string | null>;
  open(where?: string): Promise<Acted & { isFresh?: true }>;
  press(at: Thing | Place, how: How): Promise<Acted>;
  type(at: Thing | Place, text: string, how: How): Promise<Acted>;
  choose(at: Thing, text: string, how: How): Promise<Acted>;
  key(key: string, how: How): Promise<Acted>;
  scroll(direction: "up" | "down"): Promise<Acted>;
  picture(): Promise<Picture | null>;
  drawnAt(at: Thing | Place): Promise<Drawing | null>;
  alike(drawn: string, at: Place): Promise<Array<Thing | Place>>;
  takeNotes(): string[];
}

export class StepFailed extends Error {
  readonly endsList: boolean;
  constructor(message: string, { endsList = false } = {}) { super(message); this.endsList = endsList; }
}
