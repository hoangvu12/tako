import { z } from "zod";

import type { ToDoItem } from "../../../packages/shared/to-do.ts";
import { HomeOffline } from "../home/vault.ts";
import { hasAllWords } from "../memory-entries.ts";
import type { RequestAuth } from "../request-auth.ts";
import { toDoChangeSchema, toDoInputSchema } from "../to-do/to-do-fields.ts";
import { TO_DO_REFUSALS, type ToDoAnswer } from "../to-do/to-do-list.ts";
import type { ToDoOnHome } from "../to-do/to-do-on-home.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface ToDoRouteDeps {
  list: Pick<ToDoOnHome, "toDosShown" | "toDoArchive" | "addToDo" | "changeToDo" | "removeToDo">;
  mayChange(auth: RequestAuth): boolean;
  whyNoChangeFrom(threadId: string): string | null;
}

const MOST_BYTES = 64_000;

const answered = ({ res, json }: Pick<RouteContext, "res" | "json">, answer: ToDoAnswer): void =>
  ("refused" in answer ? json(res, answer.refused === "gone" ? 404 : 409, { error: `${TO_DO_REFUSALS[answer.refused]}${answer.item ? ` [${answer.item.id}]` : ""}` }) : json(res, 200, answer.item));

export function createToDoRoutes({ list, mayChange, whyNoChangeFrom }: ToDoRouteDeps): RouteHandler {
  async function answer({ req, res, url, path, method, json, readBody }: RouteContext, isBot: boolean): Promise<typeof PASS | void> {
    const query = url.searchParams.get("q") ?? "", asked = <Item extends ToDoItem>(items: Item[]): Item[] => items.filter(({ name, line, nextStep, notes, source }) => hasAllWords([name, line, nextStep, notes, source].join(" "), query));
    if (path === "/api/to-do" && method === "GET") return json(res, 200, { items: asked(await list.toDosShown()) });
    if (path === "/api/to-do/archive" && method === "GET") return json(res, 200, { items: asked(await list.toDoArchive()) });
    if (path === "/api/to-do" && method === "POST") {
      const input = toDoInputSchema.safeParse(await readBody(req, MOST_BYTES));
      if (!input.success) return json(res, 400, { error: z.prettifyError(input.error) });
      return answered({ res, json }, await list.addToDo(input.data, isBot ? "bot" : "person"));
    }
    const item = /^\/api\/to-do\/([\w-]+)$/u.exec(path);
    if (item && method === "PATCH") {
      const change = toDoChangeSchema.safeParse(await readBody(req, MOST_BYTES));
      if (!change.success) return json(res, 400, { error: z.prettifyError(change.error) });
      return answered({ res, json }, await list.changeToDo(item[1]!, change.data, isBot ? "bot-they-asked" : "person"));
    }
    if (item && method === "DELETE") {
      return await list.removeToDo(item[1]!) ? json(res, 200, { ok: true }) : json(res, 404, { error: TO_DO_REFUSALS.gone });
    }
    return PASS;
  }

  return async (asked) => {
    const { res, path, method, auth, json } = asked;
    if (path !== "/api/to-do" && !path.startsWith("/api/to-do/")) return PASS;
    if (!mayChange(auth)) return json(res, 403, { error: "forbidden" });
    const askedIn = auth.kind === "loopback" ? auth.askedInThread : undefined;
    const refused = method !== "GET" && askedIn ? whyNoChangeFrom(askedIn) : null;
    if (refused) return json(res, 403, { error: refused });
    try {
      return await answer(asked, askedIn !== undefined);
    } catch (error) {
      if (error instanceof HomeOffline) return json(res, error.status, { error: "Your home device is offline, and the list is kept there." });
      throw error;
    }
  };
}
