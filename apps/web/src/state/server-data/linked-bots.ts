import type { Bot } from "@/state/store";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRead } from "./use-read";

export const GREETING_LASTS_AT_MOST_MS = 3_200;
const LINKED_BOTS: Read<Bot[]> = {
  path: "/api/bots?messages=0",
  due: { afterMs: GREETING_LASTS_AT_MOST_MS },
  answer: (body) => snapshotArrays(body as { bots: Bot[] }, "bots").bots.filter(({ hidden }) => !hidden),
  neverRemembered: true,
};
const NONE: Bot[] = [];

export function useLinkedBots(): Bot[] | null {
  const { value, failed } = useRead(LINKED_BOTS);
  return failed ? NONE : value;
}
