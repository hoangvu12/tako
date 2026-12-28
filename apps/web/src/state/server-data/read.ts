import type { PageFrame } from "@/lib/live-events";
import type { ChangedList } from "../../../../../packages/shared/list-changes";
import type { MissingDevices } from "../../../../../packages/shared/device-link";
import type { ServerFrame } from "../../../../../packages/shared/wire";

export type LiveChange = ChangedList | ServerFrame["kind"];

export type Due =
  | { on: readonly [LiveChange, ...LiveChange[]]; afterMs?: number }
  | { on?: undefined; afterMs: number };

export interface Read<Answer> {
  path: string;
  due: Due;
  answer(body: unknown): Answer;
  follows?: { isAbout(frame: PageFrame): boolean; after(answer: Answer, frame: PageFrame): Answer | null };
  workedOutFrom?: string;
  neverRemembered?: true;
  fromSeveralDevices?: Answer extends MissingDevices ? "known first" | "all heard" : never;
  whileRunning?: { isRunning(answer: Answer): boolean; askEveryMs: number };
  alwaysOfThisServer?: true;
}

type ReadKey = readonly [device: string, path: string];
export const keyOf = (device: string, read: Pick<Read<unknown>, "path">): ReadKey => [device, read.path];

export interface Kept<Answer> {
  answer: Answer;
  workedOutFrom: string | undefined;
}
