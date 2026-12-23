import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { AppAccountChange } from "../app-accounts/contract.ts";
import { createAppAccounts, type AppAccountsService } from "../app-accounts/service.ts";
import { createAppSignIns } from "../app-sign-ins.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { json, readBody } from "../harness/http.ts";
import { sharedDocs, type SharedDocsDeps } from "../home/docs.ts";
import { startHome } from "../home/home.ts";
import { homeVault } from "../home/vault.ts";
import { dispatchRoutes, type RouteContext, type RouteHandler } from "../routes/table.ts";
import type { FakeActivepieces } from "./fake-activepieces.ts";

const ACCOUNTS_KEY = "a5".repeat(32);

export interface AppAccountsDevice {
  accounts: AppAccountsService;
  url: string;
  changes: AppAccountChange[];
  hidden: Set<string>;
  server: Server;
}

export async function appAccountsDevice(options: { dataDir: string; activepieces: FakeActivepieces; now: () => number; link?: DeviceLink; keyArrives?: Promise<void> }): Promise<AppAccountsDevice> {
  const { dataDir, activepieces, now, link } = options;
  const vault = homeVault();
  const signIns = createAppSignIns();
  const hidden = new Set<string>();
  let key = options.keyArrives ? null : ACCOUNTS_KEY;
  const keyArrives = options.keyArrives?.then(() => { key = ACCOUNTS_KEY; }) ?? null;
  const accounts = createAppAccounts({
    dataDir, key: { get: () => key }, keyArrives, runOnHome: vault.runOnHome, actions: activepieces.actions, signIns: () => signIns, hideInTexts: (secret) => hidden.add(secret), fetch: activepieces.fetch, now,
  });
  const changes: AppAccountChange[] = [];
  accounts.onChange((change) => changes.push(change));
  const routes: RouteHandler[] = [accounts.routes];
  if (link) {
    const docs = sharedDocs({ dataDir, appAccounts: accounts.store } as Partial<SharedDocsDeps> as SharedDocsDeps).filter((doc) => doc.name === "appAccounts");
    const home = startHome({ dataDir, link, docs, planFor: async () => ({ plan: { staysBehind: [] }, lists: {} }) as never });
    vault.serve(link, home.state);
    accounts.start(link, home.state);
    routes.push(home.routes);
  }
  const server = createServer((req, res) => void (async () => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    if (await accounts.publicRoute(res, url, method, () => readBody(req, 4_096))) return;
    const context = { req, res, url, path: url.pathname, method, json, readBody } as RouteContext;
    if (!await dispatchRoutes(routes, context)) json(res, 404, { error: "no route" });
  })().catch((error: unknown) => json(res, 500, { error: String(error) })));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { accounts, changes, hidden, server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

export async function request(url: string, method = "GET", body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
