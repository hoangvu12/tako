import { useEffect, useState, useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import { useRereadOn } from "@/lib/list-changes";
import { useMainBot } from "@/lib/main-bot";
import { friendlyError } from "@/lib/plain-error";
import { api, useStore } from "@/state/store";
import { CHECK_IN_OFF, type CheckInChange, type CheckInStatus, type CheckInView, type ProactivePrefs, type TellMeLine, type TellMeRemoval } from "../../../../../packages/shared/check-in";

const ROUTE = "/api/check-in";
const TELL_ME_ROUTE = `${ROUTE}/tell-me`;

let read: { view: CheckInView | null; failed: boolean } = { view: null, failed: false };
const watchers = new Set<() => void>();

function publish(next: typeof read) {
  read = next;
  for (const watch of Array.from(watchers)) watch();
}

const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
};
const snapshot = () => read;

async function readCheckIn(): Promise<void> {
  try {
    publish({ view: await api<CheckInView>(ROUTE), failed: false });
  } catch {
    publish({ view: read.view, failed: true });
  }
}

export async function changeCheckIn(change: CheckInChange): Promise<void> {
  const status = await api<CheckInStatus>(ROUTE, { method: "PATCH", body: JSON.stringify(change) });
  if (read.view) publish({ view: { ...read.view, status }, failed: false });
  else await readCheckIn();
}

async function changeTellMe(method: "POST" | "DELETE", body: TellMeLine | TellMeRemoval): Promise<void> {
  const tellMe = await api<ProactivePrefs>(TELL_ME_ROUTE, { method, body: JSON.stringify(body) });
  if (read.view) publish({ view: { ...read.view, tellMe }, failed: false });
}

export function useCheckIn(): { status: CheckInStatus; view: CheckInView | null; failed: boolean; readAgain: () => Promise<void> } {
  const { state } = useStore();
  const { view, failed } = useSyncExternalStore(subscribe, snapshot, snapshot);
  const mainBot = useMainBot();
  useEffect(() => { void readCheckIn(); }, [mainBot?.id, mainBot?.memoryEnabled]);
  useRereadOn(["check-in"], () => void readCheckIn());
  return { status: view?.status ?? state.config?.checkIn ?? CHECK_IN_OFF, view, failed, readAgain: readCheckIn };
}

function useSaving(couldNot: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(friendlyError(cause, couldNot));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, save };
}

export function useCheckInChange(): { busy: boolean; error: string | null; change: (change: CheckInChange) => void } {
  const { busy, error, save } = useSaving(t("checkIn.changeFailed"));
  return { busy, error, change: (wanted) => void save(() => changeCheckIn(wanted)) };
}

export function useTellMeChange() {
  const { busy, error, save } = useSaving(t("tellMe.changeFailed"));
  return {
    busy,
    error,
    add: (line: TellMeLine) => save(() => changeTellMe("POST", line)),
    remove: (gone: TellMeRemoval) => save(() => changeTellMe("DELETE", gone)),
  };
}
