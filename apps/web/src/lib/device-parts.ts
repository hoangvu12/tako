import { useEffect, useRef, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { activeLocale } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { api } from "@/state/api";
import { READ_PARAM, type MissingDevices, type ReadHow, type UnheardDevice } from "../../../../packages/shared/device-link";

export const readPath = (path: string, how: ReadHow) => `${path}${path.includes("?") ? "&" : "?"}${READ_PARAM}=${how}`;

export const isAsking = (answer: MissingDevices | null | undefined) => Boolean(answer?.notAskedYet?.length);

export const unheardDevices = ({ missingDevices = [], notAskedYet = [] }: MissingDevices): UnheardDevice[] => [...missingDevices, ...notAskedYet];

const MINUTE_MS = 60_000;

export const partAge = (partFrom: number) => localizedRelativeTime(Math.min(partFrom, Date.now() - MINUTE_MS), activeLocale());

export function useDeviceParts<T extends MissingDevices>(path: string, version: unknown): { value: T | null; failed: boolean; retry: () => void } {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const wantedPath = useRef(path);
  const reads = useRef(0);
  const shown = useRef<{ path: string; read: number; value: T } | null>(null);
  useEffect(() => {
    wantedPath.current = path;
    const read = ++reads.current;
    const show = (next: T) => {
      if (wantedPath.current !== path || read < (shown.current?.read ?? 0)) return;
      shown.current = { path, read, value: next };
      setValue(next);
      setFailed(false);
    };
    const ask = async () => {
      if (shown.current?.path !== path) {
        const known = await api<T>(readPath(path, "known"));
        show(known);
        if (!isAsking(known)) return;
      }
      show(await api<T>(readPath(path, "now")));
    };
    const fail = () => {
      if (read !== reads.current) return;
      if (shown.current?.path !== path || isAsking(shown.current.value)) {
        shown.current = null;
        setValue(null);
      }
      setFailed(true);
    };
    setFailed(false);
    void ask().catch(fail);
  }, [path, version, attempt]);
  useRereadOn(["usage"], () => setAttempt((n) => n + 1));
  return { value, failed, retry: () => setAttempt((n) => n + 1) };
}
