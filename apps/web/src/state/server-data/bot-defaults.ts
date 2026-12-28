import { apiOf } from "@/lib/device-api";
import { t } from "@/lib/i18n";
import type { NewBotDefaults } from "../../../../../packages/shared/new-bot-defaults";
import type { EffortLevel } from "../../../../../packages/shared/wire";
import type { api } from "../api";
import { useStore, type InstanceInfo, type ModelSelection } from "../store";
import { aiStatesOf } from "./ai-apps";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

export interface BotDefaultsAnswer {
  defaults: NewBotDefaults;
  modelSelection: ModelSelection;
  suggestedName: string;
}
interface KeptDefaults extends BotDefaultsAnswer {
  justPicked?: { effort: EffortLevel | undefined };
}

export function startingTemplate(answer: BotDefaultsAnswer, named: boolean): NewBotDefaults {
  const template = structuredClone(answer.defaults);
  const selection = template.profile.modelSelection;
  if (!selection || (selection.instanceId === "" && selection.model === "")) template.profile.modelSelection = answer.modelSelection;
  if (named) template.profile.name = template.profile.name?.trim() || answer.suggestedName;
  return template;
}

const PATH = "/api/bot-defaults";
const SETTINGS_CHANGED_WHILE_IT_WAS_OFFLINE_SEND_NO_EVENT_MS = 60_000;
const defaultsWith = (listed: readonly InstanceInfo[]): Read<KeptDefaults> => ({
  path: PATH,
  due: { on: ["config", "settings"], afterMs: SETTINGS_CHANGED_WHILE_IT_WAS_OFFLINE_SEND_NO_EVENT_MS },
  answer: (body) => body as BotDefaultsAnswer,
  workedOutFrom: aiStatesOf(listed),
});

export const askBotDefaults = (request: typeof api): Promise<BotDefaultsAnswer> => request<BotDefaultsAnswer>(PATH);

export function useBotDefaults(): Shown<BotDefaultsAnswer> {
  const { state } = useStore();
  return useRead(defaultsWith(state.instances));
}

export function useNewestBotDefaults(): () => Promise<BotDefaultsAnswer> {
  const { value, isNewest } = useBotDefaults();
  const device = useAskedDevice();
  return async () => (value && isNewest ? value : askBotDefaults(apiOf(device)));
}

export interface NewBotModel extends Pick<Shown<unknown>, "failed" | "askAgain"> {
  selection: ModelSelection | null;
  notSaved: string | undefined;
  pick(selection: ModelSelection): void;
}

export function useNewBotModel(): NewBotModel {
  const { state } = useStore();
  const read = defaultsWith(state.instances);
  const { value, failed, askAgain } = useRead(read);
  const saves = useChanges(read, "config", t("settings.newBotModel.error"));
  const effort = value?.justPicked ? value.justPicked.effort : state.config?.newBots?.effort;
  const saved = value && startingTemplate(value, false).profile.modelSelection;
  return {
    selection: saved ? { ...saved, ...(effort ? { effort } : {}) } : null,
    failed,
    askAgain,
    notSaved: saves.failed("model"),
    pick: ({ effort: nextEffort, ...next }) => void saves.save({
      of: "model", path: "/api/config", method: "PATCH", undoable: true,
      body: { defaultModelSelection: next, ...(nextEffort !== effort ? { newBots: { effort: nextEffort ?? null } } : {}) },
      applied: (kept) => ({ ...kept, modelSelection: next, justPicked: { effort: nextEffort } }),
    }),
  };
}
