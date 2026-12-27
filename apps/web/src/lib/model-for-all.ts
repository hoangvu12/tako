import { offersModel, THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { modelSelectionForPick } from "@/lib/model-choices";
import { modelName } from "@/lib/simple-model-menu";
import type { Bot, InstanceInfo, ModelSelection } from "@/state/store";

export type DeviceModels = readonly InstanceInfo[] | "unanswered";
export type SaveAnswer = { saved: true } | { saved: false; reason: string };

export interface ModelPick {
  instance: InstanceInfo;
  model: string;
  variant?: string;
  pickedFrom: { device: string; models: readonly InstanceInfo[] };
}

export interface BotSave {
  bot: Bot;
  threadId: string;
  selection: ModelSelection;
}

export interface EveryBot {
  opened: { botId: string; threadId: string };
  bots: () => readonly Bot[];
  modelsOf: (device: string) => Promise<DeviceModels>;
  save: (change: BotSave) => Promise<SaveAnswer>;
  saveForNewBots: (device: string, selection: ModelSelection) => Promise<SaveAnswer>;
  closed: AbortSignal;
}

export type SwitchOutcome =
  | { result: "stopped"; text?: string }
  | { result: "answered"; text: string; anySaved: boolean; allSaved: boolean };

const deviceOf = (bot: Bot) => bot.device?.id ?? THIS_DEVICE;

export async function switchEveryBot(pick: ModelPick, every: EveryBot): Promise<SwitchOutcome> {
  const asked = new Map<string, DeviceModels>([[pick.pickedFrom.device, pick.pickedFrom.models]]);
  const unasked = () => [...new Set(every.bots().filter((bot) => !bot.deviceOffline).map(deviceOf))].filter((device) => !asked.has(device));
  for (let devices = unasked(); devices.length > 0 && !every.closed.aborted; devices = unasked()) {
    await Promise.all(devices.map(async (device) => { asked.set(device, await every.modelsOf(device)); }));
  }

  const bots = every.bots();
  const opened = bots.find((bot) => bot.id === every.opened.botId);
  if (opened?.deviceOffline) return { result: "stopped", text: t("model.picker.wentOffline", { device: opened.device?.name ?? "" }) };
  if (!opened || every.closed.aborted) return { result: "stopped" };

  const offers = (device: string) => {
    const models = asked.get(device);
    return device === pick.pickedFrom.device || (Array.isArray(models) && offersModel(models, pick.instance.instanceId, pick.model));
  };
  const changing = bots.filter((bot) => !bot.deviceOffline && offers(deviceOf(bot)));
  const left = bots.filter((bot) => !changing.includes(bot));
  const unanswered = left.filter((bot) => !bot.deviceOffline && asked.get(deviceOf(bot)) === "unanswered");
  const kept = left.filter((bot) => !unanswered.includes(bot));

  const picked = modelSelectionForPick(opened.modelSelection, pick.instance, pick.model);
  if (pick.variant !== undefined) picked.variant = pick.variant;
  const changes = changing.map((bot): BotSave => ({ bot, threadId: bot === opened ? every.opened.threadId : bot.threadId, selection: keepingOwnFastMode(bot.modelSelection, picked) }));

  const forNewBots: ModelSelection = { instanceId: pick.instance.instanceId, model: pick.model, ...(pick.variant !== undefined ? { variant: pick.variant } : {}) };
  const [answers, newBots] = await Promise.all([
    Promise.all(changes.map(async (change) => ({ bot: change.bot, answer: await every.save(change) }))),
    Promise.all([...new Set(changing.map(deviceOf))].map((device) => every.saveForNewBots(device, forNewBots))),
  ]);

  const saved = answers.filter(({ answer }) => answer.saved).map(({ bot }) => bot);
  const stillReplying = (bot: Bot) => every.bots().some((now) => now.id === bot.id && now.busy);
  const refused = [
    ...answers.flatMap(({ bot, answer }) => (answer.saved ? [] : [{ bot, reason: answer.reason }])),
    ...unanswered.map((bot) => ({ bot, reason: bot.device ? t("model.picker.noAnswer", { device: bot.device.name }) : t("model.picker.noAnswerHere") })),
  ];
  const newBotsRefused = newBots.find((answer) => !answer.saved);
  const text = [
    ...(saved.length ? [switchedText(saved.map((bot) => ({ name: bot.name, busy: stillReplying(bot) })), modelName(pick.instance, pick.model, pick.variant), kept.length + refused.length === 0)] : []),
    ...(kept.length ? [t("model.picker.keptTheirs", { names: shortNames(kept) })] : []),
    ...[...Map.groupBy(refused, (one) => one.reason)].map(([reason, group]) => t("model.picker.notChanged", { names: shortNames(group.map((one) => one.bot)), reason })),
    ...(newBotsRefused ? [t("model.picker.newBotsNotSet", { reason: newBotsRefused.reason })] : []),
  ].map(asSentence).join(" ");
  return { result: "answered", text, anySaved: saved.length > 0, allSaved: refused.length === 0 && !newBotsRefused };
}

export async function levelForEveryBot(
  picked: { selection: ModelSelection; name: string; opened: { botId: string; threadId: string } },
  bots: readonly Bot[],
  save: (change: BotSave) => Promise<SaveAnswer>,
): Promise<{ text: string; anySaved: boolean }> {
  const { effort, instanceId, model } = picked.selection;
  const onIt = bots.filter((bot) => !bot.deviceOffline && bot.modelSelection.instanceId === instanceId && bot.modelSelection.model === model);
  const answers = await Promise.all(onIt.map(async (bot) => {
    const { effort: _effort, ...rest } = bot.modelSelection;
    const selection = effort ? { ...rest, effort } : rest;
    return { bot, answer: await save({ bot, threadId: bot.id === picked.opened.botId ? picked.opened.threadId : bot.threadId, selection }) };
  }));
  const saved = answers.filter(({ answer }) => answer.saved).map(({ bot }) => bot);
  const refused = answers.flatMap(({ bot, answer }) => (answer.saved ? [] : [{ bot, reason: answer.reason }]));
  const text = [
    ...(saved.length ? [switchedText(saved.map((bot) => ({ name: bot.name, busy: Boolean(bot.busy) })), picked.name, saved.length === bots.length)] : []),
    ...[...Map.groupBy(refused, (one) => one.reason)].map(([reason, group]) => t("model.picker.notChanged", { names: shortNames(group.map((one) => one.bot)), reason })),
  ].map(asSentence).join(" ");
  return { text, anySaved: saved.length > 0 };
}

function keepingOwnFastMode(own: ModelSelection, picked: ModelSelection): ModelSelection {
  const staysOnItsModel = own.instanceId === picked.instanceId && own.model === picked.model;
  return own.fastMode && staysOnItsModel ? { ...picked, fastMode: true } : picked;
}

const NAMED = 4;

function shortNames(bots: ReadonlyArray<Pick<Bot, "name">>): string {
  const names = bots.slice(0, NAMED).map((one) => one.name).join(", ");
  return bots.length > NAMED ? t("model.picker.namesMore", { names, count: bots.length - NAMED }) : names;
}

const asSentence = (text: string, _at: number, all: readonly string[]) => (all.length === 1 || /[.!?…。]$/.test(text) ? text : `${text}.`);

export function switchedText(saved: ReadonlyArray<{ name: string; busy: boolean }>, model: string, everyone: boolean): string {
  if (saved.length === 1) return everyone ? t("model.picker.allNowUseOne", { model }) : t("model.picker.nowUses", { name: saved[0]!.name, model });
  const busy = saved.filter((one) => one.busy).length;
  return [t(everyone ? "model.picker.allNowUseNamed" : "model.picker.someNowUseNamed", { count: saved.length, model, names: shortNames(saved) }), ...(busy === 1 ? [t("model.picker.afterReply.one")] : busy ? [t("model.picker.afterReply", { count: busy })] : [])].join(" ");
}
