import { PASS, type RouteHandler } from "../routes/table.ts";
import type { AppActions } from "./contract.ts";

const notReady = (): Promise<never> => Promise.reject(new Error("Connecting apps isn't ready yet."));

export function createAppActions(_deps: { dataDir: string }): AppActions & { routes: RouteHandler } {
  return {
    apps: () => [],
    actions: () => [],
    version: () => undefined,
    signInSpec: () => undefined,
    accessFor: () => ({}),
    find: () => [],
    describe: notReady,
    choices: notReady,
    check: notReady,
    run: notReady,
    routes: async ({ res, path, method, json }) => {
      if (path !== "/api/connectors/apps" || method !== "GET") return PASS;
      return json(res, 200, []);
    },
  };
}
