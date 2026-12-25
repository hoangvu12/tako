import { hasOwnBrowser as mayBrowse, onlyComputer } from "../../../../packages/shared/computers";
import { buildOffersPlace } from "../../../../packages/shared/removed-places";
import { builtInBrowserEnabled, type FeatureFlagConfig } from "./feature-flags";
import { toolSurfaceKind } from "../../../../packages/shared/tool-surface";
import type { Bot, Task } from "@/state/store";
import type { LocaleKey } from "@/locales";

export type Place = "cloud" | "vm" | "local" | "browser";
export const PLACES: readonly Place[] = ["cloud", "vm", "local", "browser"];
export type EffectivePlace = Place | "auto" | "off";

export function placeOffered(place: Place, config: { offersThisComputer?: boolean } & FeatureFlagConfig | null | undefined): boolean {
  return buildOffersPlace(place, builtInBrowserEnabled(config))
    && (place !== "local" || config?.offersThisComputer !== false);
}

const placeOfSetting = (computer: Bot["computer"]) => (onlyComputer(computer)?.place ?? computer) as Place | "off" | undefined;

export function effectivePlace(bot: Pick<Bot, "computer">, task?: Pick<Task, "surface"> | null): EffectivePlace {
  if (bot.computer === "off" || onlyComputer(bot.computer)) return placeOfSetting(bot.computer)!;
  return task?.surface ?? placeOfSetting(bot.computer) ?? "auto";
}

/** The place the person pinned this conversation to; a place Auto picked and recorded for it is not their pin. */
export function personPin(task?: Pick<Task, "surface" | "surfaceAuto"> | null): Place | undefined {
  return task?.surfaceAuto ? undefined : task?.surface;
}

export function ownsCloudDesktop(bot: Pick<Bot, "computer" | "vpsAlias">, config: { vps?: { configured?: boolean; anyBot?: boolean } } | null | undefined): boolean {
  return placeOfSetting(bot.computer) === "cloud" && (config?.vps?.configured === true || config?.vps?.anyBot === true || Boolean(bot.vpsAlias));
}

export function hasOwnComputer(bot: Pick<Bot, "computer" | "vpsAlias" | "threadId" | "tasks">, config: Parameters<typeof ownsCloudDesktop>[1]): boolean {
  if (bot.computer === "off") return false;
  const task = bot.tasks?.find(({ threadId }) => threadId === bot.threadId);
  return ownsCloudDesktop({ ...bot, computer: onlyComputer(bot.computer) ? bot.computer : personPin(task) ?? bot.computer ?? task?.surface }, config);
}

export function hasOwnBrowser(bot: Pick<Bot, "computer" | "browser">, config: FeatureFlagConfig | null | undefined): boolean {
  return builtInBrowserEnabled(config) && mayBrowse(bot);
}

export function isComputerPlace(place: EffectivePlace): place is "cloud" | "vm" | "local" {
  return place === "cloud" || place === "vm" || place === "local";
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
