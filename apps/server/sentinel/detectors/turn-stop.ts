// Stops the person asked for are not failures.
import { capTitle, signatureOf } from "../normalize.ts";
import type { Detector, Observation, Origin } from "../types.ts";

const PERSON_STOPS = new Set(["interrupted", "cancelled"]);
/** Settled ok, but out of budget rather than done. */
const BUDGET_STOPS = new Set(["max_tokens", "max_turns"]);
/** The provider or the account, not dusk bot. */
const ACCOUNT_STOPS = new Set(["auth_required", "quota", "update_required", "setup_required", "provider_safety"]);

export const turnStop: Detector = {
  name: "turn_stop",
  detect(records) {
    const observations: Observation[] = [];
    for (const record of records) {
      if (record.type !== "turn") continue;
      const reason = record.stopReason ?? "none";
      if (PERSON_STOPS.has(reason)) continue;
      if (record.ok && !BUDGET_STOPS.has(reason)) continue;
      const kind = /time(d_?)?out/i.test(reason) ? "turn_timeout" : "turn_stop";
      const origin: Origin = ACCOUNT_STOPS.has(reason) ? "external" : "harness";
      observations.push({
        kind,
        signature: signatureOf(kind, reason),
        title: capTitle(record.ok ? `turn stopped on its budget: ${reason}` : `turn failed: ${reason}`),
        origin,
        severity: origin === "harness" && !record.ok ? "high" : "medium",
        threadId: record.threadId,
        at: record.at,
        occurrence: `turn:${record.id}`,
        evidence: { source: "events", id: record.id },
        ...(record.botId ? { botId: record.botId } : {}),
        ...(record.turnId ? { turnId: record.turnId } : {}),
      });
    }
    return observations;
  },
};
