import { useMemo } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import { planBotMove, type BotMovePlan } from "@/lib/bot-move";
import type { GrokLook } from "@/lib/grok-move";
import type { Bot } from "@/state/store";
import { EMPTY_LOOK, readBotLook, type BotLook } from "../../../../../packages/shared/bot-move";
import type { SetupDetection, SetupImportRequest, SetupImportResult } from "../../../../../packages/shared/setup-import";
import { useKeptAnswers } from "./kept-answers";
import { keyOf, type Read } from "./read";
import { useToolServers } from "./tool-servers";
import { useRead, type Shown } from "./use-read";

const PATH = "/api/setup-import";
const FILES_OF_OTHER_APPS_SEND_NO_EVENT_MS = 60_000;
const lookFor = <Answer>(path: string, answer: (body: unknown) => Answer): Read<Answer> =>
  ({ path, answer, due: { afterMs: FILES_OF_OTHER_APPS_SEND_NO_EVENT_MS }, alwaysOfThisServer: true });

const SETUP = lookFor(PATH, (body) => {
  if (typeof body !== "object" || body === null) throw new Error("the look gave no list");
  return body as SetupDetection;
});
const BOTS = lookFor<BotLook>(`${PATH}/bots`, readBotLook);
const NO_GROK: GrokLook = { files: [], bots: [] };
const GROK = lookFor<GrokLook>(`${PATH}/grok`, (body) => {
  const { files, bots } = Object(body) as Partial<GrokLook>;
  return { files: Array.isArray(files) ? files : [], bots: Array.isArray(bots) ? bots : [] };
});

export const useSetupFound = (isWanted: boolean): Shown<SetupDetection> => useRead(isWanted ? SETUP : null);

export interface OtherAppsFound {
  setup: SetupDetection | null;
  moves: BotMovePlan;
}

export interface OtherAppsLook {
  found: OtherAppsFound | null;
  incomplete: boolean;
  lookAgain(): void;
}

export function useOtherApps(isWanted: boolean, botsHere: readonly Pick<Bot, "name" | "installedPackage">[]): OtherAppsLook {
  const setup = useSetupFound(isWanted), bots = useRead(isWanted ? BOTS : null), grok = useRead(isWanted ? GROK : null), servers = useToolServers(isWanted);
  const looks = [setup, bots, grok];
  const isKnown = [...looks, servers].every(({ value, failed }) => value !== null || failed);
  const found = useMemo(() => (isWanted && isKnown ? {
    setup: setup.value,
    moves: planBotMove({ bots: bots.value ?? EMPTY_LOOK, grok: grok.value ?? NO_GROK }, {
      bots: botsHere, servers: new Set(servers.value?.servers.map(({ name }) => name)), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  } : null), [isWanted, isKnown, setup.value, bots.value, grok.value, servers.value, botsHere]);
  return {
    found,
    incomplete: looks.some(({ failed }) => failed),
    lookAgain: () => { for (const look of looks) if (look.failed) void look.askAgain(); },
  };
}

const READING_EVERY_NOTE_TAKES_MS = 120_000;
export const bringSetupIn = (request: SetupImportRequest): Promise<SetupImportResult> =>
  apiOf(THIS_DEVICE)(PATH, { method: "POST", body: JSON.stringify(request), timeoutMs: READING_EVERY_NOTE_TAKES_MS });

export function useBringSetupIn(): typeof bringSetupIn {
  const answers = useKeptAnswers();
  const lookAtTheNextOpening = () => answers.invalidateQueries({ queryKey: keyOf(THIS_DEVICE, SETUP), exact: true, refetchType: "none" });
  return (request) => bringSetupIn(request).finally(() => void lookAtTheNextOpening());
}
