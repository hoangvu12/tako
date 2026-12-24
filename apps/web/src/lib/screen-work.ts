import type { Message } from "@/state/store";
import { movesPastCards } from "../../../../packages/shared/person-wait";
import { toolSurfaceKind } from "../../../../packages/shared/tool-surface";

export const SHORT_JOB_MS = 5_000;

const readsTheGuide = ({ name, input = "" }: NonNullable<Message["tool"]>) => name.endsWith("skills_get") || /"command"\s*:\s*"skills get"/.test(input);

export interface ScreenWork {
  steps: Message[];
  /** The person's yes to this work on one of their computers. */
  allowed?: Message;
  askedForDevice: boolean;
  leftDevice: boolean;
}

const isScreenStep = ({ kind, tool }: Message) =>
  kind === "activity" && tool?.itemId !== undefined && tool.ok !== false && toolSurfaceKind(tool.name) !== null && !readsTheGuide(tool);

/** A turn ends at a login form and the next one goes on with the same work, so the work then began at the person's message. */
export function workStartedAt(messages: readonly Message[], turnStartedAt: number | undefined): number | undefined {
  const asked = messages.findLastIndex((row) => movesPastCards(row, new Set()));
  return messages.slice(asked + 1).some(({ kind }) => kind === "secret" || kind === "signin") ? messages[Math.max(asked, 0)]!.at : turnStartedAt;
}

export function screenWork(messages: readonly Message[], startedAt: number): ScreenWork {
  const turn = messages.filter(({ at }) => at >= startedAt);
  return {
    steps: turn.filter(isScreenStep),
    allowed: turn.findLast(({ card, inbox }) => card?.computer && card.answered === "allow" && !inbox),
    askedForDevice: turn.some(({ card }) => card?.computer),
    leftDevice: turn.some(({ event }) => event?.kind === "computer"),
  };
}

export const stillRuns = (step: Message | undefined): boolean => step !== undefined && step.tool!.ok === undefined;

/** Epoch ms at which this work stops being a short job; null when it was over before that. */
export function outgrowsShortJob(steps: readonly Message[]): number | null {
  const first = steps[0], last = steps.at(-1);
  if (!first || !last) return null;
  const at = first.at + SHORT_JOB_MS;
  return stillRuns(last) || last.at + (last.tool!.ms ?? 0) >= at ? at : null;
}
