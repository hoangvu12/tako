import type { RequestAuth } from "../request-auth.ts";
import { knownTimeZone } from "../time-zone.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface PresenceRouteDeps {
  isOwner(auth: RequestAuth): boolean;
  active(timeZone: string | null): void;
  heard?(auth: RequestAuth, language: string): void;
  /** The conversation open in the app while the person was active: it is the one in front of them. */
  sawChat?(auth: RequestAuth, threadId: string): void;
}

const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i;
const THREAD_ID = /^[\w-]{1,100}$/;

export function createPresenceRoutes(deps: PresenceRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (method !== "POST" || path !== "/api/presence/active") return PASS;
    const body: unknown = await readBody(req, 4096);
    const given = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
    const language = typeof given.language === "string" && LANGUAGE_TAG.test(given.language) ? given.language.toLowerCase() : undefined;
    if (language && deps.isOwner(auth)) deps.heard?.(auth, language);
    if (typeof given.threadId === "string" && THREAD_ID.test(given.threadId)) deps.sawChat?.(auth, given.threadId);
    if (deps.isOwner(auth)) deps.active(knownTimeZone(given.timeZone));
    return json(res, 200, { ok: true });
  };
}
