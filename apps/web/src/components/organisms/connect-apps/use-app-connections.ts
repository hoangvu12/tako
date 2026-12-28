import { useMemo, useState } from "react";

import { cancelAppSignIn, startAppSignIn, useAppSignIn, useNotAllowedApps, type AppSignInFlow, type AppSignInRequest } from "@/lib/app-sign-in";
import { t } from "@/lib/i18n";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import { useAppListings } from "@/state/server-data/app-catalog";
import { useConnectedApps, type ConnectedAppsState } from "@/state/server-data/connected-apps";
import { offeredApps, type AppListing, type ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import type { HintTone } from "./AppRow";
import { signInTogether, type SignInTogether } from "./sign-in-together";

type AppPhase =
  | { kind: "opening" }
  | { kind: "waiting" }
  | { kind: "failed"; problem: string; tone: HintTone }
  | { kind: "reconnect"; account: ConnectedAccount };

export interface AppConnections {
  listings: AppListing[] | null;
  listFailed: boolean;
  state: ConnectedAppsState;
  ready: boolean;
  flow: AppSignInFlow | null;
  notAllowed: readonly string[];
  accountsOf: (app: string) => ConnectedAccount[];
  isConnected: (app: string) => boolean;
  phaseOf: (listing: AppListing) => AppPhase | null;
  signIn: (request: AppSignInRequest) => void;
  cancel: () => void;
  choosing: { together: SignInTogether; onContinue: (also: string[]) => void; onClose: () => void } | null;
  reload: () => void;
}

export const signInWay = (listing: AppListing) => listing.ways.find((way) => way.kind === "sign-in");
export const keyWay = (listing: AppListing) => listing.ways.find((way) => way.kind === "key");
export const needsNothing = (listing: AppListing) => listing.ways.some((way) => way.kind === "none");
export const connectsOnlyOnComputer = (listing: AppListing) => phoneApp() && keyWay(listing) !== undefined && signInWay(listing) === undefined;
export const connectsInOneClick = (listing: AppListing) => signInWay(listing)?.fields.length === 0;

export const refusalOf = (listing: AppListing, notAllowed: readonly string[]): string | null =>
  notAllowed.includes(listing.id) ? t("connectors.card.notAllowed", { company: listing.signInCompany?.name ?? listing.label }) : null;

function appPhase(listing: AppListing, accounts: readonly ConnectedAccount[], flow: AppSignInFlow | null, notAllowed: readonly string[]): AppPhase | null {
  if (needsNothing(listing)) return null;
  if (flow?.request.app === listing.id) {
    if (flow.step === "opening") return { kind: "opening" };
    if (flow.step === "waiting" || flow.step === "finishing") return { kind: "waiting" };
    if (flow.step === "failed") return { kind: "failed", problem: flow.problem ?? "", tone: "danger" };
  }
  const refusal = refusalOf(listing, notAllowed);
  if (refusal && !accounts.length) return { kind: "failed", problem: refusal, tone: "warn" };
  const stale = accounts.find((account) => account.needsReconnect);
  if (accounts.some((account) => !account.needsReconnect)) return null;
  return stale ? { kind: "reconnect", account: stale } : null;
}

export function useAppConnections(): AppConnections {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const { value: everyApp, failed, askAgain: askForApps } = useAppListings();
  const listFailed = failed && everyApp === null;
  const { state, accounts, askAgain: askForAccounts } = useConnectedApps();
  const flow = useAppSignIn();
  const notAllowed = useNotAllowedApps();
  const listings = useMemo(() => everyApp && offeredApps(everyApp, accounts), [everyApp, accounts]);

  const [asked, setAsked] = useState<{ request: AppSignInRequest; together: SignInTogether } | null>(null);
  const start = (request: AppSignInRequest) => void startAppSignIn(request, device);
  const signIn = (request: AppSignInRequest) => {
    const listing = everyApp?.find((one) => one.id === request.app);
    if (notAllowed.includes(request.app)) return start(request);
    const chosenBefore = flow?.request.app === request.app ? flow.request.also : undefined;
    const together = listing && everyApp && signInTogether(listing, everyApp, accounts, request.replaces !== undefined, chosenBefore);
    if (together) setAsked({ request, together });
    else start(request);
  };

  const accountsOf = (app: string) => accounts.filter((account) => account.app === app);
  return {
    listings, listFailed, state, flow, notAllowed,
    ready: (listings !== null || listFailed) && state !== "unread",
    accountsOf,
    isConnected: (app) => accountsOf(app).some((account) => !account.needsReconnect),
    phaseOf: (listing) => appPhase(listing, accountsOf(listing.id), flow, notAllowed),
    signIn,
    choosing: asked && { together: asked.together, onContinue: (also) => { setAsked(null); start({ ...asked.request, also }); }, onClose: () => setAsked(null) },
    cancel: cancelAppSignIn,
    reload: () => { void askForAccounts(); if (listFailed) void askForApps(); },
  };
}
