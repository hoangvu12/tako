import { t } from "@/lib/i18n";
import type { MessengerPlatform, MessengersStatus, MessengerStatus } from "../../../../../packages/shared/messengers";
import { snapshotArrays } from "../api";
import { sendTo, useChanges, type Change } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

const CHANGED = "chat-apps";
const pathOf = (botId: string) => `/api/bots/${botId}/messengers`;

const chatAppsOf = (botId: string): Read<MessengersStatus> => ({
  path: pathOf(botId),
  due: { on: [CHANGED] },
  answer: (body) => snapshotArrays(body as MessengersStatus, "platforms"),
});

export const useChatApps = (botId: string): Shown<MessengersStatus> => useRead(chatAppsOf(botId));

export interface ChatAppSaves {
  busy(groupId?: string): boolean;
  failed(groupId?: string): string | undefined;
  letIn(groupId: string): Promise<boolean>;
  removeGroup(groupId: string): Promise<boolean>;
  disconnect(): Promise<boolean>;
}

export function useChatAppSaves(botId: string, app: MessengerPlatform): ChatAppSaves {
  const { busy, failed, save } = useChanges(chatAppsOf(botId), CHANGED, t("chatApps.changeFailed"));
  const path = `${pathOf(botId)}/${app}`;
  const of = (groupId?: string) => (groupId === undefined ? app : `${app}:${groupId}`);
  const leaves = (change: (status: MessengerStatus) => MessengerStatus): Pick<Change<MessengersStatus>, "applied"> => ({
    applied: (kept) => ({ ...kept, platforms: kept.platforms.map((one) => (one.platform === app ? change(one) : one)) }),
  });
  return {
    busy: (groupId) => busy(of(groupId)),
    failed: (groupId) => failed(of(groupId)),
    letIn: (groupId) => save({
      of: of(groupId), path: `${path}/allowed`, method: "POST", body: { id: groupId },
      ...leaves((status) => ({ ...status, waiting: status.waiting.filter(({ id }) => id !== groupId), groups: [...status.groups, ...status.waiting.filter(({ id }) => id === groupId)] })),
    }),
    removeGroup: (groupId) => save({
      of: of(groupId), path: `${path}/allowed/${encodeURIComponent(groupId)}`, method: "DELETE",
      ...leaves((status) => ({ ...status, groups: status.groups.filter(({ id }) => id !== groupId) })),
    }),
    disconnect: () => save({ of: of(), path, method: "DELETE", ...leaves(() => ({ platform: app, state: "not_connected", groups: [], waiting: [] })) }),
  };
}

export function useConnectChatApp(botId: string, app: MessengerPlatform): (token: string) => Promise<void> {
  const device = useAskedDevice(), answers = useKeptAnswers();
  return async (token) => {
    await sendTo(device, { path: `${pathOf(botId)}/${app}`, method: "PUT", body: { token } });
    await makeDueOn(answers, CHANGED);
  };
}
