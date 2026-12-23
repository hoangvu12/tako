import type { ServerResponse } from "node:http";

import type { HomeVault } from "../home/vault.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { AppActions } from "../app-actions/contract.ts";
import type { AppAccounts } from "./contract.ts";

export interface AppAccountsDeps {
  dataDir: string;
  runOnHome: HomeVault["runOnHome"];
  actions: AppActions;
}

/** The sign-in page and its answer, before the auth gate: only its own secret in the path opens it. */
export type PublicRoute = (res: ServerResponse, url: URL, method: string, body: () => Promise<unknown>) => Promise<boolean>;

const notReady = (): Promise<never> => Promise.reject(new Error("Connecting apps isn't ready yet."));

export function createAppAccounts(_deps: AppAccountsDeps): AppAccounts & { routes: RouteHandler; publicRoute: PublicRoute } {
  return {
    list: async () => [],
    access: notReady,
    connectWithKey: notReady,
    startSignIn: notReady,
    finishSignIn: notReady,
    signIn: notReady,
    disconnect: notReady,
    onChange: () => () => {},
    publicRoute: async () => false,
    routes: async ({ res, path, method, json }) => {
      if (path !== "/api/connectors/accounts" || method !== "GET") return PASS;
      return json(res, 200, { accounts: [] });
    },
  };
}
