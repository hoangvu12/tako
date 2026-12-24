import { useMemo, useRef, useState } from "react";

import { automationFor, type Automation } from "@/lib/automations";
import { friendlyError } from "@/lib/plain-error";
import type { Routine, RoutineInput } from "@/lib/routines";
import type { WebhookTrigger, WebhookTriggerInput } from "@/lib/webhooks";
import { api, useStore } from "@/state/store";

export interface ShownRoutine { automation: Automation; routine?: Routine; webhook?: WebhookTrigger }

export function useShownRoutine(id: string | null): ShownRoutine | null {
  const { state: { routines, webhooks, routineRuns } } = useStore();
  return useMemo(() => {
    const routine = routines.find((one) => one.id === id);
    const webhook = routine ? undefined : webhooks.find((one) => one.id === id);
    const automation = id && automationFor({ kind: routine ? "schedule" : "webhook", id }, { routines, webhooks, runs: routineRuns });
    return automation ? { automation, routine, webhook } : null;
  }, [id, routines, webhooks, routineRuns]);
}

export interface RowSaves {
  errors: Readonly<Record<string, string | undefined>>;
  fail: (row: string, error: string | undefined) => void;
  run: (row: string, work: () => Promise<unknown>) => Promise<boolean>;
  routine: (row: string, id: string, change: Partial<RoutineInput>) => Promise<boolean>;
  webhook: (row: string, id: string, change: Partial<WebhookTriggerInput>) => Promise<boolean>;
}

export function useRowSaves(): RowSaves {
  const { dispatch } = useStore();
  const [errors, setErrors] = useState<RowSaves["errors"]>({});
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const fail = (row: string, error: string | undefined) => setErrors((all) => ({ ...all, [row]: error }));
  const run: RowSaves["run"] = (row, work) => {
    const saved = last.current.then(work).then(
      () => { fail(row, undefined); return true; },
      (cause: unknown) => { fail(row, friendlyError(cause)); return false; },
    );
    last.current = saved;
    return saved;
  };
  return {
    errors, fail, run,
    routine: (row, id, change) => run(row, async () => {
      const { routine } = await api<{ routine: Routine }>(`/api/routines/${id}`, { method: "PATCH", body: JSON.stringify(change) });
      dispatch({ type: "routinePatched", routine });
    }),
    webhook: (row, id, change) => run(row, async () => {
      const { webhook } = await api<{ webhook: WebhookTrigger }>(`/api/webhooks/${id}`, { method: "PATCH", body: JSON.stringify(change) });
      dispatch({ type: "webhookPatched", webhook });
    }),
  };
}

/** Shows a pick at once and goes back to the saved value when saving fails. */
export function usePick<T>(saved: T, save: (next: T) => Promise<boolean>): [T, (next: T) => void] {
  const [pick, setPick] = useState<{ value: T } | null>(null);
  return [pick ? pick.value : saved, (value) => {
    const next = { value };
    setPick(next);
    void save(value).then(() => setPick((current) => (current === next ? null : current)));
  }];
}
