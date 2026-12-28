import { useMemo } from "react";

import { cancelAppSignIn, startAppSignIn, useAppSignIn, type AppSignInFlow, type AppSignInRequest } from "@/lib/app-sign-in";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import { useAppListings } from "@/state/server-data/app-catalog";
import { useConnectedApps, type ConnectedAppsState } from "@/state/server-data/connected-apps";
import { offeredApps, type AppListing, type ConnectedAccount } from "../../../../../../packages/shared/connected-apps";

type AppPhase =
  | { kind: "opening" }
  | { kind: "waiting" }
  | { kind: "failed"; problem: string }
  | { kind: "reconnect"; account: ConnectedAccount };

export interface AppConnections {
  listings: AppListing[] | null;
  listFailed: boolean;
  state: ConnectedAppsState;
  ready: boolean;
  flow: AppSignInFlow | null;
  accountsOf: (app: string) => ConnectedAccount[];
  isConnected: (app: string) => boolean;
  phaseOf: (listing: AppListing) => AppPhase | null;
  signIn: (request: AppSignInRequest) => void;
  cancel: () => void;
  reload: () => void;
}

export const signInWay = (listing: AppListing) => listing.ways.find((way) => way.kind === "sign-in");
export const keyWay = (listing: AppListing) => listing.ways.find((way) => way.kind === "key");
export const needsNothing = (listing: AppListing) => listing.ways.some((way) => way.kind === "none");
export const connectsOnlyOnComputer = (listing: AppListing) => phoneApp() && keyWay(listing) !== undefined && signInWay(listing) === undefined;
export const connectsInOneClick = (listing: AppListing) => signInWay(listing)?.fields.length === 0;

function appPhase(listing: AppListing, accounts: readonly ConnectedAccount[], flow: AppSignInFlow | null): AppPhase | null {
  if (needsNothing(listing)) return null;
  if (flow?.request.app === listing.id) {
    if (flow.step === "opening") return { kind: "opening" };
    if (flow.step === "waiting" || flow.step === "finishing") return { kind: "waiting" };
    if (flow.step === "failed") return { kind: "failed", problem: flow.problem ?? "" };
  }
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
  const listings = useMemo(() => everyApp && offeredApps(everyApp, accounts), [everyApp, accounts]);

  const accountsOf = (app: string) => accounts.filter((account) => account.app === app);
  return {
    listings, listFailed, state, flow,
    ready: (listings !== null || listFailed) && state !== "unread",
    accountsOf,
    isConnected: (app) => accountsOf(app).some((account) => !account.needsReconnect),
    phaseOf: (listing) => appPhase(listing, accountsOf(listing.id), flow),
    signIn: (request) => void startAppSignIn(request, device),
    cancel: cancelAppSignIn,
    reload: () => { void askForAccounts(); if (listFailed) void askForApps(); },
  };
}
