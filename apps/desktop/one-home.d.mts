/** How the one-time move to a server of the person's own (one-home.mjs) stands; `place`, the server's name. */
export type OneHomeView = OneHomePhase & { place?: string };
/** Something a move could not carry, by its name, and why. */
export type OneHomeNotCarried = { label: string; error: string };
export type OneHomeFailing = { error: string | null; items?: OneHomeNotCarried[] };
/** A connector that stayed on this computer. */
export type OneHomeStayed = { name: string; needs?: string };
type OneHomePhase =
  /** `chats`: conversations gone of those to go; `failing`: it has failed for a day, or its check found things missing pass
   * after pass, with why and what did not go; `updating`: the server is too old
   * to take a move and updates first. */
  | { phase: "copy"; chats?: { done: number; total: number }; failing?: OneHomeFailing; updating?: true }
  /** `waitingFor`: the bot or room whose work holds the move ("" when it has no name), and `waitingWhat` what it is;
   * neither while it waits for a quiet moment or has not asked yet. */
  | { phase: "wait"; waitingFor?: string; waitingWhat?: "bot" | "room" | "sign-in"; failing?: OneHomeFailing }
  | { phase: "finishing"; failing?: OneHomeFailing }
  /** What arrived, checked on both sides; `at`: when the move was done; `phone`: a phone was paired with this computer; `left`: what the server refused for good, which stayed where it was; `stayed`: connectors that work only on this computer (`needs`: a program My Cloud lacks). */
  | { phase: "done"; at?: number; counts?: OneHomeCounts; phone: boolean; left?: OneHomeNotCarried[]; stayed?: OneHomeStayed[] };
export interface OneHomeCounts { bots: number; skills: number; logins: number; onePassword: boolean; chats: number; routines: number }

/** The server chosen as home; `ended`: it was forgotten in this app before anything ran there. */
export interface OneHomeCloud { origin: string; account: string; name: string; ended: boolean }
type Answer = { ok: boolean; status: number; body: any };

export declare const QUIET_MS: number;
export declare const CHECK_PASSES: number;
export declare const FROZEN_RETRY_MS: number;
export declare const COPY_RETRY_MS: number[];
export declare const FAILING_LINE_MS: number;
export function parseJournal(value: unknown): Record<string, any> | null;
export function rateLimited(error: unknown): boolean;
/** Home is the server by this journal. */
export function awayIn(journal: Record<string, any> | null | undefined): boolean;
export function automationsOn(manifest: unknown): Record<string, boolean>;
export function switchOn(key: string): { method: string; route: string; body: unknown } | null;
export function arrivedCounts(here: unknown, there: unknown): OneHomeCounts;

export function createOneHome(deps: {
  journal: { read(): unknown; write(value: unknown): void };
  cloud(): OneHomeCloud | null;
  send: { move(options?: { final?: boolean }): Promise<unknown>; check(): Promise<{ ok: boolean }>; switches(): Record<string, boolean>; snapshot(): any };
  local: {
    freeze(origin: string): Promise<{ frozen: true } | { busy: string; what?: string }>;
    unfreeze(): Promise<void>;
    frozen(): Promise<boolean>;
    json(route: string): Promise<any>;
  };
  session(): Promise<{ call(method: string, route: string, body?: unknown): Promise<Answer>; close(): Promise<void> }>;
  phone?: { paired(): boolean; stop(): Promise<void> };
  openHome?(): void;
  lastInput?(): number;
  version?: string;
  /** This computer's own copy is the server that answers now. */
  ownCopy?(): boolean;
  onChange?(view: OneHomeView | null): void;
  now?(): number;
  timers?: { set(work: () => void, ms: number): unknown; clear(timer: unknown): void };
  /** Waits for the place the move goes to to answer; throws when it doesn't. */
  reach?(): Promise<void>;
  /** The waits after a failure before the freeze, in place of COPY_RETRY_MS. */
  copyRetryMs?: number[];
  /** Right after launch, this long, a place that didn't answer is tried again soon and counts toward no longer wait. */
  launchGraceMs?: number;
  log?(line: string): void;
}): {
  kick(): Promise<void>;
  view(): OneHomeView | null;
  away(): boolean;
  /** A move or a send under way that restarting this app would cut into. */
  busy(): boolean;
  retry(): Promise<void>;
  /** The copy failed and waits to go again: what it said, and when. */
  trouble(): { error: string; retryAt: number } | null;
  seen(): OneHomeView | null;
  close(): void;
};
