import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import type { AppField, AppSignIn, AppWayIn, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AppAccess, AppActions } from "../app-actions/contract.ts";
import { APP_SIGN_IN_LASTS_MS, type AppSignIns } from "../app-sign-ins.ts";
import { SignInRefused, type SignInService } from "./activepieces.ts";
import type { AccountState } from "./changes.ts";
import { AppConnectError } from "./connect-error.ts";
import type { NewAppAccount } from "./contract.ts";
import { AppAccountError } from "./errors.ts";
import { signInAddress } from "./sign-in-address.ts";
import { accountView, type AppAccountStore, type AppSignInAccess, type StoredAccount } from "./store.ts";

const RENEW_AHEAD_MS = 10 * 60_000;
const LIFETIME_WHEN_UNSAID_MS = 60 * 60_000;
const TURNED_DOWN_AGAIN_WITHIN_MS = 60_000;
const APP_ANSWERS_WITHIN_MS = 15_000;
const FINISH_ANSWERS_WITHIN_MS = 20_000;

interface PendingSignIn {
  handle: string;
  state: string;
  verifier: string;
  pkce: boolean;
  account: NewAppAccount;
  app: Omit<AppSignInAccess, "tokens" | "expiresAt">;
  expiresAt: number;
  codeUsed: boolean;
  result?: AppSignIn;
}

const OVER: AppSignIn = { status: "failed", message: "This sign-in is over. Start again." };

const withoutRefreshTokens = (tokens: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(tokens, (key, value) => (key === "refresh_token" ? undefined : value))) as Record<string, unknown>;

function secretsIn(value: unknown, isSecret: (key: string) => boolean): string[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, one]) => (typeof one === "string" ? (isSecret(key) ? [one] : []) : secretsIn(one, isSecret)));
}

const refreshToken = (account: StoredAccount): string | undefined => {
  const token = account.signIn?.tokens.refresh_token;
  return typeof token === "string" && token ? token : undefined;
};

function withTokens(app: Omit<AppSignInAccess, "tokens" | "expiresAt">, reply: Record<string, unknown>, now: number, before?: string): AppSignInAccess {
  const refresh = reply.refresh_token || before;
  const seconds = Number(reply.expires_in);
  const lasts = seconds > 0 ? seconds * 1000 : LIFETIME_WHEN_UNSAID_MS;
  return { ...app, tokens: { ...reply, ...(refresh ? { refresh_token: refresh } : {}) }, ...(refresh ? { expiresAt: now + lasts } : {}) };
}

export function createAccountsOnHome(deps: { store: AppAccountStore; actions: AppActions; service: SignInService; signIns: () => AppSignIns; now: () => number }) {
  const { store, actions, service, now } = deps;
  const renewing = new Map<string, Promise<StoredAccount>>();
  const renewedOnRefusal = new Map<string, number>();
  let pending: PendingSignIn | null = null;

  const listing = (app: string) => actions.apps().find((one) => one.id === app);
  const fieldsOf = (app: string, kind: AppWayIn["kind"]): AppField[] => {
    const way = listing(app)?.ways.find((one) => one.kind === kind);
    return way && way.kind !== "none" ? way.fields : [];
  };

  const accessOf = ({ app, signIn, values }: Pick<StoredAccount, "app" | "signIn" | "values">): AppAccess =>
    JSON.parse(JSON.stringify(actions.accessFor(app, signIn ? { way: "sign-in", tokens: withoutRefreshTokens(signIn.tokens), values } : { way: "key", values }))) as AppAccess;

  function secretsOf({ app, way, values, signIn }: StoredAccount): string[] {
    const secretFields = new Set(fieldsOf(app, way).filter((field) => field.kind === "secret").map((field) => field.name));
    return [...secretsIn(values, (key) => secretFields.has(key)), ...secretsIn(withoutRefreshTokens(signIn?.tokens ?? {}), (key) => /(?:^|_)token$/u.test(key))];
  }

  function toReplace({ app, replaces }: NewAppAccount): StoredAccount | undefined {
    if (replaces === undefined) return undefined;
    const old = store.get(replaces);
    if (old?.app !== app) throw new AppConnectError("That account isn't connected any more. Connect the app again.", 404);
    return old;
  }

  function keep(wanted: NewAppAccount, made: Pick<StoredAccount, "way" | "values" | "signIn">, identity: string | undefined): StoredAccount {
    const { app, label } = wanted;
    const old = wanted.replaces === undefined ? undefined : store.get(wanted.replaces);
    const samePerson = Boolean(identity && old?.identity && old.identity.toLowerCase() === identity.toLowerCase());
    const reconnected = old && (samePerson || !identity || !old.identity) ? old : undefined;
    const at = now();
    const account: StoredAccount = {
      ...made, app, id: reconnected?.id ?? randomBytes(8).toString("hex"),
      label: label ?? reconnected?.label ?? identity ?? listing(app)?.label ?? app,
      ...(identity ? { identity } : {}),
      connectedAt: reconnected && samePerson ? reconnected.connectedAt : at,
      signedInAt: Math.max(at, (reconnected?.signedInAt ?? 0) + 1), updatedAt: at,
    };
    renewedOnRefusal.delete(account.id);
    store.put(account);
    return account;
  }

  function checked(app: string, access: AppAccess) {
    const late = new AbortController();
    return Promise.race([actions.check(app, access, late.signal).catch(() => "no-answer" as const), wait(APP_ANSWERS_WITHIN_MS, "no-answer" as const, { ref: false })]).finally(() => late.abort());
  }

  async function connectWithKey(wanted: NewAppAccount): Promise<ConnectedAccount> {
    const { app, values = {} } = wanted;
    const way = listing(app)?.ways.find((one) => one.kind !== "sign-in");
    if (!way) throw new AppConnectError("This app can't be connected with a key.", 404);
    toReplace(wanted);
    const missing = way.kind === "key" ? way.fields.find((field) => field.required && (values[field.name] ?? "") === "") : undefined;
    if (missing) throw new AppConnectError(`Fill in "${missing.label}" first.`);
    const made = { way: way.kind, values };
    const answer = await checked(app, accessOf({ app, values }));
    if (answer === "no-answer") throw new AppConnectError("The app didn't answer, so this couldn't be checked. Try again in a moment.", 502);
    if (!answer.ok) throw new AppConnectError(answer.message);
    return accountView(keep(wanted, made, answer.identity));
  }

  async function startSignIn(account: NewAppAccount): Promise<{ handle: string; url: string }> {
    const { app, values = {} } = account;
    const spec = actions.signInSpec(app);
    if (!spec) throw new AppConnectError("This app has no sign-in.", 404);
    toReplace(account);
    const [handle, state, verifier] = [randomBytes(16).toString("hex"), randomBytes(16).toString("hex"), randomBytes(48).toString("base64url")];
    const clientId = await service.clientId(spec.package);
    const { url, tokenUrl } = signInAddress({ spec, clientId, values, fields: fieldsOf(app, "sign-in"), state, verifier });
    pending = {
      handle, state, verifier, pkce: spec.pkce, account: { ...account, values }, expiresAt: now() + APP_SIGN_IN_LASTS_MS, codeUsed: false,
      app: { package: spec.package, clientId, tokenUrl, ...(spec.authorizationMethod ? { authorizationMethod: spec.authorizationMethod } : {}) },
    };
    deps.signIns().started(app);
    return { handle, url };
  }

  async function claimAndKeep(signIn: PendingSignIn, code: string): Promise<AppSignIn> {
    const { app, values = {} } = signIn.account;
    try {
      const reply = await service.claim(signIn.app, code, signIn.pkce ? signIn.verifier : undefined);
      const made = { way: "sign-in" as const, values, signIn: withTokens(signIn.app, reply, now()) };
      const answer = await checked(app, accessOf({ app, ...made }));
      if (answer === "no-answer") return { status: "connected", account: accountView(keep(signIn.account, made, undefined)) };
      if (!answer.ok) return { status: "failed", message: answer.message };
      return { status: "connected", account: accountView(keep(signIn.account, made, answer.identity)) };
    } catch (error) {
      if (error instanceof SignInRefused) console.warn(`Connected apps: ${app} refused a sign-in (${error.code})`);
      return { status: "failed", message: error instanceof AppConnectError ? error.message : "The app didn't accept the sign-in. Start again." };
    } finally {
      deps.signIns().settled([app]);
    }
  }

  function signInStatus(handle: string): AppSignIn {
    if (pending?.handle !== handle) return OVER;
    return pending.result ?? (!pending.codeUsed && pending.expiresAt <= now() ? OVER : { status: "waiting" });
  }

  async function finishSignIn({ handle, code, state }: { handle: string; code: string; state?: string }): Promise<AppSignIn> {
    const signIn = pending;
    if (signIn?.handle !== handle || signIn.codeUsed || signIn.expiresAt <= now()) return OVER;
    if (state !== undefined && state !== signIn.state) throw new AppConnectError("That address is from another sign-in.");
    signIn.codeUsed = true;
    const finished = claimAndKeep(signIn, code).then((result) => (signIn.result = result));
    return Promise.race([finished, wait(FINISH_ANSWERS_WITHIN_MS, { status: "waiting" } as const, { ref: false })]);
  }

  function needsReconnect(account: StoredAccount): AppAccountError {
    store.put({ ...account, needsReconnect: true });
    return new AppAccountError("needs-reconnect");
  }

  async function renewNow(account: StoredAccount, token: string): Promise<StoredAccount> {
    const signIn = account.signIn!;
    const reply = await service.renew(signIn, token).catch((error: unknown) => {
      if (error instanceof SignInRefused) return error;
      throw error;
    });
    const latest = store.get(account.id);
    if (!latest) throw new AppAccountError("gone");
    if (latest.signedInAt !== account.signedInAt) return latest;
    if (reply instanceof SignInRefused) {
      console.warn(`Connected apps: ${account.app} refused to renew a sign-in (${reply.code})`);
      throw needsReconnect(latest);
    }
    const at = now();
    const { tokens, expiresAt: _before, ...app } = signIn;
    store.put({ ...latest, signIn: withTokens(app, { ...tokens, expires_in: undefined, ...reply }, at, token), updatedAt: at });
    return store.get(account.id)!;
  }

  function renew(account: StoredAccount, token: string): Promise<StoredAccount> {
    const running = renewing.get(account.id) ?? renewNow(account, token).finally(() => renewing.delete(account.id));
    renewing.set(account.id, running);
    return running;
  }

  const isDue = ({ signIn }: StoredAccount) => signIn?.expiresAt !== undefined && signIn.expiresAt - now() <= RENEW_AHEAD_MS;

  async function usable(account: StoredAccount, refused: AppAccess | undefined): Promise<StoredAccount> {
    const token = refreshToken(account);
    if (refused && isDeepStrictEqual(refused, accessOf(account))) {
      const justRenewed = now() - (renewedOnRefusal.get(account.id) ?? -Infinity) < TURNED_DOWN_AGAIN_WITHIN_MS;
      if (!token || (justRenewed && !renewing.has(account.id))) throw needsReconnect(account);
      const renewed = await renew(account, token);
      renewedOnRefusal.set(account.id, now());
      return renewed;
    }
    if (!token || !isDue(account)) return account;
    return renew(account, token).catch((error: unknown) => {
      if (error instanceof AppAccountError || account.signIn!.expiresAt! <= now()) throw error;
      return account;
    });
  }

  return {
    list: (): ConnectedAccount[] => store.list().map(accountView),
    states: (): AccountState[] => store.list().map(({ id, app, signedInAt, needsReconnect: broken }) => ({ id, app, signedInAt, needsReconnect: broken === true })),
    async access({ app, account, refused }: { app: string; account: string; refused?: AppAccess }): Promise<{ access: AppAccess; connectedAt: number; secrets: string[] }> {
      const saved = store.get(account);
      if (saved?.app !== app) throw new AppAccountError("gone");
      if (saved.needsReconnect) throw new AppAccountError("needs-reconnect");
      const current = await usable(saved, refused);
      return { access: accessOf(current), connectedAt: current.connectedAt, secrets: secretsOf(current) };
    },
    connectWithKey,
    startSignIn,
    finishSignIn,
    signInStatus,
    disconnect: (account: string): void => store.remove(account),
    async renewDue(): Promise<void> {
      await Promise.all(store.list().map(async (account) => {
        const token = refreshToken(account);
        if (token && !account.needsReconnect && isDue(account)) await renew(account, token).catch(() => {});
      }));
    },
  };
}
