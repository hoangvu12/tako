import { useEffect, useState } from "react";

import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { sendTo } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

export interface BotComputer {
  surface?: "cloud" | "local" | "browser" | "off";
  configured: boolean;
  daemonUp?: boolean;
  imageMatches: boolean;
  managed: boolean;
  container: "running" | "stopped" | "missing";
  ready: boolean;
  problem: string | null;
  resourceKey?: string;
  viewerKey?: string;
  state?: "starting" | "ready" | "stopped";
  sharedComputer?: { id: string; name: string; section?: string; scope?: "workspace" };
  outdated?: boolean;
  updating?: boolean;
}

const ONLY_ADMINS_HEAR_THE_EVENT_MS = 60_000;
const WAKING_ENDS_WITHOUT_AN_EVENT_FOR_MEMBERS_MS = 1_000;
const PICTURE_WITHIN_MS = 90_000;

const pathOf = (botId: string, threadId: string, what = "") => `/api/bots/${encodeURIComponent(botId)}/computer${what}?threadId=${encodeURIComponent(threadId)}`;

export function startsNow({ ready, updating, state, container, managed, imageMatches, outdated }: BotComputer): boolean {
  if (ready || state === "stopped") return false;
  return updating === true || state === "starting" || (container === "running" && managed && (imageMatches || outdated === true));
}

const botComputer = (botId: string, threadId: string, workedOutFrom: string): Read<BotComputer> => ({
  path: pathOf(botId, threadId),
  due: { on: ["computer-state"], afterMs: ONLY_ADMINS_HEAR_THE_EVENT_MS },
  whileRunning: { isRunning: startsNow, askEveryMs: WAKING_ENDS_WITHOUT_AN_EVENT_FOR_MEMBERS_MS },
  answer: (body) => body as BotComputer,
  workedOutFrom,
  alwaysOfThisServer: true,
});

interface Asked {
  botId: string;
  threadId: string;
  savedEdits: number;
}

interface ComputerOfSetup {
  computer: BotComputer | null;
  isAsking: boolean;
  whyFailed: Error | null;
  askAgain(): Promise<void>;
}

export function useBotComputer(asked: Asked | null, setup: string): ComputerOfSetup {
  const { value, isNewest, failed, whyFailed, askAgain } = useRead(asked && botComputer(asked.botId, asked.threadId, `${setup}:${asked.savedEdits}`));
  const [known, setKnown] = useState<{ setup: string; answer: "of this setup" | "due" | "asked for" }>({ setup, answer: "of this setup" });
  const answer = known.setup !== setup ? "due"
    : known.answer === "due" && !isNewest ? "asked for"
    : known.answer === "asked for" && isNewest ? "of this setup"
    : known.answer;
  if (known.setup !== setup || known.answer !== answer) setKnown({ setup, answer });
  const isDue = asked !== null && answer === "due";
  useEffect(() => { if (isDue) void askAgain(); }, [isDue, setup]);
  return { computer: answer === "of this setup" ? value : null, isAsking: asked !== null && !isNewest && !failed, whyFailed, askAgain };
}

export const wakeBotComputer = (botId: string, threadId: string): Promise<BotComputer> =>
  sendTo(THIS_DEVICE, { path: pathOf(botId, threadId, "/provision"), method: "POST" });

export const removeBotComputer = (botId: string, threadId: string): Promise<void> =>
  sendTo(THIS_DEVICE, { path: pathOf(botId, threadId, "/remove"), method: "POST" });

export const pictureOfBotComputer = (botId: string, threadId: string, signal: AbortSignal): Promise<{ png?: unknown; format?: string }> =>
  apiOf(THIS_DEVICE)(pathOf(botId, threadId, "/screenshot"), { method: "POST", signal, timeoutMs: PICTURE_WITHIN_MS });
