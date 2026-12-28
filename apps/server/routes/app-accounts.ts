import { z } from "zod";

import type { AppSignIn } from "../../../packages/shared/connected-apps.ts";
import { AppConnectError } from "../app-accounts/connect-error.ts";
import type { AppAccounts } from "../app-accounts/contract.ts";
import { AppAccountError } from "../app-accounts/errors.ts";
import { returnedCode } from "../app-accounts/sign-in-address.ts";
import { ACCOUNT_ID } from "../app-accounts/store.ts";
import { HomeOffline } from "../home/vault.ts";
import { PASS, type RouteHandler } from "./table.ts";

const SIGN_IN_START = /^\/api\/connectors\/apps\/([^/]+)\/sign-in$/u;
const KEY = /^\/api\/connectors\/apps\/([^/]+)\/key$/u;
const SIGN_IN = /^\/api\/connectors\/sign-ins\/([a-f0-9]{32})$/u;
const ACCOUNT = /^\/api\/connectors\/accounts\/([a-f0-9]{16})$/u;

const newAccount = z.object({
  values: z.record(z.string(), z.unknown()).optional(),
  label: z.string().trim().min(1).max(60).optional(),
  replaces: z.string().regex(ACCOUNT_ID).optional(),
});
const newSignIn = newAccount.extend({ also: z.array(z.string()).optional() });

export function failureOf(error: unknown): { status: number; body: { error: string; code?: string } } | null {
  if (error instanceof HomeOffline) return { status: error.status, body: { error: "Home is offline, so connected apps can't be used until it's back.", code: "home_offline" } };
  if (error instanceof AppConnectError) return { status: error.status, body: { error: error.message } };
  if (error instanceof AppAccountError) return { status: 409, body: { error: error.message, code: error.reason } };
  return null;
}

export function createAppAccountRoutes({ accounts, finish }: {
  accounts: AppAccounts;
  finish: (handle: string, returned: { code: string; state?: string }) => Promise<AppSignIn>;
}): RouteHandler {
  const appIn = (segment: string): string => {
    try {
      return decodeURIComponent(segment);
    } catch {
      throw new AppConnectError("No such app.", 404);
    }
  };
  const answered: RouteHandler = async ({ req, res, path, method, json, readBody }) => {
    const wanted = async <Body>(app: string, schema: z.ZodType<Body>) => {
      const body = schema.safeParse(await readBody(req, 100_000));
      if (!body.success) throw new AppConnectError("Send {values?, label?, replaces?}, and also? to a sign-in.");
      return { ...body.data, app: appIn(app) };
    };
    if (path === "/api/connectors/accounts" && method === "GET") return json(res, 200, { accounts: await accounts.list() });
    const signInTo = method === "POST" ? SIGN_IN_START.exec(path)?.[1] : undefined;
    if (signInTo) return json(res, 200, await accounts.startSignIn(await wanted(signInTo, newSignIn)));
    const keyFor = method === "POST" ? KEY.exec(path)?.[1] : undefined;
    if (keyFor) return json(res, 201, { account: await accounts.connectWithKey(await wanted(keyFor, newAccount)) });
    const watched = method === "GET" ? SIGN_IN.exec(path)?.[1] : undefined;
    if (watched) return json(res, 200, await accounts.signIn(watched));
    const returnedTo = method === "POST" ? SIGN_IN.exec(path)?.[1] : undefined;
    if (returnedTo) return json(res, 200, await finish(returnedTo, returnedCode(await readBody(req, 20_000))));
    const account = method === "DELETE" ? ACCOUNT.exec(path)?.[1] : undefined;
    if (!account) return PASS;
    await accounts.disconnect(account);
    return json(res, 200, { accounts: await accounts.list() });
  };
  return async (context) => {
    try {
      return await answered(context);
    } catch (error) {
      const failure = failureOf(error);
      if (!failure) throw error;
      return context.json(context.res, failure.status, failure.body);
    }
  };
}
