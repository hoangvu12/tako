import { useSyncExternalStore } from "react";

import { api } from "@/state/store";
import { externalOpener } from "@/lib/app-links";
import { homeIsOffline, noteConnectedAccount } from "@/lib/connected-apps";
import { t } from "@/lib/i18n";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { friendlyError } from "@/lib/plain-error";
import type { AppSignIn, ConnectedAccount } from "../../../../packages/shared/connected-apps";

/** Where every app sends the person back to: this page hands the code to the window that opened it. */
const RETURN_ORIGIN = "https://secrets.activepieces.com";
/** The server's own limit for one sign-in. */
export const SIGN_IN_MS = 15 * 60_000;
const CHECK_MS = 2_500;
const RETURN_GRACE_MS = 4_000;
const KEPT = "dusk.appSignIn";

export interface AppSignInRequest {
  app: string;
  values?: Record<string, unknown>;
  label?: string;
  replaces?: string;
}

export interface AppSignInFlow {
  request: AppSignInRequest;
  step: "opening" | "waiting" | "finishing" | "connected" | "failed";
  /** Nothing came back by itself: ask for the address the person ended on. */
  askAddress: boolean;
  /** The browser kept the page from opening. */
  blocked: boolean;
  /** Why the last code or address was not taken, or why the sign-in ended. */
  problem?: string;
  account?: ConnectedAccount;
}

interface SignInStart { handle: string; url: string; page: string }
interface Attempt extends SignInStart { since: number }

let flow: AppSignInFlow | null = null;
let attempt: Attempt | null = null;
let popup: Window | null = null;
let stopWaiting: (() => void) | null = null;
const watchers = new Set<() => void>();

const show = (next: AppSignInFlow | null) => {
  flow = next;
  for (const watch of Array.from(watchers)) watch();
};
const update = (part: Partial<AppSignInFlow>) => { if (flow) show({ ...flow, ...part }); };

function keep(): void {
  try {
    if (flow && attempt) sessionStorage.setItem(KEPT, JSON.stringify({ attempt, app: flow.request.app, label: flow.request.label, replaces: flow.request.replaces }));
    else sessionStorage.removeItem(KEPT);
  } catch { /* site data is blocked: a reload starts over */ }
}

const place = (): "desktop" | "phone" | "browser" => window.duskDesktop ? "desktop" : externalOpener() ? "phone" : "browser";

/** The provider's page keeps its opener: that is how the code comes back. */
const openWindow = (url: string) => window.open(url, "dusk-app-sign-in", "popup,width=520,height=720");

/** The page for this place. Once nothing came back on the desktop, the app's own page is the one whose address can be copied. */
function addressToOpen(start: SignInStart, asking: boolean): string | null {
  if (place() !== "desktop" || asking) return mcpSignInLink(start.url);
  const page = new URL(start.page, window.location.origin);
  return page.protocol === "https:" || page.protocol === "http:" ? page.href : null;
}

async function openPage(start: SignInStart, asking: boolean): Promise<boolean> {
  const address = addressToOpen(start, asking);
  if (!address) throw new Error(t("connectors.invalidAuthorizationUrl"));
  const external = externalOpener();
  if (external) { await external(address); return true; }
  // a workspace page inside the desktop app has no opener of its own: window.open is handed to the system browser and returns null
  if (window.duskDesktop) { window.open(address, "_blank", "noopener,noreferrer"); return true; }
  if (popup && !popup.closed) popup.location.replace(address);
  else popup = openWindow(address);
  return popup !== null;
}

function settle(step: "connected" | "failed", part: Partial<AppSignInFlow>): void {
  stopWaiting?.();
  stopWaiting = null;
  if (step === "connected") popup?.close();
  popup = null;
  attempt = null;
  update({ step, askAddress: false, blocked: false, problem: undefined, ...part });
  keep();
}

function take(answer: AppSignIn): void {
  if (answer.status === "connected") {
    noteConnectedAccount(answer.account);
    settle("connected", { account: answer.account });
  } else if (answer.status === "failed") settle("failed", { problem: friendlyError(new Error(answer.message)) });
}

export const signInProblem = (cause: unknown): string => homeIsOffline(cause) ? t("connectApps.homeOffline") : friendlyError(cause, t("connectors.connectFailed"));

async function finish(body: { code: string } | { address: string }): Promise<void> {
  const mine = attempt;
  if (!mine || flow?.step === "finishing") return;
  update({ step: "finishing", problem: undefined });
  try {
    const answer = await api<AppSignIn>(`/api/connectors/sign-ins/${encodeURIComponent(mine.handle)}`, { method: "POST", body: JSON.stringify(body) });
    if (attempt !== mine) return;
    if (answer.status === "waiting") update({ step: "waiting" });
    else take(answer);
  } catch (cause) {
    if (attempt === mine) update({ step: "waiting", askAddress: true, problem: signInProblem(cause) });
  }
}

function wait(mine: Attempt): void {
  stopWaiting?.();
  let reading = false;
  let returned: ReturnType<typeof setTimeout> | undefined;
  const check = async () => {
    if (attempt !== mine || flow?.step !== "waiting" || reading) return;
    if (Date.now() - mine.since >= SIGN_IN_MS) { settle("failed", { problem: t("connectApps.signIn.expired") }); return; }
    if (popup?.closed && !flow.askAddress) update({ askAddress: true });
    reading = true;
    try {
      const answer = await api<AppSignIn>(`/api/connectors/sign-ins/${encodeURIComponent(mine.handle)}`);
      if (attempt === mine && flow?.step === "waiting") take(answer);
    } catch { /* the next check asks again */ } finally { reading = false; }
  };
  const onCode = (event: MessageEvent) => {
    if (event.origin !== RETURN_ORIGIN || !popup || event.source !== popup) return;
    const code = (event.data as { code?: unknown } | null)?.code;
    if (typeof code === "string" && code) void finish({ code });
  };
  const away = () => clearTimeout(returned);
  const back = () => {
    if (document.visibilityState === "hidden") { away(); return; }
    void check();
    away();
    returned = setTimeout(() => { if (attempt === mine && flow?.step === "waiting") update({ askAddress: true }); }, RETURN_GRACE_MS);
  };
  const timer = setInterval(() => void check(), CHECK_MS);
  window.addEventListener("message", onCode);
  window.addEventListener("focus", back);
  window.addEventListener("blur", away);
  document.addEventListener("visibilitychange", back);
  stopWaiting = () => {
    clearInterval(timer);
    away();
    window.removeEventListener("message", onCode);
    window.removeEventListener("focus", back);
    window.removeEventListener("blur", away);
    document.removeEventListener("visibilitychange", back);
  };
}

/** Starts an app's sign-in. Home keeps one at a time, so this ends the one still open. Call it from the click itself: a
 * browser opens a window only then. */
export async function startAppSignIn(request: AppSignInRequest): Promise<void> {
  cancelAppSignIn();
  if (place() === "browser") popup = openWindow("");
  const mine: AppSignInFlow = { request, step: "opening", askAddress: false, blocked: false };
  show(mine);
  const { app, ...body } = request;
  try {
    const start = await api<SignInStart>(`/api/connectors/apps/${encodeURIComponent(app)}/sign-in`, { method: "POST", body: JSON.stringify(body) });
    if (flow !== mine) return;
    const started = { ...start, since: Date.now() };
    attempt = started;
    const opened = await openPage(start, false);
    if (attempt !== started) return;
    show({ ...mine, step: "waiting", blocked: !opened, askAddress: place() === "phone" });
    keep();
    wait(started);
  } catch (cause) {
    if (flow !== mine && attempt === null) return;
    popup?.close();
    settle("failed", { problem: signInProblem(cause) });
  }
}

export function reopenAppSignIn(): void {
  const mine = attempt;
  if (!mine || !flow) return;
  openPage(mine, flow.askAddress).then(
    (opened) => { if (attempt === mine) update({ blocked: !opened }); },
    (cause: unknown) => { if (attempt === mine) update({ problem: signInProblem(cause) }); },
  );
}

export function sendAppSignInAddress(address: string): void {
  void finish({ address: address.trim() });
}

/** Leaves the sign-in, or puts away how it ended. */
export function cancelAppSignIn(): void {
  stopWaiting?.();
  stopWaiting = null;
  popup?.close();
  popup = null;
  attempt = null;
  show(null);
  keep();
}

/** A reload lost the window that would have brought the code back, so the kept sign-in goes on by asking for the address. */
function resumeKept(): void {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { attempt: Attempt; app: string; label?: string; replaces?: string } | null;
    if (!kept || Date.now() - kept.attempt.since >= SIGN_IN_MS) return;
    attempt = kept.attempt;
    flow = { request: { app: kept.app, ...(kept.label ? { label: kept.label } : {}), ...(kept.replaces ? { replaces: kept.replaces } : {}) }, step: "waiting", askAddress: true, blocked: false };
    wait(kept.attempt);
  } catch { /* nothing usable was kept */ }
}

let resumed = false;
const subscribe = (watch: () => void) => {
  watchers.add(watch);
  if (!resumed) {
    resumed = true;
    if (!flow) { resumeKept(); if (flow) watch(); }
  }
  return () => { watchers.delete(watch); };
};
const snapshot = () => flow;

/** The one sign-in under way, or how the last one ended. It goes on while the window that started it is closed. */
export function useAppSignIn(): AppSignInFlow | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Forgets a finished sign-in once a screen has shown its result. */
export function clearSettledSignIn(): void {
  if (flow?.step === "connected" || flow?.step === "failed") show(null);
}
