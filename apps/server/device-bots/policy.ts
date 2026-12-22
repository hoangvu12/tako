export type Subject = "bot" | "room" | "thread" | "routine" | "run" | "wait" | "webhook";
export interface Named { subject: Subject; in: "path" | "query" | "body"; field: string }

/** Which Device answers a public route. */
export type RoutePolicy =
  /** The Device holding the first of `by` the request names. `staysWith` are fields that would hand it to a new holder. */
  | { to: "owner"; by: readonly Named[]; staysWith?: readonly Named[] }
  /** Every Device, put together into one answer. */
  | { to: "every-device"; answer: "automations" | "seen-all" };

const named = (where: Named["in"]) => (subject: Subject, field: string): Named => ({ subject, in: where, field });
const path = named("path");
const body = named("body");
const routine = path("routine", "id");
const webhook = path("webhook", "id");
const TARGET = [body("room", "groupId"), body("bot", "botId")];

export const ROUTE_POLICIES: Readonly<Record<string, RoutePolicy>> = {
  "GET /api/routines": { to: "every-device", answer: "automations" },
  "POST /api/routines": { to: "owner", by: TARGET },
  "PATCH /api/routines/:id": { to: "owner", by: [routine], staysWith: TARGET },
  "DELETE /api/routines/:id": { to: "owner", by: [routine] },
  "POST /api/routines/:id/run": { to: "owner", by: [routine] },
  "POST /api/routine-runs/seen-all": { to: "every-device", answer: "seen-all" },
  "POST /api/routine-runs/:id/cancel": { to: "owner", by: [path("run", "id")] },
  "POST /api/routine-runs/:id/seen": { to: "owner", by: [path("run", "id")] },
  "GET /api/waits": { to: "every-device", answer: "automations" },
  "POST /api/waits/:id/cancel": { to: "owner", by: [path("wait", "id")] },
  "GET /api/webhooks": { to: "every-device", answer: "automations" },
  "POST /api/webhooks": { to: "owner", by: [body("routine", "routineId"), ...TARGET] },
  "PATCH /api/webhooks/:id": { to: "owner", by: [webhook], staysWith: TARGET },
  "DELETE /api/webhooks/:id": { to: "owner", by: [webhook] },
  "POST /api/webhooks/:id/test": { to: "owner", by: [webhook] },
  "POST /api/webhooks/:id/rotate": { to: "owner", by: [webhook] },
  "GET /api/webhooks/:id/address": { to: "owner", by: [webhook] },
  "POST /api/webhooks/:id/signing": { to: "owner", by: [webhook] },
  "DELETE /api/webhooks/:id/signing": { to: "owner", by: [webhook] },
};

const compiled = Object.entries(ROUTE_POLICIES).map(([route, policy]) => {
  const [method, pattern] = route.split(" ") as [string, string];
  return { method, matches: new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), policy };
});

export function policyFor(method: string, asked: string): { policy: RoutePolicy; params: Record<string, string> } | null {
  for (const one of compiled) {
    const match = one.method === method ? one.matches.exec(asked) : null;
    if (match) return { policy: one.policy, params: match.groups ?? {} };
  }
  return null;
}
