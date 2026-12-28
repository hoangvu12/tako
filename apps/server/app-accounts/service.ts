import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import { setTimeout as wait } from "node:timers/promises";

import type { AppSignIn } from "../../../packages/shared/connected-apps.ts";
import type { AppActions } from "../app-actions/contract.ts";
import { APP_SIGN_IN_LASTS_MS, type AppSignIns } from "../app-sign-ins.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { HomeOffline, type HomeState, type HomeVault } from "../home/vault.ts";
import { createAppAccountRoutes, failureOf } from "../routes/app-accounts.ts";
import type { RouteHandler } from "../routes/table.ts";
import type { SavedSecretsKey } from "../saved-secrets.ts";
import { activepiecesSignIns } from "./activepieces.ts";
import { watchAccounts } from "./changes.ts";
import { AppConnectError } from "./connect-error.ts";
import type { AppAccounts, NewAppAccount } from "./contract.ts";
import { AppAccountError, type AppAccountTrouble } from "./errors.ts";
import { createAccountsOnHome } from "./on-home.ts";
import { returnedCode } from "./sign-in-address.ts";
import { sendPageAnswer, sendSignInPage } from "./sign-in-page.ts";
import { AppAccountStore } from "./store.ts";

const RENEW_EVERY_MS = 5 * 60_000;
const KEY_ARRIVES_WITHIN_MS = 10_000;
const PAGE_PATH = "/api/connectors/sign-in-page/";
const PAGE = /^\/api\/connectors\/sign-in-page\/([\w-]{43})$/u;

export interface AppAccountsDeps {
  dataDir: string;
  key: Pick<SavedSecretsKey, "get">;
  keyArrives: Promise<void> | null;
  runOnHome: HomeVault["runOnHome"];
  actions: AppActions;
  signIns: () => AppSignIns;
  hideInTexts: (secret: string) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

/** The sign-in page and its answer, before the auth gate: only its own secret in the path opens it. */
export type PublicRoute = (res: ServerResponse, url: URL, method: string, body: () => Promise<unknown>) => Promise<boolean>;

type Answer<T> = { value: T } | { trouble: AppAccountTrouble } | { problem: string; status: number } | { away: true };

const answeringWhen = (ready: () => Promise<void>) => <In, Out>(work: (input: In) => Out | Promise<Out>) => async (input: In): Promise<Answer<Out>> => {
  try {
    await ready();
    return { value: await work(input) };
  } catch (error) {
    if (error instanceof HomeOffline) return { away: true };
    if (error instanceof AppAccountError) return { trouble: error.reason };
    if (error instanceof AppConnectError) return { problem: error.message, status: error.status };
    throw error;
  }
};

async function valueOf<T>(asked: Promise<Answer<T>>): Promise<T> {
  const answer = await asked;
  if ("away" in answer) throw new HomeOffline();
  if ("trouble" in answer) throw new AppAccountError(answer.trouble);
  if ("problem" in answer) throw new AppConnectError(answer.problem, answer.status);
  return answer.value;
}

export interface AppAccountsService extends AppAccounts {
  store: AppAccountStore;
  routes: RouteHandler;
  publicRoute: PublicRoute;
  start(link: DeviceLink, home: () => HomeState): void;
}

export function createAppAccounts(deps: AppAccountsDeps): AppAccountsService {
  const { actions } = deps;
  const now = deps.now ?? Date.now;
  const watcher = watchAccounts({ dataDir: deps.dataDir, listed: () => valueOf(onHome.appAccountStates(null)) });
  const store = new AppAccountStore(deps, watcher.look);
  const accounts = createAccountsOnHome({ store, actions, service: activepiecesSignIns(deps.fetch ?? fetch), signIns: deps.signIns, now });

  async function keyArrived(): Promise<void> {
    if (!deps.keyArrives) return;
    const arrived = await Promise.race([deps.keyArrives.then(() => true), wait(KEY_ARRIVES_WITHIN_MS, false, { ref: false })]);
    if (!arrived) throw new HomeOffline();
  }

  const answering = answeringWhen(keyArrived);
  const onHome = deps.runOnHome({
    appAccountList: answering((_none: null) => accounts.list()),
    appAccountStates: answering((_none: null) => accounts.states()),
    appAccountAccess: answering(accounts.access),
    appAccountConnectWithKey: answering(accounts.connectWithKey),
    appSignInStart: answering(accounts.startSignIn),
    appSignInFinish: answering(accounts.finishSignIn),
    appSignInStatus: answering(accounts.signInStatus),
    appAccountDisconnect: answering(accounts.disconnect),
  });

  let page: { secret: string; handle: string; url: string; app: string; label: string; expiresAt: number } | null = null;
  const openPage = () => (page && page.expiresAt > now() ? page : null);

  function noted(handle: string, signIn: AppSignIn): AppSignIn {
    if (signIn.status !== "waiting" && page?.handle === handle) {
      deps.signIns().settled([page.app]);
      page = null;
    }
    return signIn;
  }

  const finish = async (handle: string, returned: { code: string; state?: string }) =>
    noted(handle, await valueOf(onHome.appSignInFinish({ handle, ...returned })));
  const signIn = async (handle: string) => noted(handle, await valueOf(onHome.appSignInStatus(handle)));

  const service: AppAccounts = {
    list: () => valueOf(onHome.appAccountList(null)),
    async access(app, account, { refused } = {}) {
      const { secrets, ...answer } = await valueOf(onHome.appAccountAccess({ app, account, ...(refused ? { refused } : {}) }));
      for (const secret of secrets) deps.hideInTexts(secret);
      return answer;
    },
    connectWithKey: (account: NewAppAccount) => valueOf(onHome.appAccountConnectWithKey(account)),
    async startSignIn(account) {
      const { handle, url } = await valueOf(onHome.appSignInStart(account));
      const secret = randomBytes(32).toString("base64url");
      const { app, also } = account;
      const listing = actions.apps().find((one) => one.id === app);
      page = { secret, handle, url, app, label: (also?.length ? listing?.signInCompany?.name : listing?.label) ?? app, expiresAt: now() + APP_SIGN_IN_LASTS_MS };
      deps.signIns().started(app);
      return { handle, url, page: PAGE_PATH + secret };
    },
    finishSignIn: (handle, code) => finish(handle, { code }),
    signIn,
    disconnect: async (account) => { await valueOf(onHome.appAccountDisconnect(account)); },
    onChange: watcher.onChange,
  };

  return {
    ...service,
    store,
    routes: createAppAccountRoutes({ accounts: service, finish }),
    async publicRoute(res, url, method, body) {
      if (!url.pathname.startsWith(PAGE_PATH)) return false;
      const secret = PAGE.exec(url.pathname)?.[1];
      const opened = openPage();
      if (!opened || secret !== opened.secret) {
        sendPageAnswer(res, 404, { error: "This sign-in is over. Go back to Tako and start again." });
        return true;
      }
      if (method === "GET") {
        sendSignInPage(res, opened.label, opened.url);
        return true;
      }
      if (method !== "POST") {
        sendPageAnswer(res, 405, { error: "method not allowed" });
        return true;
      }
      try {
        let result = await finish(opened.handle, returnedCode(await body()));
        while (result.status === "waiting") {
          await wait(1_000);
          result = await signIn(opened.handle);
        }
        sendPageAnswer(res, 200, result.status === "failed" ? result : { status: result.status });
      } catch (error) {
        const failure = failureOf(error);
        if (!failure) throw error;
        sendPageAnswer(res, failure.status, { error: failure.body.error });
      }
      return true;
    },
    start(link, home) {
      watcher.start(link, home);
      const renewHere = () => {
        const state = home();
        if (state.home && !state.isHome) return;
        keyArrived().then(accounts.renewDue).catch((error: unknown) => console.warn(`Connected apps: sign-ins were not renewed: ${error instanceof Error ? error.message : String(error)}`));
      };
      setInterval(renewHere, RENEW_EVERY_MS).unref();
    },
  };
}
