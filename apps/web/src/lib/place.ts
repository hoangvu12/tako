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

export function effectivePlace(bot: Pick<Bot, "computer">, task?: Pick<Task, "surface"> | null): EffectivePlace {
  if (bot.computer === "off") return "off";
  return task?.surface ?? bot.computer ?? "auto";
}

/** The place the person pinned this conversation to; a place Auto picked and recorded for it is not their pin. */
export function personPin(task?: Pick<Task, "surface" | "surfaceAuto"> | null): Place | undefined {
  return task?.surfaceAuto ? undefined : task?.surface;
}

export function ownsCloudDesktop(bot: Pick<Bot, "computer" | "vpsAlias">, config: { vps?: { configured?: boolean } } | null | undefined): boolean {
  return bot.computer === "cloud" && (config?.vps?.configured === true || Boolean(bot.vpsAlias));
}

/** A cloud or virtual machine that is this bot's, chosen for it or used in the conversation it shows now. */
export function hasOwnComputer(bot: Pick<Bot, "computer" | "vpsAlias" | "threadId" | "tasks">, config: Parameters<typeof ownsCloudDesktop>[1]): boolean {
  const usedNow = bot.tasks?.find((task) => task.threadId === bot.threadId)?.surface;
  return [bot.computer, usedNow].some((place) => place === "vm" || (place === "cloud" && ownsCloudDesktop({ ...bot, computer: place }, config)));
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
