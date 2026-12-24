export type AppEffect = "read" | "write" | "delete";

export interface AppField {
  name: string;
  label: string;
  help?: string;
  kind: "text" | "long-text" | "secret" | "number" | "yes-no" | "choice";
  required: boolean;
  choices?: { label: string; value: string }[];
}

export type AppWayIn =
  | { kind: "sign-in"; fields: AppField[] }
  | { kind: "key"; fields: AppField[]; help?: string }
  | { kind: "none" };

export interface AppListing {
  id: string;
  label: string;
  about: string;
  categories: string[];
  website?: string;
  ways: AppWayIn[];
  actions: number;
}

export interface AppActionListing {
  name: string;
  label: string;
  about: string;
  effect: AppEffect;
  /** Calls any address of the app's API, so its effect can't be known from the action. */
  raw?: true;
}

export interface ConnectedAccount {
  id: string;
  app: string;
  label: string;
  /** The address or user name at the app, when the app tells it. */
  identity?: string;
  way: AppWayIn["kind"];
  connectedAt: number;
  needsReconnect?: true;
}

/** Apps whose work Tako's own Email does: only a person who connected one still has it. */
export const REPLACED_BY_EMAIL: ReadonlySet<string> = new Set(["imap", "smtp"]);

export const offeredApps = (apps: readonly AppListing[], accounts: readonly ConnectedAccount[]): AppListing[] =>
  apps.filter((app) => !REPLACED_BY_EMAIL.has(app.id) || accounts.some((account) => account.app === app.id));

export const workingAccountsOldestFirst = (accounts: readonly ConnectedAccount[]): ConnectedAccount[] =>
  accounts.filter((account) => !account.needsReconnect).sort((one, other) => one.connectedAt - other.connectedAt);

export const accountForBotWithoutPick = <T extends { id: string }>(working: readonly T[], storedDefault: string | undefined): T | undefined =>
  working.find((account) => account.id === storedDefault) ?? working[0];

export type AppSignIn =
  | { status: "waiting" }
  | { status: "connected"; account: ConnectedAccount }
  | { status: "failed"; message: string };

export interface AppCallTarget {
  id: string;
  action: string;
  label: string;
  effect: AppEffect;
  raw?: true;
  account: string;
  /** The account's `connectedAt` when the call was made: another value means another sign-in stands behind the id. */
  connectedAt: number;
  /** The account's own address, shown as "From" on a mail card. */
  from?: string;
  /** The package version the call was made for. */
  version: string;
}
