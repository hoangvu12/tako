import { useEffect, useSyncExternalStore } from "react";

import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import { externalOpener } from "@/lib/app-links";
import { homeIsOffline, useAppAccountSaves, useConnectedApps } from "@/state/server-data/connected-apps";
import { opensPagesExternally } from "@/lib/connector-oauth";
import { t } from "@/lib/i18n";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { pageServer } from "@/lib/page-server";
import { friendlyError } from "@/lib/plain-error";
import type { AppSignIn, ConnectedAccount } from "../../../../packages/shared/connected-apps";
import { savedInWindow } from "@/lib/saved";

const RETURN_ORIGIN = "https://secrets.activepieces.com";
export const SIGN_IN_MS = 15 * 60_000;
const CHECK_MS = 2_500;
const RETURN_GRACE_MS = 4_000;
const KEPT = "tako.appSignIn";
const NOT_ALLOWED = "tako.appsNotAllowed";

export interface AppSignInRequest {
  app: string;
  values?: Record<string, unknown>;
  label?: string;
  replaces?: string;
  also?: string[];
}

export interface AppSignInFlow {
  request: AppSignInRequest;
  device: string;
  step: "opening" | "waiting" | "finishing" | "connected" | "failed";
  askAddress: boolean;
  popupBlocked: boolean;
  problem?: string;
  account?: ConnectedAccount;
}

interface SignInStart { handle: string; url: string; page: string }
interface Attempt extends SignInStart { since: number; device: string }

let flow: AppSignInFlow | null = null;
const NONE: readonly string[] = [];
const notAllowedOn = notAllowedBeforeReload();
let attempt: Attempt | null = null;
let popup: Window | null = null;
let stopWaiting: (() => void) | null = null;
const watchers = new Set<() => void>();

function notAllowedBeforeReload(): Map<string, readonly string[]> {
  try { return new Map(JSON.parse(savedInWindow().getItem(NOT_ALLOWED) ?? "[]") as [string, readonly string[]][]); } catch { return new Map(); }
}

const accountsOf = (device: string) => `${pageServer() ?? ""}|${device}`;
const notAllowedBy = (device: string) => notAllowedOn.get(accountsOf(device)) ?? NONE;

function keepNotAllowed(device: string, apps: readonly string[]): void {
  notAllowedOn.set(accountsOf(device), apps);
  try { savedInWindow().setItem(NOT_ALLOWED, JSON.stringify([...notAllowedOn])); } catch {}
}

const show = (next: AppSignInFlow | null) => {
  flow = next;
  for (const watch of Array.from(watchers)) watch();
};
const update = (part: Partial<AppSignInFlow>) => { if (flow) show({ ...flow, ...part }); };

function keep(): void {
  try {
    if (flow && attempt) savedInWindow().setItem(KEPT, JSON.stringify({ attempt, app: flow.request.app, label: flow.request.label, replaces: flow.request.replaces, also: flow.request.also }));
    else savedInWindow().removeItem(KEPT);
  } catch {}
}

const place = (): "desktop" | "phone" | "browser" => opensPagesExternally() ? "desktop" : externalOpener() ? "phone" : "browser";

const opensOneButtonPage = (device: string) => place() === "desktop" && device === THIS_DEVICE;
const takesCodeItself = (device: string) => place() === "browser" || opensOneButtonPage(device);

const openWindow = (url: string) => window.open(url, "tako-app-sign-in", "popup,width=520,height=720");

function addressToOpen(start: Attempt, page: "one-button" | "provider"): string | null {
  if (page === "provider" || !opensOneButtonPage(start.device)) return mcpSignInLink(start.url);
  const oneButton = new URL(start.page, window.location.origin);
  return oneButton.protocol === "https:" || oneButton.protocol === "http:" ? oneButton.href : null;
}

async function openPage(start: Attempt, page: "one-button" | "provider"): Promise<boolean> {
  const address = addressToOpen(start, page);
  if (!address) throw new Error(t("connectors.invalidAuthorizationUrl"));
  const external = externalOpener();
  if (external) { await external(address); return true; }
  if (opensPagesExternally()) { window.open(address, "_blank", "noopener,noreferrer"); return true; }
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
  update({ step, askAddress: false, popupBlocked: false, problem: undefined, ...part });
  keep();
}

function take(answer: AppSignIn): void {
  if (answer.status === "connected") {
    if (flow) {
      const { device, request } = flow;
      const asked = [request.app, ...request.also ?? []];
      keepNotAllowed(device, [...notAllowedBy(device).filter((app) => !asked.includes(app)), ...answer.notAllowed]);
    }
    settle("connected", { account: answer.accounts[0] });
  } else if (answer.status === "failed") settle("failed", { problem: friendlyError(new Error(answer.message)) });
}

export const signInProblem = (cause: unknown): string => homeIsOffline(cause) ? t("connectApps.homeOffline") : friendlyError(cause, t("connectors.connectFailed"));

async function finish(body: { code: string } | { address: string }): Promise<void> {
  const mine = attempt;
  if (!mine || flow?.step === "finishing") return;
  update({ step: "finishing", problem: undefined });
  try {
    const answer = await apiOf(mine.device)<AppSignIn>(`/api/connectors/sign-ins/${encodeURIComponent(mine.handle)}`, { method: "POST", body: JSON.stringify(body) });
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
      const answer = await apiOf(mine.device)<AppSignIn>(`/api/connectors/sign-ins/${encodeURIComponent(mine.handle)}`);
      if (attempt === mine && flow?.step === "waiting") take(answer);
    } catch {} finally { reading = false; }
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

/** A browser opens a window only from the click itself. */
export async function startAppSignIn(request: AppSignInRequest, device: string): Promise<boolean> {
  cancelAppSignIn();
  if (place() === "browser") popup = openWindow("");
  const mine: AppSignInFlow = { request, device, step: "opening", askAddress: false, popupBlocked: false };
  show(mine);
  const { app, ...body } = request;
  try {
    const start = await apiOf(device)<SignInStart>(`/api/connectors/apps/${encodeURIComponent(app)}/sign-in`, { method: "POST", body: JSON.stringify(body) });
    if (flow !== mine) return true;
    const started = { ...start, device, since: Date.now() };
    attempt = started;
    const opened = await openPage(started, "one-button");
    if (attempt !== started) return true;
    show({ ...mine, step: "waiting", popupBlocked: !opened, askAddress: !takesCodeItself(device) });
    keep();
    wait(started);
    return true;
  } catch (cause) {
    if (flow !== mine) return true;
    popup?.close();
    settle("failed", { problem: signInProblem(cause) });
    return false;
  }
}

export function reopenAppSignIn(): void {
  const mine = attempt;
  if (!mine || !flow) return;
  openPage(mine, flow.askAddress ? "provider" : "one-button").then(
    (opened) => { if (attempt === mine) update({ popupBlocked: !opened }); },
    (cause: unknown) => { if (attempt === mine) update({ problem: signInProblem(cause) }); },
  );
}

export function sendAppSignInAddress(address: string): void {
  void finish({ address });
}

export function cancelAppSignIn(): void {
  stopWaiting?.();
  stopWaiting = null;
  popup?.close();
  popup = null;
  attempt = null;
  show(null);
  keep();
}

function resumeAfterReload(): void {
  try {
    const kept = JSON.parse(savedInWindow().getItem(KEPT) ?? "null") as { attempt: Attempt; app: string; label?: string; replaces?: string; also?: string[] } | null;
    if (!kept || Date.now() - kept.attempt.since >= SIGN_IN_MS) return;
    attempt = kept.attempt;
    flow = { request: { app: kept.app, ...(kept.label ? { label: kept.label } : {}), ...(kept.replaces ? { replaces: kept.replaces } : {}), ...(kept.also ? { also: kept.also } : {}) }, device: kept.attempt.device, step: "waiting", askAddress: true, popupBlocked: false };
    wait(kept.attempt);
  } catch {}
}

let resumed = false;
const subscribe = (watch: () => void) => {
  watchers.add(watch);
  if (!resumed) {
    resumed = true;
    if (!flow) { resumeAfterReload(); if (flow) watch(); }
  }
  return () => { watchers.delete(watch); };
};
const snapshot = () => flow;

export function useAppSignIn(): AppSignInFlow | null {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const shown = useSyncExternalStore(subscribe, snapshot, snapshot);
  const mine = shown?.device === device ? shown : null;
  const { accounts, state } = useConnectedApps();
  const { showNew } = useAppAccountSaves();
  const arriving = mine?.step === "connected" ? mine.account?.id : undefined;
  useEffect(() => { if (arriving) void showNew(); }, [arriving]);
  const canStillArrive = state === "ready" || state === "unread";
  const isListed = !canStillArrive || accounts.some((account) => account.id === arriving && !account.needsReconnect);
  return mine && arriving && !isListed ? { ...mine, step: "finishing" } : mine;
}

export function useNotAllowedApps(): readonly string[] {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const now = () => notAllowedBy(device);
  return useSyncExternalStore(subscribe, now, now);
}

export function clearSettledSignIn(): void {
  if (flow?.step === "connected" || flow?.step === "failed") show(null);
}
