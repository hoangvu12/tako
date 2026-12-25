import type { BotRoutineTemplate } from "../../../../packages/shared/new-bot-defaults.ts";
import type { MascotBodyId } from "../../../../packages/shared/body-migration.ts";
import type { TakoColor } from "../../../../packages/shared/wire.ts";

export type ReadyBotCategory = "everyday" | "work" | "writing" | "design" | "sales" | "personal";

export const READY_BOT_CATEGORIES: readonly ReadyBotCategory[] = ["everyday", "work", "writing", "design", "sales", "personal"];

export const CLASSIC_ROLE_IDS = ["assistant", "inbox", "research", "coder", "community", "ops"] as const;

export interface ReadyBot {
  id: string;
  category: ReadyBotCategory;
  name: string;
  title: string;
  description: string;
  soul: string;
  look: { color: TakoColor; mascotBody: MascotBodyId };
  tryAsking: string[];
  /** Connected apps the bot works best with; suggested, never connected for the person. */
  apps: string[];
  notes?: Record<string, string>;
  routines?: BotRoutineTemplate[];
}

export const WEEKDAYS = [1, 2, 3, 4, 5];

export const paused = (name: string, prompt: string, time: string, weekdays: number[]): BotRoutineTemplate =>
  ({ name, prompt, schedule: { type: "daily", time, weekdays }, enabled: false, overlap: "skip" });

/** Standing instructions read best as plain markdown; trim the template literal's edges. */
export const soul = (text: string): string => text.trim();

export const memoryNote = (title: string, aliases: string, lines: string[]): string =>
  `---\ntitle: ${title}\naliases: [${aliases}]\n---\n\n${lines.map((line) => `- ${line}`).join("\n")}\n`;
