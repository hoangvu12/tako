import { useEffect, useMemo, useRef, useState } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import { planBotMove, type BotMovePlan } from "@/lib/bot-move";
import type { GrokLook } from "@/lib/grok-move";
import type { Bot } from "@/state/store";
import { EMPTY_LOOK, readBotLook, type BotLook } from "../../../../../packages/shared/bot-move";
import type { SetupDetection, SetupImportRequest, SetupImportResult } from "../../../../../packages/shared/setup-import";
import { useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";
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
  isLookingAgain: boolean;
  lookAgain(): Promise<void>;
}

const LISTS_WHAT_IT_HAS_AFTER_MS = 4_000;
const hasNoAnswer = ({ value, failed }: Shown<unknown>) => value === null || failed;

export function useOtherApps(isWanted: boolean, botsHere: readonly Pick<Bot, "name" | "installedPackage">[]): OtherAppsLook {
  const setup = useSetupFound(isWanted), bots = useRead(isWanted ? BOTS : null), grok = useRead(isWanted ? GROK : null), servers = useToolServers(isWanted);
  const looks = [setup, bots, grok];
  const isEveryLookOver = [...looks, servers].every(({ value, failed }) => value !== null || failed);
  const [isListed, setIsListed] = useState(false), [isLookingAgain, setIsLookingAgain] = useState(false);
  if (isWanted && isEveryLookOver && !isListed) setIsListed(true);
  useEffect(() => {
    if (!isWanted) return;
    const timer = setTimeout(() => setIsListed(true), LISTS_WHAT_IT_HAS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [isWanted]);
  const found = useMemo(() => (isWanted && isListed ? {
    setup: setup.value,
    moves: planBotMove({ bots: bots.value ?? EMPTY_LOOK, grok: grok.value ?? NO_GROK }, {
      bots: botsHere, servers: new Set(servers.value?.servers.map(({ name }) => name)), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  } : null), [isWanted, isListed, setup.value, bots.value, grok.value, servers.value, botsHere]);
  return {
    found,
    incomplete: looks.some(hasNoAnswer),
    isLookingAgain,
    lookAgain: async () => {
      setIsLookingAgain(true);
      await Promise.all([...looks, servers].filter(hasNoAnswer).map((look) => look.askAgain()));
      setIsLookingAgain(false);
    },
  };
}

const READING_EVERY_NOTE_TAKES_MS = 120_000;
export const bringSetupIn = (request: SetupImportRequest): Promise<SetupImportResult> =>
  apiOf(THIS_DEVICE)(PATH, { method: "POST", body: JSON.stringify(request), timeoutMs: READING_EVERY_NOTE_TAKES_MS });

export function useBringSetupIn(): typeof bringSetupIn {
  const answers = useKeptAnswers();
  const isPageOpen = useRef(false), onceClosed = useRef<(() => void)[]>([]);
  useEffect(() => {
    isPageOpen.current = true;
    return () => {
      isPageOpen.current = false;
      for (const takeOut of onceClosed.current.splice(0)) takeOut();
    };
  }, []);
  return async (request) => {
    const queryKey = keyOf(THIS_DEVICE, SETUP);
    const lookAtTheNextOpening = () => answers.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
    try {
      const result = await bringSetupIn(request);
      const takeOut = () => {
        if (!result.memory?.failed) answers.setQueryData<Kept<SetupDetection>>(queryKey, (kept) => kept && {
          ...kept, answer: { ...kept.answer, memory: kept.answer.memory?.filter(({ source }) => !request.sources?.includes(source)) },
        });
        void lookAtTheNextOpening();
      };
      if (isPageOpen.current) onceClosed.current.push(takeOut);
      else takeOut();
      return result;
    } finally {
      void lookAtTheNextOpening();
    }
  };
}
