import type { McpServerListing } from "@/components/organisms/connect-apps/mcp-draft";
import { apiOf } from "@/lib/device-api";
import { completeMcpSignIn, runMcpSignIn, type McpSignInStatus } from "@/lib/mcp-sign-in";
import type { OwnMcpServerRow } from "../../../../../packages/shared/own-mcp-servers";
import { snapshotArrays } from "../api";
import { sendTo, type Change } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

export interface ToolServers {
  servers: McpServerListing[];
  own: OwnMcpServerRow[];
}

const CHANGED = "mcp.changed";
const SERVERS = "/api/mcp/servers";
const AI_APPS_FILES_ON_DISK_SEND_NO_EVENT_MS = 60_000;

const TOOL_SERVERS: Read<ToolServers> = {
  path: SERVERS,
  due: { on: [CHANGED], afterMs: AI_APPS_FILES_ON_DISK_SEND_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as ToolServers, "servers", "own"),
};
const pathOf = (name: string) => `${SERVERS}/${encodeURIComponent(name)}`;

export const useToolServers = (isWanted = true): Shown<ToolServers> => useRead(isWanted ? TOOL_SERVERS : null);

export interface ToolServerSaves {
  add(server: { name: string; [field: string]: unknown }): Promise<McpServerListing[]>;
  replace(name: string, server: object): Promise<McpServerListing[]>;
  turn(name: string, enabled: boolean): Promise<McpServerListing[]>;
  showApps(name: string, apps: boolean): Promise<McpServerListing[]>;
  remove(name: string): Promise<McpServerListing[]>;
  signOut(name: string): Promise<McpServerListing[]>;
}

export function useToolServerSaves(): ToolServerSaves {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const send = async (change: Pick<Change<never>, "path" | "method" | "body">) => {
    try {
      return (await sendTo<ToolServers>(device, change)).servers;
    } finally {
      await makeDueOn(answers, CHANGED);
    }
  };
  return {
    add: (server) => send({ path: SERVERS, method: "POST", body: server }),
    replace: (name, server) => send({ path: pathOf(name), method: "PUT", body: server }),
    turn: (name, enabled) => send({ path: pathOf(name), method: "PATCH", body: { enabled } }),
    showApps: (name, apps) => send({ path: pathOf(name), method: "PATCH", body: { apps } }),
    remove: (name) => send({ path: pathOf(name), method: "DELETE" }).finally(() => makeDueOn(answers, "connected-apps")),
    signOut: (name) => send({ path: `${pathOf(name)}/sign-out`, method: "POST" }),
  };
}

export function useToolServerTest<Result>(): (name: string, signal: AbortSignal) => Promise<Result> {
  const device = useAskedDevice();
  return (name, signal) => apiOf(device)<Result>(`${pathOf(name)}/test`, { method: "POST", signal });
}

export interface ToolServerSignIn {
  run(name: string, how: Omit<Parameters<typeof runMcpSignIn>[1], "api">): Promise<McpSignInStatus>;
  finish(name: string, flowId: string, callbackUrl: string): Promise<McpSignInStatus>;
}

export function useToolServerSignIn(): ToolServerSignIn {
  const device = useAskedDevice(), answers = useKeptAnswers();
  return {
    run: async (name, how) => {
      try {
        return await runMcpSignIn(name, { ...how, api: apiOf(device) });
      } finally {
        void makeDueOn(answers, CHANGED);
      }
    },
    finish: (name, flowId, callbackUrl) => completeMcpSignIn(name, flowId, callbackUrl, apiOf(device)),
  };
}
