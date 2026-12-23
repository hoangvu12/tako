import type { HomeVault } from "../home/vault.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { AppActions } from "../app-actions/contract.ts";
import type { AppAccounts } from "./contract.ts";

export interface AppAccountsDeps {
  dataDir: string;
  runOnHome: HomeVault["runOnHome"];
  actions: AppActions;
}

const notReady = (): Promise<never> => Promise.reject(new Error("Connecting apps isn't ready yet."));

export function createAppAccounts(_deps: AppAccountsDeps): AppAccounts & { routes: RouteHandler } {
  return {
    list: async () => [],
    access: notReady,
    connectWithKey: notReady,
    startSignIn: notReady,
    finishSignIn: notReady,
    signIn: notReady,
    disconnect: notReady,
    onChange: () => () => {},
    routes: async ({ res, path, method, json }) => {
      if (path !== "/api/connectors/accounts" || method !== "GET") return PASS;
      return json(res, 200, { accounts: [] });
    },
  };
}
