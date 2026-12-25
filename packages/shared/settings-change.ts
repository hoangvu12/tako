import { appSetting, type AppSetting, type SettingLabel } from "./app-settings-list.ts";
import { onlyComputer } from "./computers.ts";

export const SETTINGS_ALLOW_KEY = "tako:settings";

export interface SettingChange {
  setting: string;
  owner?: { id: string; name: string };
  otherDevice?: { id: string; name: string };
  from: unknown;
  to: unknown;
  fromName?: string;
  toName?: string;
  failure?: string;
  everyChat?: true;
  chatModel?: { threadId: string; modelSelection: unknown };
}

export interface SettingsChange {
  rows: SettingChange[];
  byBotId: string;
  leavesBehind?: string;
  applied?: true;
  cannotUndo?: true;
}

export interface SettingWords {
  label(key: SettingLabel, params?: { device: string } | { value: string }): string;
  model?(id: string): string;
  language?(code: string): string;
}

export const settingLabel = (row: SettingChange, words: SettingWords): string =>
  words.label(appSetting(row.setting)!.label as SettingLabel, { device: row.otherDevice?.name ?? words.label("vpsLink.device.computer") });

export function settingInTitle(row: SettingChange, words: SettingWords): string | undefined {
  const { inTitle } = appSetting(row.setting)!;
  return inTitle && words.label(inTitle as SettingLabel);
}

export function settingGroup(row: SettingChange, words: SettingWords): string {
  const settingsPage = appSetting(row.setting)?.settingsPage;
  return row.owner?.name ?? [settingsPage && words.label(settingsPage as SettingLabel), row.otherDevice?.name].filter(Boolean).join(" · ");
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === ""
  || (typeof value === "object" && value !== null && (value as { enabled?: unknown }).enabled === false);

function modelsOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(modelsOf);
  const { model, backup } = value as { model?: unknown; backup?: unknown };
  return typeof model === "string" ? [model] : backup ? modelsOf(backup) : [];
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function settingValue(row: SettingChange, side: "from" | "to", words: SettingWords): string {
  const value = valueInWords(row, side, words);
  return side === "to" && row.everyChat ? words.label("settingsCard.everyChat", { value }) : value;
}

function valueInWords(row: SettingChange, side: "from" | "to", words: SettingWords): string {
  const { shows, whenUnset, emptyLabel } = appSetting(row.setting) as AppSetting;
  const value = row[side] ?? whenUnset;
  if (shows === "switch") return words.label(value === true ? "botPanel.sheet.on" : "botPanel.sheet.off");
  if (isEmpty(value)) return words.label((emptyLabel ?? "botPanel.none") as SettingLabel);
  if (Array.isArray(value) && !value.length) return words.label("botPanel.none");
  const name = row[`${side}Name`];
  if (name) return name;
  if (shows === "model") return modelsOf(value).map((model) => words.model?.(model) ?? model).join(", ");
  if (shows === "language") return words.language?.(String(value)) ?? String(value);
  if (shows === "capitalized") return capital(String(value));
  if (typeof shows !== "object") return typeof value === "string" ? value : JSON.stringify(value);
  const label = shows[String(value)] ?? (onlyComputer(String(value)) ? "botPanel.useComputer.removed" : undefined);
  return label ? words.label(label as SettingLabel) : capital(String(value));
}

export const isLongSetting = (row: SettingChange): boolean => appSetting(row.setting)?.shows === "long";

const longText = (value: unknown): string[] => {
  const text = typeof value === "string" ? value : value === null || value === undefined ? "" : JSON.stringify(value, null, 2);
  return text ? text.split("\n") : [];
};

export interface ChangedLine { line: string; is: "same" | "added" | "removed" }

export function changedLines(row: Pick<SettingChange, "from" | "to">): ChangedLine[] {
  const before = longText(row.from), after = longText(row.to);
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const old = before.slice(start, before.length - end), now = after.slice(start, after.length - end);
  const same = (line: string): ChangedLine => ({ line, is: "same" });
  return [...before.slice(0, start).map(same), ...middle(old, now), ...before.slice(before.length - end).map(same)];
}

const MOST_COMPARED = 400;

function middle(old: string[], now: string[]): ChangedLine[] {
  const removed = (line: string): ChangedLine => ({ line, is: "removed" }), added = (line: string): ChangedLine => ({ line, is: "added" });
  if (old.length > MOST_COMPARED || now.length > MOST_COMPARED) return [...old.map(removed), ...now.map(added)];
  const kept = Array.from({ length: old.length + 1 }, () => Array.from({ length: now.length + 1 }, () => 0));
  for (let a = old.length - 1; a >= 0; a--) {
    for (let b = now.length - 1; b >= 0; b--) kept[a]![b] = old[a] === now[b] ? kept[a + 1]![b + 1]! + 1 : Math.max(kept[a + 1]![b]!, kept[a]![b + 1]!);
  }
  const lines: ChangedLine[] = [];
  let a = 0, b = 0;
  while (a < old.length || b < now.length) {
    if (a < old.length && b < now.length && old[a] === now[b]) { lines.push({ line: old[a]!, is: "same" }); a++; b++; }
    else if (b >= now.length || (a < old.length && kept[a + 1]![b]! >= kept[a]![b + 1]!)) lines.push(removed(old[a++]!));
    else lines.push(added(now[b++]!));
  }
  return lines;
}

export const canUndoSettings = (change: SettingsChange): boolean => change.applied === true && !change.cannotUndo
  && change.rows.some((row) => !row.failure)
  && change.rows.every((row) => row.failure || (row.from !== undefined && !appSetting(row.setting)?.cannotUndoBecause));
