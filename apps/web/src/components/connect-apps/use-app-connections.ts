import { useEffect, useMemo, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { appListingsNow, loadAppListings } from "@/lib/app-listings";
import { cancelAppSignIn, startAppSignIn, useAppSignIn, type AppSignInFlow, type AppSignInRequest } from "@/lib/app-sign-in";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import { preloadConnectedApps, useConnectedApps, type ConnectedAppsState } from "@/lib/connected-apps";
import { offeredApps, type AppListing, type ConnectedAccount } from "../../../../../packages/shared/connected-apps";

export type AppPhase =
  | { kind: "checking" }
  | { kind: "unchecked" }
  | { kind: "connect" }
  | { kind: "opening" }
  | { kind: "waiting"; flow: AppSignInFlow }
  | { kind: "failed"; problem: string }
  | { kind: "reconnect"; account: ConnectedAccount }
  | { kind: "connected" }
  | { kind: "included" };

export interface AppConnections {
  listings: AppListing[] | null;
  listFailed: boolean;
  state: ConnectedAppsState;
  ready: boolean;
  flow: AppSignInFlow | null;
  accountsOf: (app: string) => ConnectedAccount[];
  isConnected: (app: string) => boolean;
  phaseOf: (listing: AppListing) => AppPhase;
  signIn: (request: AppSignInRequest) => void;
  cancel: () => void;
  reload: () => void;
}

export const signInWay = (listing: AppListing) => listing.ways.find((way) => way.kind === "sign-in");
export const keyWay = (listing: AppListing) => listing.ways.find((way) => way.kind === "key");
export const needsNothing = (listing: AppListing) => listing.ways.some((way) => way.kind === "none");
export const connectsOnlyOnComputer = (listing: AppListing) => phoneApp() && keyWay(listing) !== undefined && signInWay(listing) === undefined;
export const connectsInOneClick = (listing: AppListing) => signInWay(listing)?.fields.length === 0;

export function appPhase(listing: AppListing, accounts: readonly ConnectedAccount[], state: ConnectedAppsState, flow: AppSignInFlow | null): AppPhase {
  if (needsNothing(listing)) return { kind: "included" };
  if (flow?.request.app === listing.id) {
    if (flow.step === "opening") return { kind: "opening" };
    if (flow.step === "waiting" || flow.step === "finishing") return { kind: "waiting", flow };
    if (flow.step === "failed") return { kind: "failed", problem: flow.problem ?? "" };
  }
  const stale = accounts.find((account) => account.needsReconnect);
  if (accounts.some((account) => !account.needsReconnect)) return { kind: "connected" };
  if (stale) return { kind: "reconnect", account: stale };
  if (state === "unread") return { kind: "checking" };
  if (state === "home-offline" || state === "failed") return { kind: "unchecked" };
  return { kind: "connect" };
}

export function useAppConnections(): AppConnections {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const [everyApp, setEveryApp] = useState(appListingsNow);
  const [listFailed, setListFailed] = useState(false);
  const [reloads, setReloads] = useState(0);
  const { state, accounts } = useConnectedApps();
  const flow = useAppSignIn();
  const listings = useMemo(() => everyApp && offeredApps(everyApp, accounts), [everyApp, accounts]);

  useEffect(() => {
    let alive = true;
    setListFailed(false);
    void preloadConnectedApps({ force: true, device });
    loadAppListings().then((list) => { if (alive) setEveryApp(list); }, () => { if (alive) setListFailed(true); });
    return () => { alive = false; };
  }, [reloads, device]);

  const reload = () => setReloads((count) => count + 1);
  useRereadOn(["connected-apps"], reload);
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  const accountsOf = (app: string) => accounts.filter((account) => account.app === app);
  return {
    listings, listFailed, state, flow,
    ready: (listings !== null || listFailed) && state !== "unread",
    accountsOf,
    isConnected: (app) => accountsOf(app).some((account) => !account.needsReconnect),
    phaseOf: (listing) => appPhase(listing, accountsOf(listing.id), state, flow),
    signIn: (request) => void startAppSignIn(request, device),
    cancel: cancelAppSignIn,
    reload,
  };
}
