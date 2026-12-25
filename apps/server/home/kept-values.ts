import { z } from "zod";

import type { KeptValue } from "../../../packages/shared/kept-values.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { digest, mergeEntries, seenOf, type AgreedVersions, type Entries } from "./docs.ts";

export interface Kept<T> { id: string; value: T; from: string; at: number }

export const keptSchema = <T extends z.ZodType>(value: T) => z.object({ id: z.string(), value, from: z.string(), at: z.number() });

/** What a store offers of its kept values; `use` and `remove` get an id it listed. */
export interface KeptIn {
  list(): KeptValue[];
  use(id: string): void | Promise<void>;
  remove(id: string): void;
}

export const keep = <T>(entry: string, value: T, from: string, at: number): Kept<T> => ({ id: digest(JSON.stringify([entry, from, at])).slice(0, 24), value, from, at });
export const forgetKept = <T>(kept: readonly Kept<T>[], id: string) => kept.filter((one) => one.id !== id);

const entries = <T>(kept: readonly Kept<T>[]): Entries<Kept<T>> => kept.map((one) => [`kept:${one.id}`, one]);
const neverChanges = { version: () => "kept" };

export const seenKept = (kept: readonly Kept<unknown>[]): AgreedVersions => seenOf(entries(kept), neverChanges);

export function mergeKept<T>(home: readonly Kept<T>[], theirs: readonly Kept<T>[], seen: AgreedVersions | undefined, lost: readonly Kept<T>[]): Kept<T>[] {
  const merged = mergeEntries(entries(home), entries(theirs), seen, neverChanges).map(([, one]) => one);
  return [...merged, ...lost.filter((one) => !merged.some(({ id }) => id === one.id))];
}

export function createKeptValueRoutes(stores: readonly KeptIn[]): RouteHandler {
  return async ({ req, res, path, method, json }) => {
    if (path !== "/api/kept-values" && !path.startsWith("/api/kept-values/")) return PASS;
    res.setHeader("cache-control", "no-store");
    const answer = () => json(res, 200, { kept: stores.flatMap((store) => store.list()) });
    if (path === "/api/kept-values") return method === "GET" ? answer() : json(res, 405, { error: "method not allowed" });
    const [, id, use] = /^\/api\/kept-values\/([\w-]{1,64})(\/use)?$/u.exec(path) ?? [];
    const store = id && stores.find((one) => one.list().some((kept) => kept.id === id));
    req.resume();
    if (!store) return json(res, 404, { error: "This value is no longer kept." });
    if (method === "POST" && use) await store.use(id);
    else if (method === "DELETE" && !use) store.remove(id);
    else return json(res, 405, { error: "method not allowed" });
    return answer();
  };
}
