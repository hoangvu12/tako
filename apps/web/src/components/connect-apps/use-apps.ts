import { useEffect, useMemo, useState } from "react";

import { useStore } from "@/state/store";
import { connectorDescription } from "@/lib/app-catalog";
import { loadAppListings } from "@/lib/app-listings";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { HOSTED_MCP_APPS, type HostedConnections, type HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { listLogins } from "@/lib/logins";
import { useMcpServers } from "@/lib/mcp-servers";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import { tokenApp, type TokenAppId } from "../../../../../packages/shared/app-tokens";
import type { AppListing } from "../../../../../packages/shared/connected-apps";
import type { DirectoryApp } from "../../../../../packages/shared/connector-directory";
import type { OnePasswordStatus } from "../../../../../packages/shared/logins";
import type { PillAction, RowState } from "./AppRow";
import { grokCategories, type AppEntry, type Connection } from "./catalog";
import { idsOf, mergeEntries } from "./merge";
import { CUSTOM_MCP, EMAIL, GMAIL, listingEntry, nativeEntries, OWN_SERVER_ICON, remoteIcon } from "./native-entries";
import { connectsInOneClick, keyWay, needsNothing, signInWay, useAppConnections, type AppConnections } from "./use-app-connections";
import { gmailBoxes, useMailboxes, type Mailboxes } from "./use-mailboxes";
import { prefetchRemoteApps, useRemoteApps, type RemoteApps } from "./use-remote-apps";
import { useTokenApps, type TokenApps } from "./use-token-apps";
import { formatCount } from "./window-parts";

export type WayKey = "own" | "token" | "remote" | "sign-in" | "key" | "none";

// the longest the window waits for what it has not read yet before it draws its rows anyway
const READY_WAIT_MS = 1_200;
const OWN_KINDS: ReadonlySet<AppEntry["kind"]> = new Set(["native", "hosted", "logins", "token"]);

// what the last open learned, so the next one draws its first frame with it instead of filling in
const memory = { hosted: new Map<string, HostedConnections>(), onePassword: new Map<string, OnePasswordStatus>() };
// a row keeps the place it was first drawn in for the whole session, whichever source answers later
const rowOrder = new Map<string, number>();

/** The merged list in the order its rows were first drawn, new rows after. */
export function stableOrder(entries: readonly AppEntry[], order: Map<string, number> = rowOrder): AppEntry[] {
  for (const entry of entries) if (!order.has(entry.id)) order.set(entry.id, order.size);
  return [...entries].sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

function decodeImage(src: string): Promise<void> {
  const image = new Image();
  image.src = src;
  return image.decode().catch(() => {});
}

/** What the window's first frame shows, read ahead: the catalog, what is connected and every bundled logo, so it opens
 * complete instead of filling in. */
export function prepareConnectApps(): Promise<void> {
  const icons = (entries: readonly AppEntry[]) => Promise.all(entries.flatMap(({ icon }) => (icon.image ? [decodeImage(icon.image)] : [])));
  return Promise.allSettled([
    icons(nativeEntries()),
    loadAppListings().then((listings) => icons(listings.map(listingEntry))),
    preloadConnectedApps(),
    prefetchRemoteApps(),
    memory.onePassword.has(THIS_DEVICE) ? null : listLogins().then((answer) => { if (!memory.onePassword.has(THIS_DEVICE)) memory.onePassword.set(THIS_DEVICE, answer.onePassword ?? { connected: false }); }),
  ]).then(() => {});
}

export const accountCount = (count: number): string => t(count === 1 ? "connectApps.accountCount.one" : "connectApps.accountCount.many", { count: formatCount(count) });

export interface Apps {
  entries: AppEntry[];
  /** By any of the ids a row folds in. */
  byId: ReadonlyMap<string, AppEntry>;
  /** Everything the first frame needs has answered, or had its time. */
  ready: boolean;
  connections: AppConnections;
  remote: RemoteApps;
  tokens: TokenApps;
  mailboxes: Mailboxes;
  onePassword: OnePasswordStatus | null;
  setOnePassword: (status: OnePasswordStatus) => void;
  setHosted: (connections: HostedConnections) => void;
  /** How many servers of their own the person added. */
  ownServers: number;
  /** A refused token account the app's page opens on, ready to sign in again in its place. */
  replacing: { app: string; id: string } | null;
  connection: (entry: AppEntry) => Connection;
  ownConnected: (entry: AppEntry) => boolean;
  /** Connected, or was and needs the person: what Your apps lists. */
  isMine: (entry: AppEntry) => boolean;
  listingOf: (entry: AppEntry) => AppListing | undefined;
  vendorOf: (entry: AppEntry) => DirectoryApp | undefined;
  signsInItself: (entry: AppEntry) => boolean;
  tokenCardConnects: (entry: AppEntry) => boolean;
  waysOf: (entry: AppEntry) => WayKey[];
  rowOf: (entry: AppEntry) => RowState;
}

const onOneLine = (description: string) => description.replace(/[.。]$/u, "");

/** Every app the window lists, whichever system connects it, and where each stands. */
export function useApps({ forBot, open, openServers }: { forBot: boolean; open: (id: string) => void; openServers: () => void }): Apps {
  const { state } = useStore();
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const request = useDeviceApi();
  const connections = useAppConnections();
  const tokens = useTokenApps();
  const mailboxes = useMailboxes();
  const remote = useRemoteApps({ needsPanel: () => window.duskDesktop?.remoteClient?.active === true, openPanel: openServers });
  const mcpServers = useMcpServers().servers;
  const [hosted, setHosted] = useState<HostedConnections | null>(() => memory.hosted.get(device) ?? null);
  const [onePassword, setOnePassword] = useState<OnePasswordStatus | null>(() => memory.onePassword.get(device) ?? null);
  const [replacing, setReplacing] = useState<{ app: string; id: string } | null>(null);
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), READY_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (hosted) memory.hosted.set(device, hosted);
    if (onePassword) memory.onePassword.set(device, onePassword);
  }, [device, hosted, onePassword]);
  useEffect(() => {
    let alive = true;
    listLogins(request).then((answer) => { if (alive) setOnePassword(answer.onePassword ?? { connected: false }); }).catch(() => { if (alive) setOnePassword(null); });
    return () => { alive = false; };
  }, [request]);

  const listings = useMemo(() => new Map((connections.listings ?? []).map((listing) => [listing.id, listing])), [connections.listings]);
  const ready = (connections.ready && remote.settled && mcpServers !== null) || waited;
  const ownServerNames = JSON.stringify((mcpServers ?? [])
    .filter((server) => !server.bot && !remote.ownsServer(server.name) && !HOSTED_MCP_APPS.some((app) => server.name === app.id || server.name.startsWith(`${app.id}-`)))
    .map((server) => server.name));
  const ownServers = useMemo(() => JSON.parse(ownServerNames) as string[], [ownServerNames]);
  const entries = useMemo<AppEntry[]>(() => {
    const catalog = (connections.listings ?? []).map(listingEntry);
    const vendors = remote.apps
      .map((app): AppEntry => ({
        id: app.id, kind: "remote", label: app.label, description: connectorDescription({ label: app.label, blurb: app.description }), categories: grokCategories(app.categories),
        icon: remoteIcon(app), website: app.domain ?? undefined, keywords: `${app.id} mcp`,
      }));
    const own = ownServers.map((name): AppEntry => ({ id: `mcp:${name}`, kind: "custom", label: name, description: t("connectApps.mcpServer"), categories: [], icon: OWN_SERVER_ICON, keywords: "mcp custom" }));
    const merged = [...mergeEntries([...nativeEntries(), ...catalog, ...vendors]), ...own];
    return ready ? stableOrder(merged) : merged;
  }, [connections.listings, remote.apps, ownServers, ready]);
  const serverOn = useMemo(() => new Map((mcpServers ?? []).map((server) => [`mcp:${server.name}`, server.enabled])), [mcpServers]);
  const remoteApps = useMemo(() => new Map(remote.apps.map((app) => [app.id, app])), [remote.apps]);
  const byId = useMemo(() => {
    const map = new Map<string, AppEntry>();
    for (const entry of entries) for (const id of idsOf(entry).slice(1)) if (!map.has(id)) map.set(id, entry);
    for (const entry of entries) map.set(entry.id, entry);
    return map;
  }, [entries]);

  const boxesOf = (entry: AppEntry) => {
    const accounts = mailboxes.status?.accounts ?? [];
    return entry.id === EMAIL ? accounts : entry.id === GMAIL ? gmailBoxes(accounts) : [];
  };
  /** How the row's own way in stands, before the other ways it folds in. */
  const ownConnection = (entry: AppEntry): Connection => {
    const { id, kind } = entry;
    const known = (value: boolean | null | undefined): Connection => value == null ? "unknown" : value ? "connected" : "disconnected";
    if (kind === "app") return connections.isConnected(id) ? "connected" : "disconnected";
    if (kind === "remote") return remote.connection(id);
    if (kind === "custom") return known(serverOn.get(id));
    if (kind === "logins") return known(onePassword?.connected);
    if (kind === "hosted") return known(hosted?.[id as HostedMcpAppId]);
    if (kind === "token") return tokens.status ? (tokens.accounts(id).length ? "connected" : "disconnected") : "unknown";
    if (id === "x") return known(state.config ? state.config.treg?.configured === true : null);
    if (id === EMAIL || id === GMAIL) return known(mailboxes.status && boxesOf(entry).length > 0);
    return "disconnected";
  };
  const listConnected = (entry: AppEntry) => [entry.kind === "app" ? entry.id : entry.app, ...(entry.aliases ?? [])]
    .some((id) => id !== undefined && connections.isConnected(id));
  const connection = (entry: AppEntry): Connection => {
    const own = ownConnection(entry);
    if (own === "connected") return own;
    return listConnected(entry) || (entry.remote !== undefined && remote.connection(entry.remote) === "connected") ? "connected" : own;
  };

  const listingOf = (entry: AppEntry) => {
    const id = entry.kind === "app" ? entry.id : entry.app;
    return id === undefined ? undefined : listings.get(id);
  };
  const vendorOf = (entry: AppEntry) => entry.kind === "remote" ? remoteApps.get(entry.id) : entry.remote ? remoteApps.get(entry.remote) : undefined;
  const hasOwnCard = (entry: AppEntry) => OWN_KINDS.has(entry.kind);
  const ownConnected = (entry: AppEntry) => hasOwnCard(entry) && ownConnection(entry) === "connected";
  const signsInItself = (entry: AppEntry) => tokenApp(entry.id)?.native === true && tokens.status?.native[entry.id] === true;
  const tokenCardConnects = (entry: AppEntry) => !listingOf(entry) || (entry.ownCardInOneClick === true && signsInItself(entry));
  const vendorAccounts = (entry: AppEntry) => {
    const vendor = vendorOf(entry);
    return vendor ? remote.accounts(vendor.id) : [];
  };

  const waysOf = (entry: AppEntry): WayKey[] => {
    const listing = listingOf(entry);
    const accounts = listing ? connections.accountsOf(listing.id) : [];
    const own = hasOwnCard(entry) && (entry.kind !== "token" || tokenCardConnects(entry) || ownConnected(entry));
    const ownFirst = own && entry.ownCardInOneClick === true && (entry.kind !== "token" || (!listing && tokens.status?.native[entry.id] !== false));
    const fromList: WayKey[] = [];
    if (listing && signInWay(listing)) fromList.push("sign-in");
    if (listing && keyWay(listing)) fromList.push("key");
    if (listing && needsNothing(listing)) fromList.push("none");
    const ordered: WayKey[] = [];
    if (ownFirst) ordered.push("own");
    if (vendorOf(entry)) ordered.push("remote");
    ordered.push(...fromList);
    if (own && !ownFirst) ordered.push("own");
    const takesSecret = (key: WayKey) => key === "key"
      || (key === "own" && (entry.id === GMAIL || (entry.kind === "token" && tokenApp(entry.id)!.fields.length > 0 && !signsInItself(entry))));
    const inUse = (key: WayKey) => key === "own" ? ownConnected(entry) : key === "remote" ? vendorAccounts(entry).some((account) => account.signedIn || account.stale)
      : accounts.some((account) => account.way === key);
    const here = phoneApp() ? ordered.filter((key) => inUse(key) || !takesSecret(key)) : ordered;
    const offered = here.length ? here : ordered;
    const inUseFirst = [...offered.filter(inUse), ...offered.filter((key) => !inUse(key))];
    if (!forBot) return inUseFirst;
    return [...inUseFirst.filter((key) => fromList.includes(key)), ...inUseFirst.filter((key) => !fromList.includes(key))];
  };

  const connectWords = [t("connectors.action.connect"), t("common.cancel"), t("connectApps.retry")];
  const connectPill = (entry: AppEntry, label: string, onClick: () => void): PillAction =>
    ({ label, words: connectWords, "aria-label": label === connectWords[0] ? t("connectApps.connectAria", { name: entry.label }) : `${label}, ${entry.label}`, onClick });
  const waiting = (entry: AppEntry, onCancel: () => void): RowState =>
    ({ hint: t("connectApps.signIn.finishHere"), action: connectPill(entry, t("common.cancel"), onCancel) });
  const startConnect = (entry: AppEntry) => {
    const listing = listingOf(entry);
    const lead = waysOf(entry)[0];
    if (lead === "remote") return void remote.connect(vendorOf(entry)!);
    if (lead === "sign-in" && listing && connectsInOneClick(listing)) connections.signIn({ app: listing.id });
    open(entry.id);
  };

  /** Signing in again, for a row none of whose accounts works any more. */
  const againOf = (entry: AppEntry): (() => void) | null => {
    if (connection(entry) === "connected" && !(entry.kind === "token" && !listConnected(entry))) return null;
    if (entry.kind === "token") {
      const accounts = tokens.accounts(entry.id);
      const stale = accounts.find((account) => account.needsReconnect);
      if (stale && accounts.every((account) => account.needsReconnect)) {
        return () => {
          setReplacing({ app: entry.id, id: stale.id });
          if (signsInItself(entry)) void tokens.startDevice(entry.id as TokenAppId, stale.id);
          open(entry.id);
        };
      }
      if (accounts.length) return null;
    }
    const vendor = vendorOf(entry);
    const staleServer = vendor && remote.toReconnect(vendor.id);
    if (staleServer) return () => void remote.connect(vendor, { server: staleServer.name });
    const listing = listingOf(entry);
    const phase = listing ? connections.phaseOf(listing) : null;
    if (!listing || phase?.kind !== "reconnect") return null;
    const { account } = phase;
    return () => {
      if (account.way === "sign-in" && connectsInOneClick(listing)) connections.signIn({ app: listing.id, replaces: account.id });
      open(entry.id);
    };
  };

  const connectedState = (entry: AppEntry): RowState => {
    const listing = listingOf(entry);
    const names = [
      ...(entry.kind === "token" ? tokens.accounts(entry.id).map((account) => account.label) : []),
      ...(listing ? connections.accountsOf(listing.id).filter((account) => !account.needsReconnect).map((account) => account.identity ?? account.label) : []),
      ...boxesOf(entry).map((account) => account.address),
      ...vendorAccounts(entry).filter((account) => account.signedIn).map((account) => account.account ?? ""),
    ];
    return { hint: names.filter(Boolean).join(", ") || onOneLine(entry.description), value: names.length ? accountCount(names.length) : t("apps.connected") };
  };

  const rowOf = (entry: AppEntry): RowState => {
    const description = onOneLine(entry.description);
    if (entry.id === CUSTOM_MCP) return { hint: description, action: connectPill(entry, t("common.add"), () => open(CUSTOM_MCP)) };
    if (entry.kind === "custom") return { hint: description, value: t(serverOn.get(entry.id) ? "mcp.badge.on" : "connectApps.off") };
    const listing = listingOf(entry);
    const phase = listing ? connections.phaseOf(listing) : null;
    if (phase?.kind === "opening" || phase?.kind === "waiting") return waiting(entry, connections.cancel);
    const vendor = vendorOf(entry);
    if (vendor && remote.busy[vendor.id]) return waiting(entry, () => remote.cancel(vendor.id));
    const again = againOf(entry);
    if (again) return { hint: t("connectApps.signInRanOut"), tone: "warn", action: { label: t("connectApps.signInAgain"), "aria-label": t("connectApps.signInAgain.aria", { name: entry.label }), onClick: again } };
    if (connection(entry) === "connected") return connectedState(entry);
    const connect = () => startConnect(entry);
    const lead = waysOf(entry)[0];
    if (lead === "none") return { hint: description, value: t("connectors.action.included") };
    if (phase?.kind === "failed") return { hint: phase.problem, tone: "danger", action: connectPill(entry, t("connectApps.retry"), connect) };
    if (vendor && remote.stalled[vendor.id]) return { hint: description, action: connectPill(entry, t("connectApps.retry"), connect) };
    const off = vendorAccounts(entry).length > 0;
    return { hint: description, ...(off ? { value: t("connectApps.off") } : {}), action: connectPill(entry, t("connectors.action.connect"), connect) };
  };

  const isMine = (entry: AppEntry) => entry.kind !== "custom" && entry.id !== CUSTOM_MCP
    && (connection(entry) === "connected" || againOf(entry) !== null || vendorAccounts(entry).length > 0);

  return {
    entries, byId, ready, connections, remote, tokens, mailboxes, onePassword, setOnePassword, setHosted, replacing,
    ownServers: ownServers.length, connection, ownConnected, isMine, listingOf, vendorOf, signsInItself, tokenCardConnects, waysOf, rowOf,
  };
}
