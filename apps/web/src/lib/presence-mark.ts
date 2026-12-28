import { useEffect, useRef, useState } from "react";

import type { MarkState } from "@/components/atoms/tako/mascot-engine";
import type { LiveStatus } from "@/state/turn-status";

export type PresenceKind = "typing" | "working" | "waiting";

export const PRESENCE_HOLD_MS = 600;

export function presenceKind({ writing, activity, worked }: { writing: boolean; activity: LiveStatus["activity"] | null | undefined; worked: boolean }): PresenceKind {
  if (writing || activity === "reply") return "typing";
  if (worked || (activity && activity !== "thinking")) return "working";
  return "waiting";
}

const WORKING_MARKS: Partial<Record<LiveStatus["activity"], MarkState>> = {
  read: "reading",
  fetch: "reading",
  web: "searching",
  search: "searching",
  command: "running",
  write: "coding",
  edit: "coding",
};

export function workingMark(activity: LiveStatus["activity"] | null | undefined): MarkState {
  return (activity && WORKING_MARKS[activity]) || "working";
}

export const TYPING_MARK: MarkState = "streaming";

export function heldPresence(shown: { kind: PresenceKind | null; since: number }, next: PresenceKind | null, now: number): { kind: PresenceKind | null; since: number } {
  if (next === shown.kind) return shown;
  if (shown.kind === null || next === null || now - shown.since >= PRESENCE_HOLD_MS) return { kind: next, since: now };
  return shown;
}

export function useHeldPresence(kind: PresenceKind | null): PresenceKind | null {
  const shown = useRef<{ kind: PresenceKind | null; since: number }>({ kind, since: Date.now() });
  const [, wake] = useState(0);
  shown.current = heldPresence(shown.current, kind, Date.now());
  const pending = shown.current.kind !== kind;
  const due = shown.current.since + PRESENCE_HOLD_MS;
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => wake((tick) => tick + 1), Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, due]);
  return shown.current.kind;
}
