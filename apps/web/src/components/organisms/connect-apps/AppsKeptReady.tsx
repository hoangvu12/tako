import { useEffect } from "react";

import { useAppListings, useMakersOwnServers } from "@/state/server-data/app-catalog";
import { useConnectedApps } from "@/state/server-data/connected-apps";
import { useLogins } from "@/state/server-data/logins";
import { useMailboxes } from "@/state/server-data/mailboxes";
import { useTokenAppsStatus } from "@/state/server-data/token-apps";
import { useToolServers } from "@/state/server-data/tool-servers";
import type { AppEntry } from "./catalog";
import { listingEntry, nativeEntries } from "./native-entries";

function drawAhead(entries: readonly AppEntry[]): void {
  for (const { icon } of entries) if (icon.image) {
    const image = new Image();
    image.src = icon.image;
    image.decode().catch(() => {});
  }
}

export function AppsKeptReady() {
  const listings = useAppListings().value;
  useMakersOwnServers();
  useConnectedApps();
  useTokenAppsStatus();
  useMailboxes();
  useToolServers();
  useLogins();
  useEffect(() => drawAhead(nativeEntries()), []);
  useEffect(() => { if (listings) drawAhead(listings.map(listingEntry)); }, [listings]);
  return null;
}
