import type { AppSignIn, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AppAccess } from "../app-actions/contract.ts";

export type AppAccountChange = { app: string; account: string } & (
  | { kind: "connected" | "needs-reconnect" }
  | { kind: "disconnected"; was: Pick<Partial<ConnectedAccount>, "label" | "identity"> }
);

export interface NewAppAccount {
  app: string;
  values?: Record<string, unknown>;
  label?: string;
  /** The account to reconnect. It keeps its id, and its `connectedAt` too when the app says it is the same person's. When the
   * app says it is someone else's, the result is a new account and the old one stays as it was. It is a new account too when
   * the one to reconnect is gone. */
  replaces?: string;
}

export interface NewSignIn extends NewAppAccount {
  /** Other apps of the same `signInCompany`, connected by the same sign-in. */
  also?: string[];
}

export interface AppSignInStart {
  handle: string;
  /** The app's own page, for a window opened by the page that takes the code. */
  url: string;
  /** Our page with one button, for a browser outside the app. It works once and only for this sign-in. */
  page: string;
}

/** Every method but `onChange` asks Home and rejects with `HomeOffline` when Home can't be reached. */
export interface AppAccounts {
  list(): Promise<ConnectedAccount[]>;
  /** Rejects with `AppAccountError` when the account is gone, belongs to another app or needs a reconnect. `refused` is the access
   * the app just turned down: Home answers with the one it holds when that is another by now, and renews it when it is the same.
   * The same one, turned down within a minute of such a renewal or impossible to renew, means the account needs a reconnect. */
  access(app: string, account: string, options?: { refused?: AppAccess }): Promise<{ access: AppAccess; connectedAt: number }>;
  connectWithKey(account: NewAppAccount): Promise<ConnectedAccount>;
  startSignIn(account: NewSignIn): Promise<AppSignInStart>;
  finishSignIn(handle: string, code: string): Promise<AppSignIn>;
  signIn(handle: string): Promise<AppSignIn>;
  disconnect(account: string): Promise<void>;
  /** Called on every device, also for a change made on another one. */
  onChange(listener: (change: AppAccountChange) => void): () => void;
}
