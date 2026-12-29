import type { LocaleKey } from "@/locales";
import type { InstanceInfo } from "@/state/store";
import type { OptionCardData } from "../../../../packages/shared/wire";
import { isLongSetting, settingInTitle, settingLabel, settingValue, type SettingChange, type SettingsChange, type SettingWords } from "../../../../packages/shared/settings-change";
import { localeChoices } from "@/locales";
import { namingBots, type EventLine } from "./event-of";
import { t } from "./i18n";
import { lowerFirst } from "./lower-first";
import { modelName } from "./model-label";

export const settingWords = (instances: readonly InstanceInfo[]): SettingWords => ({
  label: (key: LocaleKey, params) => t(key, params),
  model: (id) => modelName(id, instances),
  language: (code) => localeChoices.find((choice) => choice.code === code)?.label ?? code,
});

export function settingsTitle({ rows, applied }: SettingsChange, words: SettingWords): string {
  if (rows.length > 1) return t(applied ? "server.settings.changed.many" : "server.settings.change.many", { count: rows.length });
  const row = rows[0]!, setting = settingInTitle(row, words) ?? lowerFirst(settingLabel(row, words));
  if (row.to === true) return t(applied ? "settingsCard.turnedOn" : "settingsCard.turnOn", { setting });
  if (row.to === false) return t(applied ? "settingsCard.turnedOff" : "settingsCard.turnOff", { setting });
  return t(applied ? "server.settings.changed.one" : "server.settings.change.one", { setting });
}

export const movedRows = ({ rows }: SettingsChange, words: SettingWords): SettingChange[] =>
  rows.filter((row) => row.failure || row.from === undefined || isLongSetting(row) || settingValue(row, "from", words) !== settingValue(row, "to", words));

export const changedOnManyBots = (rows: readonly SettingChange[]): boolean =>
  rows.length > 1 && rows.every((row) => row.owner && row.setting === rows[0]!.setting);

function onlyInstructions({ rows, applied }: SettingsChange): SettingChange | undefined {
  return applied && rows.length === 1 && rows[0]!.setting === "bot.soul" && rows[0]!.owner && !rows[0]!.failure ? rows[0] : undefined;
}

const namedOwner = ({ id, name }: NonNullable<SettingChange["owner"]>) => ({ botId: id, name });

export function changedSettingsLine(change: SettingsChange, words: SettingWords): EventLine {
  const slid = { icon: { kind: "glyph", name: "sliders" }, arrow: true } as const;
  const plain = (said: string): EventLine => ({ ...slid, words: said, ring: false, tone: "quiet" });
  const moved = movedRows(change, words), worked = moved.filter((row) => !row.failure), applied = change.applied === true;
  const noneWorked = applied && moved.length > 0 && worked.length === 0, rows = noneWorked ? moved : worked, first = rows[0];
  const instructions = onlyInstructions(change);
  if (instructions) return namingBots("chat.line.instructionsUpdated", [namedOwner(instructions.owner!)], { arrow: true });
  if (!first?.owner || (rows.length > 1 && !changedOnManyBots(rows))) return plain(noneWorked ? t("settingsCard.failed") : settingsTitle(rows.length ? { ...change, rows } : change, words));
  const setting = settingLabel(first, words);
  if (!noneWorked && rows.length === 1 && typeof first.to === "boolean" && settingInTitle(first, words)) return namingBots("chat.line.forBot", [namedOwner(first.owner)], slid, { line: settingsTitle({ ...change, rows }, words) });
  if (rows.length === 1) return namingBots(noneWorked ? "chat.line.settingNotChangedFor" : applied ? "chat.line.settingChangedFor" : "chat.line.settingChangeFor", [namedOwner(first.owner)], slid, { setting });
  return plain(t(noneWorked ? "chat.line.settingNotChangedOn" : applied ? "chat.line.settingChangedOn" : "chat.line.settingChangeOn", { setting, count: rows.length }));
}

export function settledSettings(card: Pick<OptionCardData, "settingsChange" | "profileRequest" | "modelRequest" | "autoApplied">): SettingsChange | undefined {
  if (card.settingsChange) return card.settingsChange;
  const profile = card.profileRequest, model = card.modelRequest;
  if (profile) {
    const owner = { id: profile.targetBotId, name: profile.targetName };
    const rows = Object.entries(profile.changes).map(([field, to]): SettingChange => ({ setting: `bot.${field}`, owner, from: profile.before[field as keyof typeof profile.before], to }));
    return { rows, byBotId: profile.botId, applied: true, ...(card.autoApplied && profile.undo ? {} : { cannotUndo: true }) };
  }
  if (!model) return undefined;
  const owner = { id: model.targetBotId, name: model.targetName };
  return { rows: [{ setting: "bot.modelSelection", owner, from: model.before, to: model.selection }], byBotId: model.botId, applied: true, ...(card.autoApplied ? {} : { cannotUndo: true }) };
}
