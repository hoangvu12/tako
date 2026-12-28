import { z } from "zod";

import { CONFIG_SETTINGS, flat } from "../../../../packages/shared/app-settings-list.ts";
import type { Action } from "../../action-catalog/action.ts";
import { action, answers, each, no, person } from "./answers.ts";

const objectIn = (field: z.ZodType): z.ZodObject | null => {
  if (field instanceof z.ZodOptional || field instanceof z.ZodNullable) return objectIn(field.unwrap() as z.ZodType);
  return field instanceof z.ZodObject ? field : null;
};

export function sets(action: Pick<Action, "input">, setting: string): boolean {
  let at: z.ZodObject | null = action.input;
  for (const part of setting.split(".")) {
    if (!at) return true;
    const field = at.shape[part] as z.ZodType | undefined;
    if (!field) return false;
    at = objectIn(field);
  }
  return true;
}

export const settingWays = (): string[] => flat("setting", CONFIG_SETTINGS).map(([id]) => id);

export function settingsActionsChange<One extends Pick<Action, "input" | "path" | "method" | "personOnly">>(ways: readonly string[], actions: readonly One[]): Map<string, One[]> {
  const changing = actions.filter(({ method, path }) => method !== "GET" && path === "/api/config");
  return new Map(ways.flatMap((way) => {
    const doing = changing.filter((one) => sets(one, way.replace(/^setting\./, "")));
    const persons = doing.filter((one) => one.personOnly);
    return doing.length ? [[way, persons.length ? persons : doing] as const] : [];
  }));
}

export const SETTING_ANSWERS = answers(
  [person({ place: "connections" }, "goes with a key the person types"), ["setting.anthropic.url"]],
  [person({ place: "voice" }, "goes with a key the person types"), ["setting.voice.ownServerModel", "setting.voice.ownServerUrl"]],
  [person({ place: "permissions" }, "the person's own rules, which they edit on the page; a bot proposes one on a card with permissions.propose-rule"), ["setting.permissions.rules"]],
  [action("main-bot.set"), ["setting.mainBotId"]],
  [action("live.settings"), each(`
    setting.voice.callService
    setting.voice.dictationHears
    setting.voice.idleMinutes
    setting.voice.language
    setting.voice.models
    setting.voice.pause
    setting.voice.readTypedReplies
    setting.voice.words`)],
  [action("live.preset-use"), ["setting.voice.callPreset"]],
  [action("live.preset-save"), ["setting.voice.presets"]],
  [person({ place: "voice" }, "which agent in their ElevenLabs account takes calls"), ["setting.voice.elevenLabsOwn", "setting.voice.elevenLabsTako", "setting.voice.elevenLabsUses"]],
  [no("a list with Actions of its own"), ["setting.instances", "setting.mcpServers"]],
  [no("changed at an address of its own, /api/settings/custom-domain"), ["setting.customDomain"]],
  [no("the server's copy of what tako.voice-input.v1 holds, which has its own lines"), ["setting.voiceInput"]],
  [no("the app writes it down as it goes"), ["setting.defaultModelChosen", "setting.onboarding"]],
  [no("no screen changes it; it is only in the config file"), each(`
    setting.cliStartup
    setting.context
    setting.decisions
    setting.features.agentsToolBridge
    setting.features.llmThreadTitles
    setting.features.oneControlTool
    setting.features.replySources
    setting.features.routineWakeAgain
    setting.features.showToolCalls
    setting.features.smartSetupChoices
    setting.helper
    setting.loopGuard
    setting.mcp
    setting.threads`)],
);
