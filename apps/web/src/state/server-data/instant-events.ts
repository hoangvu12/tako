import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import type { InstantEvents } from "../../../../../packages/shared/instant-events";
import { sendTo, useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const PATH = "/api/instant-events";

const INSTANT_EVENTS: Read<InstantEvents> = {
  path: PATH,
  due: { on: ["instant-events", "home"] },
  answer: (body) => body as InstantEvents,
  whileRunning: { isRunning: ({ on, address }) => on && !address, askEveryMs: 3_000 },
  alwaysOfThisServer: true,
};

export const useInstantEvents = (): Shown<InstantEvents> => useRead(INSTANT_EVENTS);

export function useInstantEventsSwitch(): { turn(on: boolean): Promise<boolean>; notTurned: string | undefined } {
  const { failed, save } = useChanges(INSTANT_EVENTS, "instant-events", t("error.plain.generic"));
  return {
    turn: (on) => save({ of: "on", path: PATH, method: "PUT", body: { on }, undoable: true,
      applied: (kept) => (on ? { ...kept, on } : { ...kept, on, address: null, allowAt: null, trouble: null }) }),
    notTurned: failed("on"),
  };
}

export const turnOnInstantEvents = (): Promise<InstantEvents> => sendTo(THIS_DEVICE, { path: PATH, method: "PUT", body: { on: true } });
