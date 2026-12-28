import type { Acted } from "../browser/control-step.ts";
import type { Found, Scene, Thing, Wanted } from "../browser/page-things.ts";
import type { Picture } from "../computers/code-mode/run-script.ts";

export type Place = { x: number; y: number };
export interface Numbered extends Wanted { page?: number; beside?: string }
export interface AnswerToDialog { dialog?: "accept"; promptText?: string }

export interface Screen {
  readonly source: string;
  scene(): Promise<Scene>;
  find(wanted: Numbered, waitMs: number, knownQuestion: string | null): Promise<{ found: Found; question: string | null; isBusy: boolean }>;
  shows(text: string, waitMs: number): Promise<{ shows: boolean; isBusy: boolean }>;
  read(near?: string): Promise<string | null>;
  open(where: string): Promise<Acted>;
  press(at: Thing | Place, answer: AnswerToDialog): Promise<Acted>;
  type(at: Thing | Place, text: string): Promise<Acted>;
  choose(at: Thing, text: string, answer: AnswerToDialog): Promise<Acted>;
  key(key: string, answer: AnswerToDialog): Promise<Acted>;
  scroll(direction: "up" | "down"): Promise<Acted>;
  picture(): Promise<Picture | null>;
  takeNotes(): string[];
}

export class StepFailed extends Error {
  readonly endsList: boolean;
  constructor(message: string, { endsList = false } = {}) { super(message); this.endsList = endsList; }
}
