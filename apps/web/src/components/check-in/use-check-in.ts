import { useEffect, useState, useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import { useRereadOn } from "@/lib/list-changes";
import { friendlyError } from "@/lib/plain-error";
import { api, useStore } from "@/state/store";
import { CHECK_IN_OFF, type CheckInChange, type CheckInStatus, type CheckInView } from "../../../../../packages/shared/check-in";

const ROUTE = "/api/check-in";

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

export function useCheckIn(): { status: CheckInStatus; view: CheckInView | null; failed: boolean; readAgain: () => Promise<void> } {
  const { state } = useStore();
  const { view, failed } = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { void readCheckIn(); }, []);
  useRereadOn(["check-in"], () => void readCheckIn());
  return { status: view?.status ?? state.config?.checkIn ?? CHECK_IN_OFF, view, failed, readAgain: readCheckIn };
}

export function useCheckInChange(): { busy: boolean; error: string | null; change: (change: CheckInChange) => void } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (wanted: CheckInChange) => {
    setBusy(true);
    setError(null);
    changeCheckIn(wanted).catch((cause: unknown) => setError(friendlyError(cause, t("checkIn.changeFailed")))).finally(() => setBusy(false));
  };
  return { busy, error, change };
}
