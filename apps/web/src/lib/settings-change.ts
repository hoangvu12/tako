import type { LocaleKey } from "@/locales";
import type { InstanceInfo } from "@/state/store";
import type { OptionCardData } from "../../../../packages/shared/wire";
import { SETTINGS_ALLOW_KEY, settingInTitle, settingLabel, type SettingChange, type SettingsChange, type SettingWords } from "../../../../packages/shared/settings-change";
import { localeChoices } from "@/locales";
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

export const allowedName = (key: string): string => key === SETTINGS_ALLOW_KEY ? t("settingsCard.allowed") : key;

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
