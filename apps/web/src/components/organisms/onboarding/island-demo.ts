import { MOOD_EMOJI } from "@/ambient/mood";
import { markState } from "@/ambient/shared";
import type { AmbientStatus } from "@/ambient/types";
import { DEFAULT_BOT_NAME } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { TakoColor } from "../../../../../../packages/shared/wire";

export const STAGE_W = 560;
export const STAGE_H = 300;
export const MID = STAGE_W / 2;
export const NOTCH_W = 112;
export const BAR_H = 26;
export const TILE = 18;
export const SHAPES = {
  notch: { w: NOTCH_W, h: BAR_H },
  compact: { w: 180, h: BAR_H },
  peek: { w: 300, h: 70 },
  open: { w: 340, h: 212 },
} as const;
export const PANEL_W = SHAPES.open.w;
export const PANEL_H = SHAPES.open.h;
export const EAR = 9;
export const HERO = 76;
export const DOCK_TILE = 32;
export const DOCK_CELL = 46;
export const PHASE_STARTS_MS = { notch: 260, bloom: 520, hero: 760, home: 1900, live: 2250 } as const;
export const CYCLE_MS = 1600;
export const CHEER_MS = 1500;
export const RESUME_MS = 900;

interface DemoBot { id: string; name: () => string; color: TakoColor; status: AmbientStatus; line: LocaleKey }
export const BOTS: DemoBot[] = [
  { id: "tako", name: () => DEFAULT_BOT_NAME, color: "chrome", status: "idle", line: "onboarding.notch.line.tako" },
  { id: "invoices", name: () => t("onboarding.jobs.invoices"), color: "red", status: "working", line: "onboarding.notch.line.invoices" },
  { id: "standup", name: () => t("onboarding.jobs.standup"), color: "teal", status: "thinking", line: "onboarding.notch.line.standup" },
  { id: "forecast", name: () => t("onboarding.jobs.forecast"), color: "blue", status: "needs-you", line: "onboarding.notch.line.forecast" },
];
export type Shown = AmbientStatus | "celebrate";
export const SCRIPT: [number, Shown][] = [[0, "idle"], [2, "thinking"], [1, "working"], [0, "talking"], [3, "needs-you"], [1, "done"], [2, "celebrate"]];
export const STATUS_WORD: Record<Shown, LocaleKey> = {
  idle: "ambient.status.idle", thinking: "ambient.status.thinking", working: "ambient.status.working", talking: "ambient.status.talking",
  "needs-you": "ambient.status.needsYou", done: "ambient.status.done", error: "ambient.status.error", celebrate: "ambient.status.done",
};
export const DOT: Partial<Record<Shown, string>> = { "needs-you": "#4d9bff", done: "#00ba69", celebrate: "#00ba69", error: "#ff6463" };
export const emojiOf = (status: Shown) => MOOD_EMOJI[status];
export const faceOf = (status: Shown) => (status === "celebrate" ? "celebrate" : markState(status));
