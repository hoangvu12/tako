import { useMemo } from "react";

import { apiOf } from "@/lib/device-api";
import { engineListPath } from "@/lib/engine-list-path";
import { t } from "@/lib/i18n";
import { snapshotArrays } from "../api";
import { useStore, type InstanceInfo } from "../store";
import { sendTo, useChanges, type Changes } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

const PATH = "/api/instances";
const HIDDEN_PATH = `${PATH}/hidden`;
const pathOf = (instanceId: string) => `${PATH}/${encodeURIComponent(instanceId)}`;

export interface HiddenAi {
  instanceId: string;
  driverKind: string;
  displayName: string;
  removable?: boolean;
}
interface HiddenAis {
  instances: HiddenAi[];
}
interface AiList {
  instances: InstanceInfo[];
}

export const aiStatesOf = (instances: readonly InstanceInfo[]): string =>
  JSON.stringify(instances.map(({ instanceId, snapshot }) => [instanceId, snapshot?.state, snapshot?.authenticated]));

const SIGN_INS_AND_PROGRAMS_SEND_NO_EVENT_MS = 60_000;
export const AI_APPS_THERE: Read<InstanceInfo[]> = {
  path: PATH,
  due: { on: ["settings"], afterMs: SIGN_INS_AND_PROGRAMS_SEND_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as AiList, "instances").instances,
};
export const AI_APPS_HERE: Read<InstanceInfo[]> = { ...AI_APPS_THERE, due: { on: ["config"], afterMs: SIGN_INS_AND_PROGRAMS_SEND_NO_EVENT_MS } };

const HIDDEN_IN_ANOTHER_WINDOW_SENDS_NO_EVENT_MS = 60_000;
const hiddenBeside = (listed: readonly InstanceInfo[]): Read<HiddenAis> => ({
  path: HIDDEN_PATH,
  due: { on: ["config"], afterMs: HIDDEN_IN_ANOTHER_WINDOW_SENDS_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as HiddenAis, "instances"),
  workedOutFrom: JSON.stringify(listed.map(({ instanceId }) => instanceId)),
});

export function useHiddenAis(isWanted = true): Shown<HiddenAis> {
  const { state } = useStore();
  return useRead(isWanted ? hiddenBeside(state.instances) : null);
}

export function useHiddenAiRemovals(): Pick<Changes<HiddenAis>, "failed"> & { remove(instanceId: string): Promise<boolean> } {
  const { state } = useStore();
  const { failed, save } = useChanges(hiddenBeside(state.instances), "config", t("error.plain.generic"));
  return {
    failed,
    remove: (instanceId) => save({
      of: instanceId, path: pathOf(instanceId), method: "DELETE",
      applied: (kept) => ({ instances: kept.instances.filter((one) => one.instanceId !== instanceId) }),
    }),
  };
}

const PROGRAMS_ON_DISK_SEND_NO_EVENT_MS = 60_000;
export function useProgramsFound(name: string): Shown<string[]> {
  const { state } = useStore();
  return useRead<string[]>({
    path: `/api/cli-candidates?name=${encodeURIComponent(name)}`,
    due: { afterMs: PROGRAMS_ON_DISK_SEND_NO_EVENT_MS },
    answer: (body) => snapshotArrays(body as { candidates: string[] }, "candidates").candidates,
    workedOutFrom: aiStatesOf(state.instances),
  });
}

export interface ProgramTest {
  ok: boolean;
  version?: string;
  message?: string;
}

interface SignInStarted {
  auth: { phase: string; flowId?: string | null; authorizationUrl?: string | null };
}

export function useAiAppActions() {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const change = (instanceId: string, body: object) => sendTo<AiList>(device, { path: pathOf(instanceId), method: "PATCH", body });
  const setHidden = async (instanceId: string, hidden: boolean) => {
    await change(instanceId, { hidden });
    void makeDueOn(answers, "config");
  };
  return {
    setProgram: (instanceId: string, cli: string) => change(instanceId, { cli }),
    testProgram: (cli: string, driver: string) => sendTo<ProgramTest>(device, { path: "/api/cli-test", method: "POST", body: { cli, driver } }),
    updateClaude: (instanceId: string) => sendTo<{ version: string }>(device, { path: `${pathOf(instanceId)}/claude-update`, method: "POST", body: {} }),
    install: (instanceId: string) => sendTo<Partial<AiList> & { usingAppCopy?: boolean }>(device, { path: `${pathOf(instanceId)}/install`, method: "POST" }),
    startSignIn: (instanceId: string) => sendTo<SignInStarted>(device, { path: `${pathOf(instanceId)}/auth/start`, method: "POST" }),
    completeSignIn: (instanceId: string, flowId: string, code: string) => sendTo<unknown>(device, { path: `${pathOf(instanceId)}/auth/complete`, method: "POST", body: { flowId, code } }),
    cancelSignIn: (instanceId: string, flowId: string) => sendTo<unknown>(device, { path: `${pathOf(instanceId)}/auth/cancel`, method: "POST", body: { flowId } }),
    takeFound: (instanceId: string) => change(instanceId, { chosen: true }),
    signOut: (instanceId: string) => sendTo<AiList>(device, { path: `${pathOf(instanceId)}/auth/sign-out`, method: "POST" }),
    removeAccount: (instanceId: string) => sendTo<AiList>(device, { path: pathOf(instanceId), method: "DELETE" }),
    hide: (instanceId: string) => setHidden(instanceId, true),
    bringBack: (instanceId: string) => setHidden(instanceId, false),
    refreshModels: (instanceIds: string[]) => sendTo<AiList & { failed: string[] }>(device, { path: `${PATH}/refresh-models`, method: "POST", body: { instanceIds } }),
  };
}

export function useBringBackHidden(): (isWanted: (hidden: HiddenAi) => boolean) => Promise<boolean> {
  const device = useAskedDevice(), { bringBack } = useAiAppActions();
  return async (isWanted) => {
    const { instances } = await sendTo<HiddenAis>(device, { path: HIDDEN_PATH, method: "GET" }).catch(() => ({ instances: [] }));
    const hidden = instances.find(isWanted);
    if (hidden) await bringBack(hidden.instanceId);
    return hidden !== undefined;
  };
}

export function useLeftoverFiles(instanceId: string) {
  const device = useAskedDevice();
  const path = `${pathOf(instanceId)}/leftover-files`;
  return {
    measure: () => sendTo<{ bytes: number; folders: number; complete: boolean }>(device, { path, method: "GET" }),
    remove: () => sendTo<{ freedBytes: number; remaining: number }>(device, { path: `${path}/remove`, method: "POST", body: {} }),
  };
}

export interface ServerToAdd {
  displayName: string;
  url: string;
  key: string;
  models?: string[];
  catalog?: "lmstudio";
}

export function useModelServerActions() {
  const device = useAskedDevice();
  return {
    add: (server: ServerToAdd) => sendTo<AiList>(device, { path: `${PATH}/openai-compat`, method: "POST", body: server }),
    remove: (instanceId: string) => sendTo<AiList>(device, { path: pathOf(instanceId), method: "DELETE" }),
    refreshModels: (instanceId: string) => sendTo<AiList>(device, { path: `${pathOf(instanceId)}/refresh-models`, method: "POST" }),
    setReplyWait: (instanceId: string, replyWaitMinutes: number | null) => sendTo<AiList>(device, { path: pathOf(instanceId), method: "PATCH", body: { replyWaitMinutes } }),
  };
}

const EVERY_AI_STARTS_ONCE_WITHIN_MS = 120_000;

export interface SignInRequests {
  ask<Reply>(path: string, init?: { method?: string; body?: string; signal?: AbortSignal }): Promise<Reply>;
  listAgain(onlyEngine?: string): Promise<InstanceInfo[]>;
}

export function useSignInRequests(): SignInRequests {
  const device = useAskedDevice();
  return useMemo(() => ({
    ask: (path, init) => apiOf(device)(path, init),
    listAgain: async (onlyEngine) => snapshotArrays(
      await apiOf(device)<AiList>(engineListPath({ onlyEngine }), { timeoutMs: EVERY_AI_STARTS_ONCE_WITHIN_MS }), "instances",
    ).instances,
  }), [device]);
}
