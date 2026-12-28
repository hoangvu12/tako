import type { DevicePoll, DeviceStart, TokenAppId, TokenAppsStatus } from "../../../../../packages/shared/app-tokens";
import { apiOf } from "@/lib/device-api";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

const CHANGED = "connected-apps";
const TOKEN_APPS: Read<TokenAppsStatus> = {
  path: "/api/app-tokens",
  due: { on: [CHANGED] },
  answer: (body) => snapshotArrays(body as TokenAppsStatus, "accounts"),
};

export const useTokenAppsStatus = (): Shown<TokenAppsStatus> => useRead(TOKEN_APPS);

export interface TokenAppSends {
  connect(app: TokenAppId, fields: Record<string, string>, replaces?: string): Promise<void>;
  remove(id: string): Promise<void>;
  startCode(app: TokenAppId, replaces?: string): Promise<DeviceStart>;
  checkCode(handle: string): Promise<DevicePoll>;
}

export function useTokenAppSends(): TokenAppSends {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const andShow = async (sending: Promise<unknown>) => {
    await sending;
    await makeDueOn(answers, CHANGED);
  };
  const replacing = (replaces: string | undefined) => (replaces ? { replaces } : {});
  return {
    connect: (app, fields, replaces) => andShow(sendTo(device, { path: `${TOKEN_APPS.path}/${app}`, method: "POST", body: { fields, ...replacing(replaces) } })),
    remove: (id) => andShow(sendTo(device, { path: `${TOKEN_APPS.path}/accounts/${encodeURIComponent(id)}`, method: "DELETE" })),
    startCode: (app, replaces) => sendTo(device, { path: `${TOKEN_APPS.path}/${app}/device`, method: "POST", ...(replaces ? { body: { replaces } } : {}) }),
    checkCode: (handle) => apiOf(device)<DevicePoll>(`${TOKEN_APPS.path}/device/${encodeURIComponent(handle)}`),
  };
}
