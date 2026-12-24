import type { AppDoor } from "../app-door/door.ts";
import type { Routine } from "../routines.ts";
import { PASS, type RouteHandler } from "./table.ts";

const CHOICES = /^\/api\/routines\/([\w-]+)\/event-choices$/u;

export function createRoutineEventRoutes(deps: { routine(id: string): Routine | undefined; choices: AppDoor["eventChoices"] }): RouteHandler {
  return async ({ res, url, path, method, json }) => {
    const id = method === "GET" ? CHOICES.exec(path)?.[1] : undefined;
    if (!id) return PASS;
    const routine = deps.routine(id), event = routine?.probe?.event, field = url.searchParams.get("field");
    if (!routine || !event || !field) return json(res, 404, { error: "no such setting" });
    try {
      return json(res, 200, { choices: await deps.choices(routine.botId, event, field) });
    } catch (error) {
      return json(res, 502, { error: (error as Error).message });
    }
  };
}
