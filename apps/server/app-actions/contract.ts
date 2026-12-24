import type { AppActionListing, AppEventListing, AppListing } from "../../../packages/shared/connected-apps.ts";
import type { EventMemory, EventReply, EventStep } from "./runner-protocol.ts";

/** What a package gets as its `auth`. Holds secrets: never logged, never written to disk outside Home. */
export type AppAccess = Record<string, unknown>;

/** In an action's input, `{ "$file": "<ref>" }` stands where the file goes; in its output, where one came from. */
export interface AppFile {
  ref: string;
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
  /** Called once the package is there and the action starts next. When it throws, nothing is started. */
  beforeStart?: () => void;
}

/** How an app's own sign-in works. `{name}` in an address is filled from the field of that name. */
export interface AppSignInSpec {
  package: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  /** Always with S256. */
  pkce: boolean;
  /** Everything the app wants in the address besides the client, redirect, scopes, state and PKCE. Nothing is added to it. */
  parameters: Record<string, string>;
  authorizationMethod?: "HEADER" | "BODY";
}

export type AppCredentials =
  | { way: "key"; values: Record<string, unknown> }
  | { way: "sign-in"; tokens: Record<string, unknown>; values: Record<string, unknown> };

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

export interface AppEventRun extends EventStep {
  app: string;
  signal?: AbortSignal;
  /** Called once the package is there and the event starts next. When it throws, nothing is started. */
  beforeStart?: () => void;
}

export type AppEventResult =
  | { ok: true; items: unknown[]; memory: EventMemory; reply?: EventReply }
  | { ok: false; why: AppRunFailure; message: string; status?: number };

export interface AppActions {
  apps(): AppListing[];
  actions(app: string): AppActionListing[];
  events(app: string): AppEventListing[];
  version(app: string): string | undefined;
  signInSpec(app: string): AppSignInSpec | undefined;
  /** The credentials in the shape the app's package expects. */
  accessFor(app: string, credentials: AppCredentials): AppAccess;
  find(words: string, apps?: readonly string[]): { app: string; action: AppActionListing }[];
  findEvents(words: string, apps?: readonly string[]): { app: string; event: AppEventListing }[];
  /** The action's input as a JSON schema. */
  describe(app: string, action: string): Promise<Record<string, unknown>>;
  /** The event's settings as a JSON schema. */
  describeEvent(app: string, event: string): Promise<Record<string, unknown>>;
  runEvent(run: AppEventRun): Promise<AppEventResult>;
  /** With `of: "event"`, `action` is an event's name. */
  choices(run: Omit<AppRun, "files"> & { field: string; search?: string; of?: "event" }): Promise<{ label: string; value: unknown }[]>;
  check(app: string, access: AppAccess, signal?: AbortSignal): Promise<{ ok: true; identity?: string } | { ok: false; message: string }>;
  run(run: AppRun): Promise<AppRunResult>;
}
