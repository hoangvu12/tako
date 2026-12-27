// A copy's restrictions go in the request that creates it: a later patch that failed would leave it unrestricted.
import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks";
import { helperModelAllowed } from "../../../../packages/shared/wire";
import type { api } from "@/state/api";
import type { Bot } from "@/state/store";
import { onDevice } from "./on-device";

export type RestrictedSource = Pick<Bot, "toolScope" | "helperModel" | "computer" | "approvals">;

export interface RestrictedCopyRequest {
  settings?: { toolScope?: Bot["toolScope"]; helperModel?: false; computer?: string; approvals?: "read-only" };
}

export function restrictedCopyRequest(source: RestrictedSource): RestrictedCopyRequest {
  const settings: NonNullable<RestrictedCopyRequest["settings"]> = {
    ...(Object.hasOwn(source, "toolScope") ? { toolScope: source.toolScope } : {}),
    ...(helperModelAllowed(source) ? {} : { helperModel: false as const }),
    ...(source.computer === undefined ? {} : { computer: source.computer }),
    ...(source.approvals === "read-only" ? { approvals: source.approvals } : {}),
  };
  return Object.keys(settings).length ? { settings } : {};
}

export function duplicateCreateRequest(source: Bot) {
  return {
    ...restrictedCopyRequest(source),
    name: `${source.name} copy`,
    ...(source.color ? { color: source.color } : {}),
    ...(source.mascotBody ? { mascotBody: source.mascotBody } : {}),
    look: takoLookId(source.look),
    takoBody: takoBodyId(source.takoBody),
  };
}

export function duplicateBotProfile(source: Bot) {
  return {
    name: `${source.name} copy`,
    color: source.color,
    mascotBody: source.mascotBody,
    ...(source.mascotFaceColor !== undefined ? { mascotFaceColor: source.mascotFaceColor } : {}),
    ...(source.voice !== undefined ? { voice: source.voice } : {}),
    ...(source.fallback !== undefined ? { fallback: source.fallback } : {}),
    title: source.title,
    description: source.description,
    soul: source.soul,
    notifications: source.notifications,
    modelSelection: source.modelSelection,
    cloudBackend: source.cloudBackend,
    autoStartVps: source.autoStartVps,
    vpsAlias: source.vpsAlias,
    avatarUrl: source.avatarUrl,
    avatarCrop: source.avatarCrop,
    avatarZoom: source.avatarZoom,
    avatarFocusX: source.avatarFocusX,
    avatarFocusY: source.avatarFocusY,
  };
}

async function fullSettings(listed: Bot, request: typeof api): Promise<Bot> {
  return listed.fromIndex ? { ...listed, ...(await request<{ bot: Bot }>(`/api/bots/${listed.id}`)).bot } : listed;
}

export async function duplicateBot(listed: Bot, here: typeof api): Promise<Bot> {
  const { device } = listed;
  const request = device ? onDevice(here, device.id) : here;
  const source = await fullSettings(listed, request);
  const { bot } = await request<{ bot: Bot }>("/api/bots", { method: "POST", body: JSON.stringify(duplicateCreateRequest(source)) });
  const { bot: patched } = await request<{ bot: Bot }>(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify(duplicateBotProfile(source)) });
  return { ...bot, ...patched, messages: bot.messages, ...(device ? { device, deviceOffline: false } : {}) };
}
