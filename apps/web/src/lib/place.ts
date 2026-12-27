import { builtInBrowserEnabled, type FeatureFlagConfig } from "./feature-flags";
import { toolSurfaceKind } from "../../../../packages/shared/tool-surface";
import type { Bot, Task } from "@/state/store";
import type { LocaleKey } from "@/locales";

export type Place = "cloud" | "local" | "browser";
export type EffectivePlace = Place | "auto" | "off";

export function effectivePlace(task?: Pick<Task, "surface"> | null): EffectivePlace {
  return task?.surface ?? "auto";
}

export function personPin(task?: Pick<Task, "surface" | "surfaceAuto"> | null): Place | undefined {
  return task?.surfaceAuto ? undefined : task?.surface;
}

export function hasOwnComputer(bot: Pick<Bot, "vpsAlias" | "threadId" | "tasks">, config: { vps?: { configured?: boolean; anyBot?: boolean } } | null | undefined): boolean {
  const task = bot.tasks?.find(({ threadId }) => threadId === bot.threadId);
  return task?.surface === "cloud" && (config?.vps?.configured === true || config?.vps?.anyBot === true || Boolean(bot.vpsAlias));
}

export function hasOwnBrowser(bot: Pick<Bot, "browser">, config: FeatureFlagConfig | null | undefined): boolean {
  return builtInBrowserEnabled(config) && bot.browser !== false;
}

export function isComputerPlace(place: EffectivePlace): place is "cloud" | "local" {
  return place === "cloud" || place === "local";
}

export function placeLabelKey(place: EffectivePlace): LocaleKey {
  return `place.${place}` as LocaleKey;
}

export function toolPlace(toolName: string, effective: EffectivePlace): Place | null {
  const kind = toolSurfaceKind(toolName);
  if (kind === "browser") return "browser";
  if (kind === "computer") return isComputerPlace(effective) ? effective : null;
  return null;
}
