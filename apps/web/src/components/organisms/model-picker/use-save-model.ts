import { useContext, useEffect, useRef, useState } from "react";

import { say, type ToastTone } from "@/components/molecules/Toasts";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { levelForEveryBot, switchEveryBot, type BotSave, type DeviceModels, type ModelPick, type SaveAnswer } from "@/lib/model-for-all";
import { modelSelectionForPick } from "@/lib/model-choices";
import { friendlyError } from "@/lib/plain-error";
import { modelName } from "@/lib/simple-model-menu";
import { starKey } from "@/lib/starred-models";
import { useAiAppsOfAnyComputer } from "@/state/server-data/far-computer";
import { useStore, type Bot, type InstanceInfo, type ModelSelection } from "@/state/store";
import { StoreRefContext } from "@/state/store-ref-context";
import type { EffortLevel } from "../../../../../../packages/shared/wire";
import { effortLabel } from "./PickerThinking";

export const sayAboutTheModel = (text: string, tone?: ToastTone) => say(text, { kind: "model", tone });

const onlineDevicesBeside = (bot: Bot, bots: readonly Bot[]): string[] =>
  [...new Set(bots.filter((one) => one.device?.id !== bot.device?.id && !one.deviceOffline).map((one) => one.device?.id ?? THIS_DEVICE))];

type AfterSaving = (isSaved: boolean) => void;

export function useSaveModel({ bot, threadId, selection, active, forEveryBot, updatesBotDefault, hasBackup }: {
  bot: Bot;
  threadId: string | undefined;
  selection: ModelSelection;
  active: InstanceInfo | undefined;
  forEveryBot: boolean;
  updatesBotDefault: boolean;
  hasBackup: boolean;
}) {
  const { state, dispatch } = useStore();
  const working = Boolean(bot.busy);
  const opened = { botId: bot.id, threadId: threadId ?? bot.threadId };
  const [waitingStarKey, setWaitingStarKey] = useState<string | null>(null);

  const aiAppsOf = useAiAppsOfAnyComputer();
  const modelsOf = (device: string): Promise<DeviceModels> => aiAppsOf(device).catch(() => "unanswered" as const);
  const otherDevices = JSON.stringify(onlineDevicesBeside(bot, state.bots));
  useEffect(() => {
    if (forEveryBot) (JSON.parse(otherDevices) as string[]).forEach(modelsOf);
  }, [forEveryBot, otherDevices]);

  const storeRef = useContext(StoreRefContext);
  const latestBots = useRef(() => state.bots);
  latestBots.current = () => storeRef?.state().bots ?? state.bots;
  const runForAll = useRef<AbortController | null>(null);
  useEffect(() => {
    if (bot.deviceOffline) runForAll.current?.abort();
    return () => runForAll.current?.abort();
  }, [bot.id, bot.deviceOffline]);

  const saveAsBotModel = ({ bot: one, threadId: thread, selection: next }: BotSave) => new Promise<SaveAnswer>((onSettled) => {
    dispatch({ type: "setModel", botId: one.id, threadId: thread, updateBotDefault: true, selection: next, onSettled, ...(one.busy ? { nextTurn: true } : {}) });
  });

  const saveForEveryBot = async (picked: ModelPick, after: AfterSaving) => {
    const run = new AbortController();
    runForAll.current = run;
    setWaitingStarKey(starKey(picked.instance.instanceId, picked.model, picked.variant));
    const outcome = await switchEveryBot(picked, {
      opened,
      bots: () => latestBots.current(),
      modelsOf,
      save: saveAsBotModel,
      saveForNewBots: (device, defaultModelSelection) => apiOf(device)("/api/config", { method: "PATCH", body: JSON.stringify({ defaultModelSelection }) })
        .then(() => ({ saved: true as const }), (error: unknown) => ({ saved: false as const, reason: friendlyError(error) })),
      closed: run.signal,
    });
    setWaitingStarKey(null);
    if (outcome.result === "stopped") {
      if (!outcome.text) return;
      sayAboutTheModel(outcome.text, "error");
      return after(false);
    }
    if (run.signal.aborted && !outcome.allSaved) dispatch({ type: "error", message: outcome.text });
    else sayAboutTheModel(outcome.text, outcome.anySaved ? "done" : "error");
    if (!run.signal.aborted) after(outcome.anySaved);
  };

  const savePick = ({ instance, model, variant }: Pick<ModelPick, "instance" | "model" | "variant">, everyBot: boolean, after: AfterSaving, says?: string) => {
    if (everyBot) return void saveForEveryBot({ instance, model, variant, pickedFrom: { device: bot.device?.id ?? THIS_DEVICE, models: state.instances } }, after);
    const next = modelSelectionForPick(selection, instance, model);
    if (variant !== undefined) next.variant = variant;
    dispatch({ type: "setModel", ...opened, updateBotDefault: updatesBotDefault, selection: next, ...(working ? { nextTurn: true } : {}) });
    if (says) sayAboutTheModel(says);
    else if (working) sayAboutTheModel(t("model.picker.nextMessage", { model: modelName(instance, model, variant) }));
    after(true);
  };

  const followTheBot = (botModel: ModelSelection, name: string) => {
    dispatch({ type: "setModel", ...opened, updateBotDefault: false, selection: botModel, ...(working ? { nextTurn: true } : {}) });
    if (working) sayAboutTheModel(t("model.picker.nextMessage", { model: name }));
  };

  const saveLevel = (next: ModelSelection) => {
    dispatch({ type: "setModel", botId: bot.id, threadId, ...(threadId && updatesBotDefault && !hasBackup ? { updateBotDefault: true } : {}), selection: next, ...(working && threadId ? { nextTurn: true } : {}) });
  };
  const saveEffort = (effort: EffortLevel | undefined) => {
    const { effort: _was, ...model } = selection;
    const next = effort ? { ...model, effort } : model;
    if (!forEveryBot || hasBackup) return saveLevel(next);
    const name = `${modelName(active, selection.model)} · ${effort ? effortLabel(effort) : t("model.effort.default")}`;
    void levelForEveryBot({ selection: next, name, opened }, latestBots.current(), saveAsBotModel)
      .then(({ text, anySaved }) => sayAboutTheModel(text, anySaved ? "done" : "error"));
  };
  const saveVariant = (variant: string | undefined) => {
    const { effort: _effort, variant: _variant, ...model } = selection;
    saveLevel({ ...model, ...(variant !== undefined ? { variant } : {}) });
  };
  const toggleFast = () => {
    const { fastMode, ...slow } = selection;
    saveLevel(fastMode ? slow : { ...slow, fastMode: true });
  };
  return { waitingStarKey, savePick, followTheBot, saveEffort, saveVariant, toggleFast };
}
