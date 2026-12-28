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
  logo: string;
  website?: string;
  ways: AppWayIn[];
  actions: number;
  /** Set when one sign-in can connect this app together with every other app of the same `name`. `ticked`: it is chosen beforehand. */
  signInCompany?: { name: string; ticked?: true };
}

export interface AppActionListing {
  name: string;
  label: string;
  about: string;
  effect: AppEffect;
  /** Calls any address of the app's API, so its effect can't be known from the action. */
  raw?: true;
}

/** How Tako hears of an event: `check` asks the app again and again; `push` signs an address up at the app; `by-hand` needs
 * the person to paste that address into the app; `owner` goes only to whoever owns the app's sign-in. */
export type AppEventWay = "check" | "push" | "by-hand" | "owner";

export interface AppEventListing {
  name: string;
  label: string;
  about: string;
  way: AppEventWay;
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
  /** On the app the sign-in was started for: the other apps it connected, and the ones the person did not allow. */
  together?: SignedInTogether;
}

export interface SignedInTogether { apps: string[]; notAllowed: string[] }

export const REPLACED_BY_EMAIL: ReadonlySet<string> = new Set(["imap", "smtp"]);

export const offeredApps = (apps: readonly AppListing[], accounts: readonly ConnectedAccount[]): AppListing[] =>
  apps.filter((app) => !REPLACED_BY_EMAIL.has(app.id) || accounts.some((account) => account.app === app.id));

export const workingAccountsOldestFirst = (accounts: readonly ConnectedAccount[]): ConnectedAccount[] =>
  accounts.filter((account) => !account.needsReconnect).sort((one, other) => one.connectedAt - other.connectedAt);

export const accountForBotWithoutPick = <T extends { id: string }>(working: readonly T[], storedDefault: string | undefined): T | undefined =>
  working.find((account) => account.id === storedDefault) ?? working[0];

export type AppSignIn =
  | { status: "waiting" }
  | { status: "connected"; accounts: ConnectedAccount[]; notAllowed: string[] }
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
  /** The connected account as the app names it: an address, a workspace or a handle. */
  from?: string;
  /** The package version the call was made for. */
  version: string;
}
