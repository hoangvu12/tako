import { useState } from "react";

import type { Routine, RoutineInput, RoutinesAnswer } from "@/lib/routines";
import { keptWebhookAddress, loadWebhookCredentials, removeWebhookCredential, saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import type { WebhookCredential, WebhookTrigger, WebhookTriggerInput } from "@/lib/webhooks";
import { api, useStore } from "@/state/store";
import type { RoutineAppEvent } from "../../../../../packages/shared/routines";
import { ROUTINE_RUNS_WINDOW_MS } from "../routine-runs";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const ROUTINES = "/api/routines", WEBHOOKS = "/api/webhooks";
const send = <Reply>(path: string, method: "POST" | "PATCH" | "DELETE", body?: object) =>
  api<Reply>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

export interface RoutineSends {
  change(id: string, change: Partial<RoutineInput>): Promise<void>;
  add(routine: RoutineInput): Promise<Routine>;
  remove(id: string): Promise<void>;
  changeWebhook(id: string, change: Partial<WebhookTriggerInput>): Promise<void>;
  addWebhook(webhook: WebhookTriggerInput): Promise<WebhookCredential>;
  testWebhook(id: string): Promise<void>;
  removeWebhook(id: string): Promise<void>;
  keptAddress(webhookId: string): Promise<WebhookCredential | undefined>;
  newAddress(webhookId: string): Promise<WebhookCredential>;
}

export function useRoutineSends(): RoutineSends {
  const { dispatch } = useStore();
  const showRoutine = ({ routine }: { routine: Routine }) => { dispatch({ type: "routinePatched", routine }); return routine; };
  const showAddress = ({ webhook, credential }: { webhook: WebhookTrigger; credential: WebhookCredential }) => {
    dispatch({ type: "webhookPatched", webhook });
    saveWebhookCredential(webhookCredentialStore(), webhook.id, credential);
    return credential;
  };
  return {
    change: async (id, change) => { showRoutine(await send(`${ROUTINES}/${encodeURIComponent(id)}`, "PATCH", change)); },
    add: async (routine) => showRoutine(await send(ROUTINES, "POST", routine)),
    remove: async (id) => {
      await send(`${ROUTINES}/${encodeURIComponent(id)}`, "DELETE");
      dispatch({ type: "routineDeleted", routineId: id });
    },
    changeWebhook: async (id, change) => {
      const { webhook } = await send<{ webhook: WebhookTrigger }>(`${WEBHOOKS}/${id}`, "PATCH", change);
      dispatch({ type: "webhookPatched", webhook });
    },
    addWebhook: async (webhook) => showAddress(await send(WEBHOOKS, "POST", webhook)),
    testWebhook: (id) => send(`${WEBHOOKS}/${id}/test`, "POST", { event: "tako.test", message: "A test run from Automations" }),
    removeWebhook: async (id) => {
      await send(`${WEBHOOKS}/${id}`, "DELETE");
      dispatch({ type: "webhookDeleted", webhookId: id });
      removeWebhookCredential(webhookCredentialStore(), id);
    },
    keptAddress: async (id) => {
      const credential = await keptWebhookAddress(() => api(`${WEBHOOKS}/${id}/address`), loadWebhookCredentials(webhookCredentialStore())[id]);
      if (credential) saveWebhookCredential(webhookCredentialStore(), id, credential);
      return credential;
    },
    newAddress: async (id) => showAddress(await send(`${WEBHOOKS}/${id}/rotate`, "POST")),
  };
}

export function useAskForRoutines(): { isAsking: boolean; ask(): Promise<void> } {
  const { dispatch } = useStore();
  const [isAsking, setIsAsking] = useState(false);
  return {
    isAsking,
    ask: async () => {
      const since = Date.now() - ROUTINE_RUNS_WINDOW_MS;
      setIsAsking(true);
      try {
        const { routines, runs, missingDevices } = await api<RoutinesAnswer>(`${ROUTINES}?since=${since}`);
        dispatch({ type: "routinesHydrated", routines, runs, since, missingDevices });
      } catch {
        dispatch({ type: "routinesLoadFailed" });
      } finally { setIsAsking(false); }
    },
  };
}

export interface EventChoice { label: string; value: unknown }

const THE_APP_TELLS_NOTHING_OF_A_NEW_CHOICE_MS = 5 * 60_000;
const choicesOf = (routineId: string, field: string, event: RoutineAppEvent): Read<EventChoice[]> => ({
  path: `${ROUTINES}/${routineId}/event-choices?field=${encodeURIComponent(field)}`,
  due: { on: ["connected-apps"], afterMs: THE_APP_TELLS_NOTHING_OF_A_NEW_CHOICE_MS },
  workedOutFrom: JSON.stringify(event.input),
  answer: (body) => (body as { choices: EventChoice[] }).choices,
});

export const useEventChoices = (wanted: { routineId: string; field: string; event: RoutineAppEvent } | null): Shown<EventChoice[]> =>
  useRead(wanted && choicesOf(wanted.routineId, wanted.field, wanted.event));
