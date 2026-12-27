import { randomUUID } from "node:crypto";

import { ADVANCED_FEATURES, advancedFeatureOn } from "../../../packages/shared/advanced-features.ts";
import { appSetting, CONFIG_SETTINGS, type DESKTOP_SETTINGS, type ListOf } from "../../../packages/shared/app-settings-list.ts";
import { TAKO_ACTION_CARD } from "../../../packages/shared/ask-first.ts";
import { ON_DEVICE_PARAM } from "../../../packages/shared/device-link.ts";
import { settingGroup, settingInTitle, settingLabel, settingValue, changedLines, isLongSetting, type SettingChange, type SettingsChange, type SettingWords } from "../../../packages/shared/settings-change.ts";
import type { OptionCardData, WireBot } from "../../../packages/shared/wire.ts";
import type { Action } from "../action-catalog/action.ts";
import type { AppConfig } from "../config.ts";
import { DESKTOP_APP_COMMANDS } from "../desktop-app.ts";
import { DESKTOP, SCREEN_PATH, SETTINGS_BY_PATH, writesOf } from "../action-catalog/settings-at.ts";
import { OWNER, type RouteAnswer, type RouteCall } from "../answer-as.ts";
import { allowsMoreComputers } from "../../../packages/shared/computers.ts";
import { allowedByPerson, type RequestAuth } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";

export interface SettingStep { action: Action; input: Record<string, unknown>; device?: { id: string; name: string } }
export type Refused = { error: string; stale?: true };

class SettingUnread extends Error {
  readonly status: number;
  constructor(status: number, body: unknown) {
    super(String((body as { error?: unknown } | null)?.error ?? `Reading what it is now answered ${status}.`));
    this.status = status;
  }
}

export interface SettingsCardsDeps {
  answer(auth: RequestAuth, call: RouteCall): Promise<RouteAnswer>;
  nameOf(kind: "bot" | "device" | "computer", id: string): string | undefined;
}

const BOTS = "/api/bots?messages=0";
const NOT_A_VALUE = new Set(["id", "botId", "keepThreadModels", "nextTurn", "applyToAllThreads", "acknowledgePeerScope"]);
const MOVES = new Set(["home.home", "bot-device.deviceId"]);
export const finishesAfterItsAnswer = (row: Pick<SettingChange, "setting">) => MOVES.has(row.setting);
export const finishingAfterTheirAnswerLast = <Item>(items: readonly Item[], rowOf: (item: Item) => SettingChange): Item[] =>
  [false, true].flatMap((after) => items.filter((item) => finishesAfterItsAnswer(rowOf(item)) === after));

export const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const at = (value: unknown, path: readonly string[]): unknown => path.reduce<unknown>((inner, key) => (inner as Record<string, unknown> | undefined)?.[key], value);

const CONFIG_LIST: ListOf<AppConfig> = CONFIG_SETTINGS;

type DesktopPut = Extract<(typeof DESKTOP_APP_COMMANDS)[keyof typeof DESKTOP_APP_COMMANDS], { method: "PUT" }>;
type FullyListedDesktopPath<Command extends DesktopPut = DesktopPut> = Command extends { path: `/api/desktop-app/${infer Name}`; fields: infer Fields }
  ? Name extends keyof typeof DESKTOP_SETTINGS ? [keyof Fields] extends [keyof (typeof DESKTOP_SETTINGS)[Name]] ? Command["path"] : never : never
  : never;
const DESKTOP_PATHS: ReadonlySet<string> = new Set(Object.values(DESKTOP_APP_COMMANDS).filter((command): command is DesktopPut => command.method === "PUT").map(({ path }): FullyListedDesktopPath => path));

function configRows(input: Record<string, unknown>): Array<[string, unknown]> {
  return Object.entries(input).flatMap(([group, value]) => {
    const listed: object | undefined = CONFIG_LIST[group as keyof AppConfig];
    return listed && "fields" in listed ? Object.entries(value as object).map(([name, inner]): [string, unknown] => [`config.${group}.${name}`, inner]) : [[`config.${group}`, value]];
  });
}

function settingsOf({ action, input }: SettingStep): Array<Pick<SettingChange, "setting" | "to"> & { ofId?: string }> | null {
  if (action.method === "GET") return null;
  const values = Object.fromEntries(Object.entries(input).filter(([name]) => !NOT_A_VALUE.has(name)));
  const named = (prefix: string, ofId?: unknown) => Object.entries(values).map(([name, to]) => ({ setting: `${prefix}.${name}`, to, ...(typeof ofId === "string" ? { ofId } : {}) }));
  const { store, idField } = SETTINGS_BY_PATH[action.path] ?? {};
  const found = store === "config" ? configRows(values).map(([setting, to]) => ({ setting, to }))
    : store === "screen" ? [{ setting: `screen.${String(input.name)}`, to: input.value }]
    : store === "main-bot" ? [{ setting: "main-bot.botId", to: input.botId }]
    : store ? named(store, idField && input[idField])
    : DESKTOP_PATHS.has(action.path) ? named(`desktop.${action.path.slice(DESKTOP.length)}`)
    : [];
  return found.length && found.every(({ setting }) => appSetting(setting)) ? found : null;
}

export const isAlreadySo = (row: SettingChange): boolean => !row.everyChat && same(row.from, row.to);

export const changesWhatTheBotMayDo = (rows: readonly SettingChange[]): boolean => rows.some((row) => appSetting(row.setting)?.alwaysAsks);
export const allowMoreComputers = (rows: readonly SettingChange[]): boolean =>
  rows.some(({ setting, from, to }) => setting === "bot.computer" && allowsMoreComputers(from as string | null | undefined, to as string | null));
export const changesPermissions = ({ setting }: SettingChange): boolean => setting === "bot.approvalMode";
const thatWentThrough = (rows: readonly SettingChange[]) => rows.filter((row) => !row.failure);
export const putBackRows = (rows: readonly SettingChange[]): SettingChange[] =>
  thatWentThrough(rows).map(({ from, to, fromName, toName, ...row }) => ({ ...row, from: to, to: from, ...(toName ? { fromName: toName } : {}), ...(fromName ? { toName: fromName } : {}) }));

export function createSettingsCards(deps: SettingsCardsDeps) {
  function reader(auth: RequestAuth) {
    const answers = new Map<string, Promise<unknown>>();
    const read = (path: string, device?: string, method: "GET" | "PUT" = "GET") => {
      const url = device ? `${path}${path.includes("?") ? "&" : "?"}${ON_DEVICE_PARAM}=${encodeURIComponent(device)}` : path;
      const known = answers.get(url);
      if (known) return known;
      const call = { method, path: url, ...(method === "PUT" ? { body: { bytes: Buffer.from("{}"), type: "application/json" } } : {}) };
      const answer = deps.answer(auth, call).then(({ status, body }) => {
        if (status !== 200) throw new SettingUnread(status, body);
        return body;
      });
      answers.set(url, answer);
      return answer;
    };
    const rowOf = async (path: string, list: string, id: string, device?: string) => (at(await read(path, device), [list]) as Array<{ id: string; device?: { id: string } }> | undefined)?.find((row) => row.id === id);
    const botFromItsOwnDevice = async (id: string) => {
      const listed = await rowOf(BOTS, "bots", id);
      return listed?.device ? { ...await rowOf(BOTS, "bots", id, listed.device.id), device: listed.device } : listed;
    };
    async function saved(row: Pick<SettingChange, "setting" | "owner" | "otherDevice">): Promise<unknown> {
      const [store, ...path] = row.setting.split(".") as [string, ...string[]];
      if (store === "bot" && path[0] === "soul") return at(await read(`/api/bots/${row.owner!.id}/soul`), path);
      if (store === "bot") return at(await botFromItsOwnDevice(row.owner!.id), path);
      if (store === "bot-device") return at(await botFromItsOwnDevice(row.owner!.id), ["device", "id"]);
      if (store === "device") return at(await rowOf("/api/devices", "devices", row.owner!.id, row.otherDevice?.id), path);
      if (store === "home") return at(await read("/api/home", row.otherDevice?.id), path);
      if (store === "main-bot") return at(await read("/api/main-bot", row.otherDevice?.id), path);
      if (store === "instant-events") return at(await read("/api/instant-events", row.otherDevice?.id), path);
      if (store === "check-in") return at(await read("/api/check-in", row.otherDevice?.id), ["status", ...path]);
      if (store === "screen") return at(await read(SCREEN_PATH, row.otherDevice?.id), ["prefs", path[0]!, "value"]);
      if (row.setting === "config.newBotDefaults") return at(await read("/api/bot-defaults", row.otherDevice?.id), ["defaults"]);
      const advanced = ADVANCED_FEATURES.find(({ key }) => row.setting === `config.features.${key}`);
      if (advanced) return advancedFeatureOn((await read("/api/config", row.otherDevice?.id) as { features?: Record<string, boolean> } | undefined)?.features, advanced.key);
      if (store === "config") return at(await read("/api/config", row.otherDevice?.id), path);
      return at(await read(`${DESKTOP}${path[0]}`, row.otherDevice?.id, "PUT"), ["state", path[1]!]);
    }
    async function modelOfItsOpenChat(id: string): Promise<SettingChange["chatModel"]> {
      const bot = await botFromItsOwnDevice(id) as Pick<WireBot, "threadId" | "tasks"> | undefined;
      const chat = bot?.tasks?.find(({ threadId }) => threadId === bot.threadId);
      return chat?.followsBotModel === false ? { threadId: chat.threadId, modelSelection: chat.modelSelection } : undefined;
    }
    return { modelOfItsOpenChat, valueOf: async (row: Pick<SettingChange, "setting" | "owner" | "otherDevice">) => (await saved(row)) ?? appSetting(row.setting)!.whenUnset };
  }

  function nameOf(setting: string, value: unknown): string | undefined {
    if (MOVES.has(setting)) return typeof value === "string" ? deps.nameOf("device", value) : undefined;
    if (setting === "main-bot.botId") return typeof value === "string" ? deps.nameOf("bot", value) : undefined;
    if (setting === "bot.peers" && Array.isArray(value)) return value.map((id) => deps.nameOf("bot", String(id)) ?? String(id)).join(", ");
    return setting === "bot.computer" && typeof value === "string" ? deps.nameOf("computer", value) : undefined;
  }
  function named(row: SettingChange): SettingChange {
    const { fromName: _from, toName: _to, ...rest } = row, fromName = nameOf(row.setting, row.from), toName = nameOf(row.setting, row.to);
    return { ...rest, ...(fromName ? { fromName } : {}), ...(toName ? { toName } : {}) };
  }

  async function rowsOf(steps: readonly SettingStep[], auth: RequestAuth): Promise<SettingChange[][] | { notASetting: SettingStep } | { unread: { status: number; error: string } }> {
    const { valueOf, modelOfItsOpenChat } = reader(auth);
    const found = steps.map((step) => ({ step, settings: settingsOf(step) }));
    const other = found.find(({ settings }) => !settings);
    if (other) return { notASetting: other.step };
    return Promise.all(found.map(({ step, settings }) => Promise.all(settings!.map(async ({ setting, to, ofId }) => {
      const owner = ofId === undefined ? undefined : { id: ofId, name: deps.nameOf(setting.startsWith("device.") ? "device" : "bot", ofId) ?? ofId };
      const row = { setting, ...(owner ? { owner } : {}), ...(step.device ? { otherDevice: step.device } : {}) };
      const chatModel = setting === "bot.modelSelection" && step.input.keepThreadModels !== true ? await modelOfItsOpenChat(ofId!) : undefined;
      return named({ ...row, from: await valueOf(row), to, ...(chatModel ? { chatModel } : {}), ...(setting === "bot.approvalMode" && step.input.applyToAllThreads === true ? { everyChat: true as const } : {}) });
    })))).catch((error: unknown) => {
      if (error instanceof SettingUnread) return { unread: { status: error.status, error: error.message } };
      throw error;
    });
  }

  async function rowsAsSavedNow(rows: readonly SettingChange[], auth: RequestAuth): Promise<SettingChange[]> {
    const { valueOf } = reader(auth);
    return Promise.all(rows.map(async (row) => {
      if (row.failure || finishesAfterItsAnswer(row)) return row;
      const now = await valueOf(row).catch((error: unknown) => {
        if (error instanceof SettingUnread) return undefined;
        throw error;
      });
      return named({ ...row, to: now === undefined ? row.to : now });
    }));
  }

  let lastUndo: Promise<unknown> = Promise.resolve();
  function undo(change: SettingsChange, byPerson: boolean): Promise<Refused | null> {
    const mine = lastUndo.then(() => putBack(change, byPerson ? allowedByPerson(OWNER) : OWNER)).catch((error: unknown) => {
      if (error instanceof SettingUnread) return { error: error.message };
      throw error;
    });
    lastUndo = mine.catch(() => null);
    return mine;
  }

  async function putBack(change: SettingsChange, auth: RequestAuth): Promise<Refused | null> {
    const { valueOf } = reader(auth);
    const rows = thatWentThrough(change.rows);
    const now = await Promise.all(rows.map(valueOf));
    const left = rows.filter((row, index) => finishesAfterItsAnswer(row) || !same(now[index], row.from));
    if (left.some((row) => !same(now[rows.indexOf(row)], row.to))) return { error: "It changed since, so it can't be undone here.", stale: true };
    const writes = finishingAfterTheirAnswerLast(left, (row) => row).flatMap((row) => writesOf(row).map((write) => ({ row, ...write })));
    for (const { row, path, method, body } of writes) {
      const answer = await deps.answer(auth, { method, path: row.otherDevice ? `${path}?${ON_DEVICE_PARAM}=${encodeURIComponent(row.otherDevice.id)}` : path, body: { bytes: Buffer.from(JSON.stringify(body)), type: "application/json" } });
      if (answer.status < 200 || answer.status >= 300) return { error: String((answer.body as { error?: unknown } | null)?.error ?? `It answered ${answer.status}.`) };
    }
    return null;
  }

  return { rowsOf, rowsAsSavedNow, undo };
}

export type SettingsCards = ReturnType<typeof createSettingsCards>;

const wordsIn = (language: string | undefined): SettingWords => ({ label: (key, params) => serverLine(language, key, params) });

function rowInWords(row: SettingChange, language: string | undefined): string {
  const words = wordsIn(language), label = settingLabel(row, words);
  if (row.failure) return `${label}: ${row.failure}`;
  if (isLongSetting(row)) return `${label}:\n${changedLines(row).filter(({ is }) => is !== "same").map(({ line, is }) => `${is === "added" ? "+" : "-"} ${line}`).join("\n")}`;
  return `${label}: ${row.from === undefined ? "" : `${settingValue(row, "from", words)} → `}${settingValue(row, "to", words)}`;
}

const TO_CHANGE = { one: "server.settings.change.one", many: "server.settings.change.many" } as const;
const CHANGED = { one: "server.settings.changed.one", many: "server.settings.changed.many" } as const;

export function settingsInWords(change: SettingsChange, language: string | undefined): { title: string; subtitle: string } {
  const words = wordsIn(language), only = change.rows.length === 1 ? change.rows[0]! : undefined, titles = change.applied ? CHANGED : TO_CHANGE;
  const title = only ? serverLine(language, titles.one, { setting: settingInTitle(only, words) ?? settingLabel(only, words) }) : serverLine(language, titles.many, { count: change.rows.length });
  const lines = change.rows.flatMap((row, index) => {
    const group = settingGroup(row, words), above = index ? settingGroup(change.rows[index - 1]!, words) : "";
    return [...(group && group !== above ? [group] : []), rowInWords(row, language)];
  });
  return { title, subtitle: [...lines, ...(change.leavesBehind ? [change.leavesBehind] : [])].join("\n") };
}

export function groupedByPlace(rows: readonly SettingChange[]): SettingChange[] {
  const key = (row: SettingChange) => settingGroup(row, wordsIn(undefined)) + (row.owner?.id ?? "");
  const order = [...new Set(rows.map(key))];
  return [...rows].sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)));
}

export function settingsChangedCard(change: SettingsChange, language: string | undefined, requestId: string = randomUUID(), asked = false): OptionCardData {
  return { ...settingsInWords(change, language), options: [], answered: "allow", ...(asked ? {} : { autoApplied: true }), requestId, tool: TAKO_ACTION_CARD, settingsChange: change };
}

