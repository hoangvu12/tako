import type { AppActionListing, AppListing } from "../../../packages/shared/connected-apps.ts";

/** What a package gets as its `auth`. Holds secrets: never logged, never written to disk outside Home. */
export type AppAccess = Record<string, unknown>;

export interface AppFile {
  name: string;
  bytes: Uint8Array;
}

export interface AppRun {
  app: string;
  action: string;
  access: AppAccess;
  input: Record<string, unknown>;
  files: AppFile[];
  signal?: AbortSignal;
}

export type AppRunFailure =
  /** The app turned the access down. */
  | "signed-out"
  /** The account may not do this. */
  | "not-allowed"
  | "wrong-input"
  | "too-many-requests"
  /** Nothing was started. */
  | "not-started"
  /** Started, and the app may or may not have done it. */
  | "unknown";

export type AppRunResult =
  | { ok: true; output: unknown; files: AppFile[] }
  | { ok: false; why: AppRunFailure; message: string; status?: number };

export interface AppActions {
  apps(): AppListing[];
  actions(app: string): AppActionListing[];
  version(app: string): string | undefined;
  find(words: string, apps?: readonly string[]): { app: string; action: AppActionListing }[];
  /** The action's input as a JSON schema. */
  describe(app: string, action: string): Promise<Record<string, unknown>>;
  choices(run: Omit<AppRun, "files"> & { field: string; search?: string }): Promise<{ label: string; value: unknown }[]>;
  check(app: string, access: AppAccess): Promise<{ ok: true; identity?: string } | { ok: false; message: string }>;
  run(run: AppRun): Promise<AppRunResult>;
}
