import { offersModel, THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { modelSelectionForPick } from "@/lib/model-choices";
import { modelName } from "@/lib/simple-model-menu";
import { currentTaskBot, type Bot, type InstanceInfo, type ModelSelection } from "@/state/store";
import { approvalModeFor, modelSwitchNeedsAsk } from "../../../../packages/shared/approval-mode";

export type DeviceModels = readonly InstanceInfo[] | "unanswered";
/** Why a save was refused, or null once it is saved. */
export type Refusal = string | null;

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
  resetsApproval: boolean;
}

export interface EveryBot {
  opened: { botId: string; threadId: string };
  bots: () => readonly Bot[];
  modelsOf: (device: string) => Promise<DeviceModels>;
  save: (change: BotSave) => Promise<Refusal>;
  saveForNewBots: (device: string, selection: ModelSelection) => Promise<Refusal>;
  closed: AbortSignal;
}

export type SwitchOutcome =
  | { result: "needsConfirm" }
  | { result: "stopped"; text?: string }
  | { result: "answered"; text: string; anySaved: boolean; allSaved: boolean };

const deviceOf = (bot: Bot) => bot.device?.id ?? THIS_DEVICE;

export async function switchEveryBot(pick: ModelPick, every: EveryBot, confirmed: boolean): Promise<SwitchOutcome> {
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
  const left = bots.filter((bot) => !changing.includes(bot) && !bot.teamBot);
  const unanswered = left.filter((bot) => !bot.deviceOffline && asked.get(deviceOf(bot)) === "unanswered");
  const kept = left.filter((bot) => !unanswered.includes(bot));

  const changes = changing.map((bot) => changeFor(bot, bot === opened ? every.opened.threadId : bot.threadId, pick, asked.get(deviceOf(bot))));
  if (!confirmed && changes.some((change) => change.resetsApproval)) return { result: "needsConfirm" };

  const forNewBots: ModelSelection = { instanceId: pick.instance.instanceId, model: pick.model, ...(pick.variant !== undefined ? { variant: pick.variant } : {}) };
  const [answers, newBots] = await Promise.all([
    Promise.all(changes.map(async (change) => ({ bot: change.bot, refusal: await every.save(change) }))),
    Promise.all([...new Set(changing.map(deviceOf))].map((device) => every.saveForNewBots(device, forNewBots))),
  ]);

  const saved = answers.filter((answer) => answer.refusal === null).map((answer) => answer.bot);
  const stillReplying = (bot: Bot) => every.bots().some((now) => now.id === bot.id && now.busy);
  const refused = [
    ...answers.flatMap(({ bot, refusal }) => (refusal === null ? [] : [{ bot, reason: refusal }])),
    ...unanswered.map((bot) => ({ bot, reason: bot.device ? t("model.picker.noAnswer", { device: bot.device.name }) : t("model.picker.noAnswerHere") })),
  ];
  const newBotsRefusal = newBots.find((refusal) => refusal !== null);
  const text = [
    ...(saved.length ? [switchedText(saved.map((bot) => ({ name: bot.name, busy: stillReplying(bot) })), modelName(pick.instance, pick.model, pick.variant), kept.length + refused.length === 0)] : []),
    ...(kept.length ? [t("model.picker.keptTheirs", { names: shortNames(kept) })] : []),
    ...[...Map.groupBy(refused, (one) => one.reason)].map(([reason, group]) => t("model.picker.notChanged", { names: shortNames(group.map((one) => one.bot)), reason })),
    ...(newBotsRefusal ? [t("model.picker.newBotsNotSet", { reason: newBotsRefusal })] : []),
  ].map(asSentence).join(" ");
  return { result: "answered", text, anySaved: saved.length > 0, allSaved: refused.length === 0 && !newBotsRefusal };
}

function changeFor(bot: Bot, threadId: string, { instance, model, variant }: ModelPick, there: DeviceModels | undefined): BotSave {
  const selection = modelSelectionForPick(bot.modelSelection, instance, model);
  if (variant !== undefined) selection.variant = variant;
  const driverOf = (instanceId: string) => (Array.isArray(there) ? (there as readonly InstanceInfo[]).find((one) => one.instanceId === instanceId)?.driverKind : undefined);
  const resetsApproval = [currentTaskBot(bot, threadId), bot]
    .some((target) => modelSwitchNeedsAsk(approvalModeFor(target), driverOf(target.modelSelection.instanceId), instance.driverKind));
  return { bot, threadId, selection, resetsApproval };
}

const NAMED = 4;

function shortNames(bots: ReadonlyArray<Pick<Bot, "name">>): string {
  const names = bots.slice(0, NAMED).map((one) => one.name).join(", ");
  return bots.length > NAMED ? t("model.picker.namesMore", { names, count: bots.length - NAMED }) : names;
}

const asSentence = (text: string, _at: number, all: readonly string[]) => (all.length === 1 || /[.!?…。]$/.test(text) ? text : `${text}.`);

/** Which bots a pick for every bot switched, by name, and which of them switch once their current reply ends. */
export function switchedText(saved: ReadonlyArray<{ name: string; busy: boolean }>, model: string, everyone: boolean): string {
  if (saved.length === 1) return everyone ? t("model.picker.allNowUseOne", { model }) : t("model.picker.nowUses", { name: saved[0]!.name, model });
  const busy = saved.filter((one) => one.busy).length;
  return [t(everyone ? "model.picker.allNowUseNamed" : "model.picker.someNowUseNamed", { count: saved.length, model, names: shortNames(saved) }), ...(busy === 1 ? [t("model.picker.afterReply.one")] : busy ? [t("model.picker.afterReply", { count: busy })] : [])].join(" ");
}
