import type { SettingChange } from "../../../packages/shared/settings-change.ts";

export type SettingStore =
  | "main-bot" | "check-in" | "project"
  | "bot" | "device" | "home" | "instant-events" | "bot-device" | "config" | "screen";

export const SETTINGS_BY_PATH: Readonly<Record<string, { store: SettingStore; idField?: string }>> = {
  "/api/bots/:id": { store: "bot", idField: "id" },
  "/api/bots/:id/profile": { store: "bot", idField: "id" },
  "/api/bots/:id/model": { store: "bot", idField: "id" },
  "/api/devices/:id": { store: "device", idField: "id" },
  "/api/device-moves/:botId": { store: "bot-device", idField: "botId" },
  "/api/projects/:projectId": { store: "project", idField: "projectId" },
  "/api/home": { store: "home" },
  "/api/main-bot": { store: "main-bot" },
  "/api/instant-events": { store: "instant-events" },
  "/api/config": { store: "config" },
  "/api/check-in": { store: "check-in" },
  "/api/settings-sync/ui": { store: "screen" },
};

export const DESKTOP = "/api/desktop-app/";
export const SCREEN_PATH = "/api/settings-sync/ui";
const PROFILE_FIELDS = new Set(["name", "title", "description"]);
const ALSO_SENT: Readonly<Record<string, Record<string, true>>> = { "bot.peers": { acknowledgePeerScope: true } };

interface SettingWrite { path: string; method: string; body: Record<string, unknown> }
export function writesOf(row: SettingChange): SettingWrite[] {
  if (row.setting !== "bot.modelSelection") return [writeOf(row)];
  const bot = `/api/bots/${row.owner!.id}`;
  return [
    { path: bot, method: "PATCH", body: { modelSelection: row.from, keepThreadModels: true, nextTurn: true } },
    ...(row.chatModel ? [{ path: `${bot}/tasks/${row.chatModel.threadId}`, method: "PATCH", body: { modelSelection: row.chatModel.modelSelection, nextTurn: true } }] : []),
  ];
}
function writeOf(row: SettingChange): SettingWrite {
  const [store, ...path] = row.setting.split(".") as [string, ...string[]], value = row.from;
  if (store === "bot") return { path: `/api/bots/${row.owner!.id}${PROFILE_FIELDS.has(path[0]!) ? "/profile" : ""}`, method: "PATCH", body: { [path[0]!]: value, ...ALSO_SENT[row.setting] } };
  if (store === "bot-device") return { path: `/api/device-moves/${row.owner!.id}`, method: "POST", body: { deviceId: value } };
  if (store === "device") return { path: `/api/devices/${row.owner!.id}`, method: "PATCH", body: { [path[0]!]: value } };
  if (store === "project") return { path: `/api/projects/${row.owner!.id}`, method: "PATCH", body: { [path[0]!]: path[1] ? { [path[1]]: value } : value } };
  if (store === "home") return { path: "/api/home", method: "PUT", body: { home: value } };
  if (store === "main-bot") return { path: "/api/main-bot", method: "PUT", body: { botId: value } };
  if (store === "instant-events") return { path: "/api/instant-events", method: "PUT", body: { on: value } };
  if (store === "check-in") return { path: "/api/check-in", method: "PATCH", body: { [path[0]!]: value } };
  if (store === "screen") return { path: SCREEN_PATH, method: "PUT", body: { name: path[0], value, at: Date.now() } };
  if (store === "config") return { path: "/api/config", method: "PATCH", body: { [path[0]!]: path[1] ? { [path[1]]: value } : value } };
  return { path: `${DESKTOP}${path[0]}`, method: "PUT", body: { [path[1]!]: value } };
}
