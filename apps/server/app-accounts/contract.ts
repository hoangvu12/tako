import type { AppSignIn, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AppAccess } from "../app-actions/contract.ts";

export interface AppAccountChange {
  kind: "connected" | "disconnected" | "needs-reconnect";
  app: string;
  account: string;
}

export interface NewAppAccount {
  app: string;
  values?: Record<string, unknown>;
  label?: string;
  /** The account to reconnect. It keeps its id, and its `connectedAt` too when the app says it is the same person's. When the
   * app says it is someone else's, the result is a new account and the old one stays as it was. */
  replaces?: string;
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
  /** Refuses an account of another app. `refused` says the app just turned this access down, so Home renews it before
   * answering. */
  access(app: string, account: string, options?: { refused?: boolean }): Promise<{ access: AppAccess; connectedAt: number }>;
  connectWithKey(account: NewAppAccount): Promise<ConnectedAccount>;
  startSignIn(account: NewAppAccount): Promise<AppSignInStart>;
  finishSignIn(handle: string, code: string): Promise<AppSignIn>;
  signIn(handle: string): Promise<AppSignIn>;
  disconnect(account: string): Promise<void>;
  /** Called on every device, also for a change made on another one. */
  onChange(listener: (change: AppAccountChange) => void): () => void;
}
