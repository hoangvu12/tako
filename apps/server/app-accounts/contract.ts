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
  /** The account this one takes over; it keeps that account's id. */
  replaces?: string;
}

/** Every method but `onChange` asks Home and rejects with `HomeOffline` when Home can't be reached. */
export interface AppAccounts {
  list(): Promise<ConnectedAccount[]>;
  /** `refused` says the app just turned this access down, so Home renews it before answering. */
  access(account: string, options?: { refused?: boolean }): Promise<AppAccess>;
  connectWithKey(account: NewAppAccount): Promise<ConnectedAccount>;
  startSignIn(account: NewAppAccount): Promise<{ handle: string; url: string }>;
  finishSignIn(handle: string, code: string): Promise<AppSignIn>;
  signIn(handle: string): Promise<AppSignIn>;
  disconnect(account: string): Promise<void>;
  /** Called on every device, also for a change made on another one. */
  onChange(listener: (change: AppAccountChange) => void): () => void;
}
