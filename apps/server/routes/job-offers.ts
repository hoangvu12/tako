import type { JobOfferAnswer } from "../../../packages/shared/check-in.ts";
import type { JobOffers } from "../check-in/offers/index.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface JobOfferRouteDeps {
  offers: Pick<JobOffers, "start" | "skip">;
  refusal(auth: RequestAuth, threadId: string, press: "start" | "skip"): string | null;
}

export function createJobOfferRoutes(deps: JobOfferRouteDeps): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    const m = /^\/api\/threads\/([\w-]+)\/job-offers\/([\w-]+)\/([\w-]+)\/(start|skip)$/.exec(path);
    if (!m) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const [, threadId, messageId, offerId] = m as unknown as [string, string, string, string];
    const press = m[4] as "start" | "skip";
    const refusal = deps.refusal(auth, threadId, press);
    if (refusal) return json(res, 403, { error: refusal });
    const pressed = deps.offers[press](threadId, messageId, offerId);
    if ("offer" in pressed) return json(res, 200, { offer: pressed.offer } satisfies JobOfferAnswer);
    return pressed.refused === "started"
      ? json(res, 409, { error: "This job has already started." })
      : json(res, 404, { error: "That job is not offered in this chat." });
  };
}
