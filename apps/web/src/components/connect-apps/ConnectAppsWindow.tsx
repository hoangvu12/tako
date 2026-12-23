import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { api, useStore, type Action } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useConnectAppsNav } from "./use-nav";
import { useConnectAppsPhoneBar } from "./use-phone-bar";
import { connectorDescription } from "@/lib/app-catalog";
import { loadAppListings } from "@/lib/app-listings";
import { clearSettledSignIn } from "@/lib/app-sign-in";
import { closeExternalPage } from "@/lib/app-links";
import { phoneApp } from "@/lib/store-app";
import { listLogins } from "@/lib/logins";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { useMcpServers } from "@/lib/mcp-servers";
import { HOSTED_MCP_APPS, type HostedConnections, type HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { skillsLibraryEnabled } from "@/lib/feature-flags";
import type { SkillsLibrarySkillWire } from "../../../../../packages/shared/wire";
import { Icon } from "../Icon";
import { DuskMark } from "../mascot-view";
import { AppsSection } from "../AppsSection";
import { McpServersPanel } from "../McpServersPanel";
import { XCard } from "../XCard";
import { EmailCard } from "../EmailCard";
import { botsUsingService } from "./connector-helpers";
import { AppRow, AppTile, GlyphTile, type RowAction } from "./AppRow";
import { AppFacts, AppPage, appFacts, type AppPageModel, type Way, type WayKey } from "./AppPage";
import { OnePasswordBody } from "./OnePasswordBody";
import { GmailPasswordNote, TokenCard } from "./TokenCard";
import { useTokenApps } from "./use-token-apps";
import { tokenApp, type TokenAppId } from "../../../../../packages/shared/app-tokens";
import type { OnePasswordStatus } from "../../../../../packages/shared/logins";
import { CategoryMenu } from "./CategoryMenu";
import { useDialogExit } from "../dialog-exit";
import { takeConnectAppsReturn } from "../SidebarTemplates";
import {
  CATEGORY_LABEL, INLINE_CHIPS, SECTION_SIZE, fromCatalog, grokCategories, inCategory, matchRank, popularity, presentCategories, recommended, searchApps,
  type AppEntry, type Category, type Connection,
} from "./catalog";
import { MCP_SERVERS_ID as MCP_PAGE, type ConnectAppsPage } from "./open";
import { connectsInOneClick, keyWay, needsNothing, signInWay, useAppConnections } from "./use-app-connections";
import { prefetchRemoteApps, useRemoteApps } from "./use-remote-apps";
import { idsOf, mergeEntries } from "./merge";
import { WindowedRows } from "./WindowedRows";
import { CUSTOM_MCP, GMAIL, listingEntry, nativeEntries, remoteIcon } from "./native-entries";
import { Group, Option, ResultGroup, ScrollThumb } from "./window-parts";
import "./connect-apps.css";

type NativeId = "x" | "email";
const NATIVE_IDS: readonly NativeId[] = ["email", "x"];
const RECOMMENDED = "recommended";
const ALL_APPS = "apps";
const CONNECTED = "connected";
// a section this long draws only the rows in view
const WINDOW_FROM = 40;
const SETTINGS = (section: "logins" | "skills"): Action => ({ type: "toggleAppSettings", open: true, section });
// the longest the window waits for what it has not read yet before it draws its rows anyway
const READY_WAIT_MS = 1_200;
const OWN_KINDS: ReadonlySet<AppEntry["kind"]> = new Set(["native", "hosted", "logins", "token"]);
const GMAIL_ADDRESS = /@(gmail|googlemail)\.com$/i;

// what the last open learned, so the next one draws its first frame with it instead of filling in
const memory: {
  natives: Record<NativeId, boolean | null>;
  hosted: HostedConnections | null;
  onePassword: OnePasswordStatus | null;
  skills: SkillsLibrarySkillWire[] | null;
} = { natives: { x: null, email: null }, hosted: null, onePassword: null, skills: null };
// a row keeps the place it was first drawn in for the whole session, whichever source answers later
const rowOrder = new Map<string, number>();

/** The merged list in the order its rows were first drawn, new rows after. */
export function stableOrder(entries: readonly AppEntry[], order: Map<string, number> = rowOrder): AppEntry[] {
  for (const entry of entries) if (!order.has(entry.id)) order.set(entry.id, order.size);
  return [...entries].sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

interface Section { key: string; title: string; note?: string; ids: string[]; viewAll?: ConnectAppsPage }
/** One view's chips and sections, fixed when it is first drawn: later answers change a row's button, never its place. */
interface Layout { view: number; categories: Category[]; sections: Section[] }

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
    memory.onePassword ? null : listLogins().then((answer) => { memory.onePassword ??= answer.onePassword ?? { connected: false }; }),
  ]).then(() => {});
}

interface Toast { kind: "success" | "error"; text: string }

export function ConnectAppsWindow({ page: requested, nonce, onClose, onTemplates }: {
  page: ConnectAppsPage;
  nonce: number;
  onClose: () => void;
  onTemplates: () => void;
}) {
  const { state, dispatch } = useStore();
  const connections = useAppConnections();
  const tokens = useTokenApps();
  const [gmailConnected, setGmailConnected] = useState<boolean | null>(null);
  const remote = useRemoteApps({
    needsPanel: () => window.duskDesktop?.remoteClient?.active === true,
    openPanel: () => go({ kind: "detail", id: MCP_PAGE }),
  });
  const { page, trail, view, nav, browsing, go: goTo, back } = useConnectAppsNav(requested, nonce);
  const mcpServers = useMcpServers().servers;
  const [query, setQuery] = useState("");
  const [resultsOpen, setResultsOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  // a token app's refused account the app page opens on, ready to sign in again in its place
  const [replacing, setReplacing] = useState<{ app: string; id: string } | null>(null);
  // the token app whose page leads with its token over its ready sign-in
  const [tokenFirst, setTokenFirst] = useState<string | null>(null);
  const [ownCardPickedFor, setOwnCardPickedFor] = useState<string | null>(null);
  const [natives, setNatives] = useState<Record<NativeId, boolean | null>>(() => memory.natives);
  const [hosted, setHosted] = useState<HostedConnections | null>(() => memory.hosted);
  const [onePassword, setOnePassword] = useState<OnePasswordStatus | null>(() => memory.onePassword);
  const [skills, setSkills] = useState<SkillsLibrarySkillWire[] | null>(() => memory.skills);
  const [waited, setWaited] = useState(false);
  const layout = useRef<Layout | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const scrim = useDialogExit<HTMLDivElement>(".ca-dialog");
  // back from Templates' arrow: the same window going back a page, so the dim stays and the page slides in from the left
  const [returning] = useState(takeConnectAppsReturn);
  // the slide plays once, on arrival; a page swapped in later (an app's details, a category) stays still
  const [slideIn, setSlideIn] = useState(returning);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pageKey = browsing ? "browse" : `${page.kind}:${"id" in page ? page.id : ""}`;

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), READY_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (natives.x !== null || natives.email !== null) memory.natives = natives;
    if (hosted) memory.hosted = hosted;
    if (onePassword) memory.onePassword = onePassword;
    if (skills) memory.skills = skills;
  }, [natives, hosted, onePassword, skills]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    setScrolled(false);
    if (dialog.current && !dialog.current.contains(document.activeElement)) dialog.current.focus({ preventScroll: true });
  }, [page]);

  useEffect(() => {
    let alive = true;
    api("/api/email").then((answer: { accounts?: Array<{ address: string }> }) => { if (alive) setGmailConnected((answer.accounts ?? []).some((one) => GMAIL_ADDRESS.test(one.address))); }).catch(() => {});
    return () => { alive = false; };
  }, [natives.email]);
  useEffect(() => {
    let alive = true;
    listLogins().then((answer) => { if (alive) setOnePassword(answer.onePassword ?? { connected: false }); }).catch(() => { if (alive) setOnePassword(null); });
    (skillsLibraryEnabled(state.config) ? fetch("/api/skills-library") : Promise.resolve(null))
      .then(async (response) => (response?.ok ? ((await response.json()) as { skills?: SkillsLibrarySkillWire[] }).skills ?? [] : []))
      .then((list) => { if (alive) setSkills(list); })
      .catch(() => { if (alive) setSkills([]); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, []);

  const listings = useMemo(() => new Map((connections.listings ?? []).map((listing) => [listing.id, listing])), [connections.listings]);
  const ready = (connections.ready && remote.settled && mcpServers !== null) || waited;
  const entries = useMemo<AppEntry[]>(() => {
    const catalog = (connections.listings ?? []).map(listingEntry);
    const vendors = remote.apps
      .map((app): AppEntry => ({
        id: app.id, kind: "remote", label: app.label, description: connectorDescription({ label: app.label, blurb: app.description }), categories: grokCategories(app.categories),
        icon: remoteIcon(app), website: app.domain ?? undefined, keywords: `${app.id} mcp`,
      }));
    // a custom MCP server lists like any app once added; its page is Custom MCP, where it is edited or removed
    const custom = (mcpServers ?? [])
      .filter((server) => !server.bot && !remote.ownsServer(server.name) && !HOSTED_MCP_APPS.some((app) => server.name === app.id || server.name.startsWith(`${app.id}-`)))
      .map((server): AppEntry => ({ id: `mcp:${server.name}`, kind: "custom", label: server.name, description: t("connectApps.mcpServer"), categories: [], icon: { glyph: "server" }, keywords: "mcp custom" }));
    const merged = [...mergeEntries([...nativeEntries(), ...catalog, ...vendors]), ...custom];
    return ready ? stableOrder(merged) : merged;
  }, [connections.listings, remote, mcpServers, ready]);
  const serverOn = useMemo(() => new Map((mcpServers ?? []).map((server) => [`mcp:${server.name}`, server.enabled])), [mcpServers]);
  const remoteApps = useMemo(() => new Map(remote.apps.map((app) => [app.id, app])), [remote.apps]);
  // a merged row answers to every id it folds in, its own winning
  const byId = useMemo(() => {
    const map = new Map<string, AppEntry>();
    for (const entry of entries) for (const id of idsOf(entry).slice(1)) if (!map.has(id)) map.set(id, entry);
    for (const entry of entries) map.set(entry.id, entry);
    return map;
  }, [entries]);

  /** How the row's own way in stands, before the other ways it folds in. */
  const ownConnection = useCallback((entry: AppEntry): Connection => {
    const id = entry.id;
    const known = (value: boolean | null | undefined): Connection => value == null ? "unknown" : value ? "connected" : "disconnected";
    if (entry.kind === "app") return connections.isConnected(id) ? "connected" : "disconnected";
    if (entry.kind === "remote") return remote.connection(id);
    if (entry.kind === "custom") return known(serverOn.get(id));
    if (entry.kind === "logins") return known(onePassword?.connected);
    if (entry.kind === "hosted") return known(hosted?.[id as HostedMcpAppId]);
    if (entry.kind === "token") return tokens.status ? (tokens.accounts(id).length ? "connected" : "disconnected") : "unknown";
    if (id === GMAIL) return known(gmailConnected);
    return known(natives[id as NativeId]);
  }, [connections, hosted, natives, onePassword, remote, serverOn, tokens, gmailConnected]);
  const listingOf = (entry: AppEntry) => {
    const id = entry.kind === "app" ? entry.id : entry.app;
    return id === undefined ? undefined : listings.get(id);
  };
  const listConnected = useCallback((entry: AppEntry) => [entry.kind === "app" ? entry.id : entry.app, ...(entry.aliases ?? [])]
    .some((id) => id !== undefined && connections.isConnected(id)), [connections]);

  // connected through any of its ways
  const connection = useCallback((id: string): Connection => {
    const entry = byId.get(id);
    if (!entry) return "unknown";
    const own = ownConnection(entry);
    if (own === "connected") return own;
    return listConnected(entry) || (entry.remote !== undefined && remote.connection(entry.remote) === "connected") ? "connected" : own;
  }, [byId, listConnected, ownConnection, remote]);

  const connected = useMemo(() => entries.filter((entry) => connection(entry.id) === "connected"), [entries, connection]);
  const isConnected = useMemo(() => new Set(connected.map((entry) => entry.id)), [connected]);
  const known = useRef(new Map<string, Connection>());
  useEffect(() => {
    let added: AppEntry | undefined;
    for (const entry of entries) {
      if (entry.kind === "app" && connections.state !== "ready") continue;
      const now = connection(entry.id);
      if (now === "connected" && known.current.get(entry.id) === "disconnected") added ??= entry;
      if (now !== "unknown") known.current.set(entry.id, now);
    }
    if (!added) return;
    closeExternalPage();
    setToast({ kind: "success", text: t("connectApps.added", { name: added.label }) });
  }, [entries, connection, connections.state]);
  const settled = connections.flow?.step === "connected";
  useEffect(() => { if (settled) clearSettledSignIn(); }, [settled]);
  useEffect(() => {
    if (!remote.error) return;
    setToast({ kind: "error", text: remote.error });
    remote.clearError();
  }, [remote]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5_000);
    return () => clearTimeout(timer);
  }, [toast]);

  const go = (next: ConnectAppsPage) => {
    setResultsOpen(false);
    setActive(-1);
    goTo(next);
  };
  const leaveFor = (action: Action) => { onClose(); dispatch(action); };
  const detailId = page.kind === "detail" ? byId.get(page.id)?.id ?? page.id : null;

  const vendorOf = (entry: AppEntry) => entry.kind === "remote" ? remoteApps.get(entry.id) : entry.remote ? remoteApps.get(entry.remote) : undefined;
  const hasOwnCard = (entry: AppEntry) => OWN_KINDS.has(entry.kind);
  const ownConnected = (entry: AppEntry) => hasOwnCard(entry) && ownConnection(entry) === "connected";
  const signsInItself = (entry: AppEntry) => tokenApp(entry.id)?.native === true && tokens.status?.native[entry.id] === true;
  const tokenCardConnects = (entry: AppEntry) => !listingOf(entry) || (entry.ownCardInOneClick === true && signsInItself(entry));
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
    const inUse = (key: WayKey) => key === "own" ? ownConnected(entry) : key === "remote" ? (remote.accounts(vendorOf(entry)!.id).some((account) => account.signedIn || account.stale))
      : accounts.some((account) => account.way === key);
    const here = phoneApp() ? ordered.filter((key) => inUse(key) || !takesSecret(key)) : ordered;
    const offered = here.length ? here : ordered;
    const inUseFirst = [...offered.filter(inUse), ...offered.filter((key) => !inUse(key))];
    if (page.kind !== "detail" || !page.forBot) return inUseFirst;
    return [...inUseFirst.filter((key) => fromList.includes(key)), ...inUseFirst.filter((key) => !fromList.includes(key))];
  };
  const startConnect = (entry: AppEntry) => {
    const listing = listingOf(entry);
    const lead = waysOf(entry)[0];
    if (lead === "remote") return void remote.connect(vendorOf(entry)!);
    if (lead === "sign-in" && listing && connectsInOneClick(listing)) connections.signIn({ app: listing.id });
    go({ kind: "detail", id: entry.id });
  };
  const reconnectOf = (entry: AppEntry): Extract<RowAction, { kind: "button" }> | null => {
    if (connection(entry.id) === "connected" && !(entry.kind === "token" && !listConnected(entry))) return null;
    const label = t("connectors.action.reconnect");
    if (entry.kind === "token") {
      const accounts = tokens.accounts(entry.id);
      const stale = accounts.find((account) => account.needsReconnect);
      if (stale && accounts.every((account) => account.needsReconnect)) {
        return { kind: "button", label, title: t("connectors.reconnectAria", { account: stale.label, service: entry.label }), onClick: () => {
          setReplacing({ app: entry.id, id: stale.id });
          if (signsInItself(entry)) void tokens.startDevice(entry.id as TokenAppId, stale.id);
          go({ kind: "detail", id: entry.id });
        } };
      }
      if (accounts.length) return null;
    }
    const vendor = vendorOf(entry);
    const staleServer = vendor && remote.toReconnect(vendor.id);
    if (staleServer) {
      return { kind: "button", label, busy: remote.busy[vendor.id] === true, onCancel: () => remote.cancel(vendor.id), onClick: () => void remote.connect(vendor, { server: staleServer.name }) };
    }
    const listing = listingOf(entry);
    const phase = listing ? connections.phaseOf(listing) : null;
    if (!listing || phase?.kind !== "reconnect") return null;
    const { account } = phase;
    return { kind: "button", label, title: t("connectors.reconnectAria", { account: account.label, service: entry.label }), onClick: () => {
      if (account.way === "sign-in" && connectsInOneClick(listing)) connections.signIn({ app: listing.id, replaces: account.id });
      go({ kind: "detail", id: entry.id });
    } };
  };
  const rowAction = (entry: AppEntry): RowAction => {
    if (entry.id === CUSTOM_MCP) return { kind: "button", label: t("common.add"), onClick: () => go({ kind: "detail", id: CUSTOM_MCP }) };
    if (entry.kind === "custom") return connection(entry.id) === "connected" ? { kind: "connected" } : { kind: "status", label: t("connectApps.off"), tone: "quiet" };
    const listing = listingOf(entry);
    const phase = listing ? connections.phaseOf(listing) : null;
    if (phase?.kind === "opening" || phase?.kind === "waiting") {
      return { kind: "button", label: t("connectors.action.connect"), ...(phase.kind === "opening" ? { busy: true } : { pending: true, title: t("connectors.finishSetup") }),
        onClick: () => openEntry(entry), onCancel: connections.cancel };
    }
    const reconnect = reconnectOf(entry);
    if (reconnect) return reconnect;
    if (connection(entry.id) === "connected") return { kind: "connected" };
    const connect: RowAction = { kind: "button", label: t("connectors.action.connect"), onClick: () => startConnect(entry) };
    const lead = waysOf(entry)[0];
    if (lead === "none") return { kind: "status", label: t("connectors.action.included"), tone: "quiet" };
    if (lead === "remote") {
      const vendor = vendorOf(entry)!;
      return { ...connect, busy: remote.busy[vendor.id] === true, onCancel: () => remote.cancel(vendor.id),
        ...(remote.stalled[vendor.id] ? { label: t("connectors.action.retry") } : {}) };
    }
    if (phase?.kind === "failed") return { ...connect, label: t("connectors.action.retry") };
    return connect;
  };
  // grok's rows always say what the app does, under its name
  /** Who a connected row is signed in as: its accounts' names, else what the app does. */
  const subtitleOf = (entry: AppEntry): string => {
    if (reconnectOf(entry)) return t("connectApps.account.needsReconnect");
    if (connection(entry.id) !== "connected") return entry.description;
    const listing = listingOf(entry);
    const names = [
      ...(entry.kind === "token" ? tokens.accounts(entry.id).map((account) => account.label) : []),
      ...(listing ? connections.accountsOf(listing.id).filter((account) => !account.needsReconnect).map((account) => account.identity ?? account.label) : []),
    ];
    return names.length ? names.join(", ") : entry.description;
  };
  const openEntry = (entry: AppEntry) => go({ kind: "detail", id: entry.kind === "custom" ? CUSTOM_MCP : entry.id });
  const row = (entry: AppEntry) => (
    <AppRow key={entry.id} entry={entry} subtitle={subtitleOf(entry)} action={rowAction(entry)} onOpen={() => openEntry(entry)} />
  );

  const label = (category: Category) => t(CATEGORY_LABEL[category]);
  /** Every app in one list: the popular ones first, then the rest in the order they came. */
  const allApps = (list: readonly AppEntry[]) => list
    .filter((entry) => entry.kind !== "custom")
    .map((entry, index) => ({ entry, index, rank: popularity(entry) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ entry }) => entry);
  const arrange = (): Omit<Layout, "view"> => {
    const categories = presentCategories(entries);
    const sections: Section[] = [];
    const ids = (list: AppEntry[]) => list.map((entry) => entry.id);
    // what is connected leads, as its own group, and the rest follow without it
    const rest = (list: AppEntry[]) => list.filter((entry) => !isConnected.has(entry.id));
    const picks = recommended(entries.filter(fromCatalog), connection, Infinity);
    if (page.kind === "category") {
      const special: Record<string, { list: AppEntry[]; title: string; note?: string }> = {
        [RECOMMENDED]: { list: picks, title: t("connectApps.recommended") },
      };
      const chosen = special[page.category];
      const members = chosen ? chosen.list : inCategory(entries, page.category);
      const mine = members.filter((entry) => isConnected.has(entry.id));
      if (mine.length) sections.push({ key: CONNECTED, title: t("apps.connected"), ids: ids(mine) });
      sections.push({ key: page.category, title: chosen ? chosen.title : label(page.category as Category), ...(chosen?.note ? { note: chosen.note } : {}), ids: ids(rest(members)) });
    } else if (page.kind === "home") {
      if (connected.length) sections.push({ key: CONNECTED, title: t("apps.connected"), ids: ids(connected.slice(0, SECTION_SIZE)), viewAll: connected.length > SECTION_SIZE ? { kind: "yours" } : undefined });
      // one list: every app, whichever way it connects, each row with its own connect
      const apps = rest(allApps(entries));
      if (apps.length) sections.push({ key: ALL_APPS, title: t("connectApps.section.apps"), ids: ids(apps) });
    }
    return { categories, sections };
  };
  // the first frame of a view is its final layout: drawn once everything in memory is merged, then kept
  if (ready && layout.current?.view !== view) layout.current = { view, ...arrange() };
  const categories = layout.current?.categories ?? [];
  const inline = categories.slice(0, INLINE_CHIPS);
  const more = categories.slice(INLINE_CHIPS);
  const selected = page.kind === "category" ? page.category : null;

  const trimmed = query.trim();
  const appHits = useMemo(() => trimmed ? searchApps(entries, trimmed) : [], [entries, trimmed]);
  const nearMatch = (text: string) => (matchRank(text, trimmed) ?? 3) < 3;
  const skillHits = trimmed && !phoneApp() ? (skills ?? []).filter((skill) => nearMatch(skill.name) || nearMatch(skill.description)).slice(0, 4) : [];
  const categoryHits = trimmed ? categories.filter((category) => nearMatch(label(category))) : [];
  const options: Array<{ key: string; pick: () => void }> = [
    ...appHits.map((entry) => ({ key: `app:${entry.id}`, pick: () => { setQuery(""); go({ kind: "detail", id: entry.id }); } })),
    ...skillHits.map((skill) => ({ key: `skill:${skill.name}`, pick: () => leaveFor(SETTINGS("skills")) })),
    ...categoryHits.map((category) => ({ key: `category:${category}`, pick: () => { setQuery(""); go({ kind: "category", category }); } })),
  ];
  const showResults = resultsOpen && trimmed.length > 0;

  const onSearchKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && showResults) {
      event.preventDefault();
      event.stopPropagation();
      setResultsOpen(false);
      setActive(-1);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!options.length) return;
      event.preventDefault();
      setResultsOpen(true);
      setActive((index) => event.key === "ArrowDown" ? (index + 1) % options.length : index <= 0 ? options.length - 1 : index - 1);
    } else if (event.key === "Enter" && showResults && options.length) {
      event.preventDefault();
      options[Math.max(0, active)]!.pick();
    }
  };

  // focus can drop to the page (the button pressed turned busy, or the sign-in page took the window away and gave it
  // back): Escape still closes the window then; inside it, onDialogKey answers
  const escape = useRef({ onClose, menuOpen });
  escape.current = { onClose, menuOpen };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || escape.current.menuOpen) return;
      const at = document.activeElement;
      if (at && at !== document.body && at !== document.documentElement) return;
      event.preventDefault();
      escape.current.onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const onDialogKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || menuOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialog.current) return;
    const focusable = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const at = document.activeElement;
    if (event.shiftKey && (at === first || at === dialog.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && at === last) { event.preventDefault(); first.focus(); }
  };

  const nativeCardsShown = detailId && (NATIVE_IDS as readonly string[]).includes(detailId) ? detailId : null;
  const hostedShown = detailId && HOSTED_MCP_APPS.some((app) => app.id === detailId) ? detailId : null;
  const onePasswordShown = detailId === "1password";

  const setNative = useCallback((id: NativeId) => (value: boolean | null) => setNatives((current) => current[id] === value ? current : { ...current, [id]: value }), []);
  const nativeSetters = useMemo(() => Object.fromEntries(NATIVE_IDS.map((id) => [id, setNative(id)])) as Record<NativeId, (value: boolean | null) => void>, [setNative]);

  const detailEntry = detailId ? byId.get(detailId) : undefined;
  // a page asked for by an id this catalog does not have (a link from the website) searches for it instead
  const missingId = page.kind === "detail" && ready && !detailEntry && page.id !== MCP_PAGE && page.id !== CUSTOM_MCP ? page.id : null;
  useEffect(() => {
    if (!missingId) return;
    setQuery(missingId);
    go({ kind: "home" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingId]);
  const detailWays = detailEntry ? waysOf(detailEntry) : [];
  // the own card under the other ways shows once picked there, or while it holds an account
  const ownLeads = detailWays[0] === "own" || detailWays.length === 0;
  const ownShown = ownLeads || (detailEntry !== undefined && detailWays.includes("own") && (ownCardPickedFor === detailEntry.id || ownConnected(detailEntry)));
  const tokenShown = detailEntry?.kind === "token" && ownShown ? detailEntry.id as TokenAppId : null;
  const gmailShown = detailEntry?.id === GMAIL && ownShown;
  const sub = page.kind === "detail" || page.kind === "yours";
  const phoneBarTitle = page.kind === "yours" ? t("connectApps.manage")
    : page.kind === "detail" ? (page.id === MCP_PAGE ? t("connectApps.mcp") : page.id === CUSTOM_MCP ? t("connectApps.customMcp") : detailEntry?.label ?? t("connectApps.title"))
      : t("connectApps.title");
  const { phone, nativeBar, handleBack } = useConnectAppsPhoneBar(phoneBarTitle, trail.length, back, onClose);

  const body = (() => {
    if (page.kind === "detail" && (page.id === MCP_PAGE || page.id === CUSTOM_MCP)) {
      const custom = page.id === CUSTOM_MCP;
      return (
        <div className="ca-detail">
          <div className="ca-detail-header">
            <GlyphTile name={custom ? "plug" : "server"} size={56} />
            <h3 className="ca-detail-name" data-detail-hero-title="">{custom ? t("connectApps.customMcp") : t("connectApps.mcp")}</h3>
          </div>
          {custom && <p className="ca-detail-desc mb-4">{t("connectApps.customMcp.description")}</p>}
          <McpServersPanel embedded hideHosted />
        </div>
      );
    }
    if (page.kind === "detail") {
      if (!detailEntry) return ready ? null : <p className="ca-loading">{t("connectors.loadingCatalog")}</p>;
      const listing = listingOf(detailEntry);
      const vendor = vendorOf(detailEntry);
      // a token app with a ready sign-in has two ways of its own: the one its card shows, the other a row beside the rest
      const spec = detailEntry.kind === "token" ? tokenApp(detailEntry.id) : undefined;
      const bothOwn = spec !== undefined && spec.fields.length > 0 && !listing && signsInItself(detailEntry);
      const byToken = spec !== undefined && spec.fields.length > 0 && (!signsInItself(detailEntry) || tokenFirst === spec.id);
      const signInLabel = t("tokenApps.signIn", { name: detailEntry.label });
      const wayOf = (key: WayKey): Way => {
        const accounts = listing ? connections.accountsOf(listing.id) : [];
        if (key === "own") {
          const own: LocaleKey = detailEntry.kind === "logins" ? "connectApps.way.vault"
            : spec && byToken ? "connectApps.way.token" : spec && !detailEntry.ownCardInOneClick ? "connectApps.way.device"
            : detailEntry.id === GMAIL ? "connectApps.way.appPassword" : "connectApps.way.builtIn";
          return { key, label: bothOwn && !byToken ? signInLabel : t(own), connected: ownConnected(detailEntry),
            ...(ownShown ? {} : { action: { kind: "button", label: t("connectors.action.connect"), onClick: () => setOwnCardPickedFor(detailEntry.id) } }) };
        }
        if (key === "remote" && vendor) {
          const stale = remote.toReconnect(vendor.id);
          return { key, label: t("connectApps.way.server", { name: detailEntry.label }), connected: remote.connection(vendor.id) === "connected",
            action: { kind: "button", label: t(remote.stalled[vendor.id] ? "connectors.action.retry" : stale ? "connectors.action.reconnect" : "connectors.action.connect"),
              busy: remote.busy[vendor.id] === true, disabled: remote.connection(vendor.id) === "unknown",
              onClick: () => void remote.connect(vendor, stale ? { server: stale.name } : {}), onCancel: () => remote.cancel(vendor.id) } };
        }
        return { key, label: key === "key" ? t("connectApps.way.key") : key === "none" ? t("connectors.action.included") : signInLabel,
          connected: accounts.some((account) => account.way === key && !account.needsReconnect) };
      };
      const ways = detailWays.map(wayOf);
      if (bothOwn && !phoneApp()) {
        ways.push({ key: "token", label: byToken ? signInLabel : t("connectApps.way.token"), connected: false,
          action: { kind: "button", label: t("connectors.action.connect"), disabled: tokens.device?.app === spec.id,
            onClick: () => { setOwnCardPickedFor(spec.id); setTokenFirst(byToken ? null : spec.id); } } });
      }
      const appBots = listing ? botsUsingService(state.bots, state.instances, listing.id) : [];
      const model: AppPageModel = {
        entry: detailEntry,
        ...(listing ? { listing } : {}),
        ways,
        connection: connection(detailEntry.id),
        connections,
        usedBy: listing && connections.isConnected(listing.id) ? appBots.map((bot) => bot.name) : [],
        bots: appBots.map((bot) => ({ id: bot.id, name: bot.name, offline: bot.deviceOffline })),
        ...(vendor ? { remote: {
          open: vendor.auth === "none",
          busy: remote.busy[vendor.id] === true,
          stalled: remote.stalled[vendor.id] === true,
          appId: vendor.id,
          accounts: remote.accounts(vendor.id),
          bots: state.bots.map((bot) => ({ id: bot.id, name: bot.name, offline: bot.deviceOffline })),
          onReconnect: (server: string) => void remote.connect(vendor, { server }),
          onAddAccount: (account: string) => void remote.connect(vendor, { account }),
          onConnect: () => void remote.connect(vendor),
          onCancel: () => remote.cancel(vendor.id),
          onManage: () => go({ kind: "detail", id: MCP_PAGE }),
        } } : {}),
      };
      return <AppPage model={model} />;
    }
    if (page.kind === "yours") {
      const vendorId = (entry: AppEntry) => entry.kind === "remote" ? entry.id : entry.remote;
      const offServers = entries.filter((entry) => !isConnected.has(entry.id)
        && (entry.kind === "custom" || remote.accounts(vendorId(entry) ?? "").length > 0));
      return (
        <div className="ca-yours @container">
          <h1 className="ca-title ps-2" data-detail-hero-title="">{t("connectApps.manage")}</h1>
            <Group title={t("connectApps.installed")}>
              {connected.length || offServers.length
                ? <div className="grid grid-cols-1 gap-x-2 gap-y-0.5 @xl:grid-cols-2">
                  {connected.map((entry) => (
                    <AppRow key={entry.id} entry={entry} subtitle={entry.description} action={{ kind: "status", label: t("apps.connected"), tone: "connected" }} onOpen={() => openEntry(entry)} />
                  ))}
                  {offServers.map((entry) => (
                    <AppRow key={entry.id} entry={entry} subtitle={entry.description} action={{ kind: "status", label: t("connectApps.off"), tone: "quiet" }} onOpen={() => openEntry(entry)} />
                  ))}
                </div>
                : <p className="ca-note">{t("connectApps.nothingInstalled")}</p>}
            </Group>
            <Group title={t("connectApps.mcp")}>
              <div className="grid grid-cols-1 gap-x-2 gap-y-0.5 @xl:grid-cols-2">
                <AppRow entry={{ id: CUSTOM_MCP, kind: "native", label: t("connectApps.customMcp"), description: t("connectApps.customMcp.description"), categories: [], icon: { glyph: "plug" } }}
                  subtitle={t("connectApps.customMcp.description")} action={{ kind: "none" }} onOpen={() => go({ kind: "detail", id: CUSTOM_MCP })} />
              </div>
            </Group>
            {!phoneApp() && <Group title={t("connectApps.skills")}>
              {skills?.length
                ? <div className="grid grid-cols-1 gap-x-2 gap-y-0.5 @xl:grid-cols-2">{skills.map((skill) => (
                  <AppRow key={skill.name} entry={{ id: `skill:${skill.name}`, kind: "native", label: skill.name, description: skill.description, categories: [], icon: { glyph: "file-list" } }}
                    subtitle={skill.description || t("connectApps.skill.subtitle")} action={{ kind: "none" }} onOpen={() => leaveFor(SETTINGS("skills"))} />
                ))}</div>
                : <p className="ca-note">{t("connectApps.noSkills")}</p>}
            </Group>}
        </div>
      );
    }
    if (!layout.current) return <div className="ca-sections @container"><p className="ca-loading">{t("connectors.loadingCatalog")}</p></div>;
    return (
      <div key={page.kind === "category" ? page.category : "home"} className="ca-sections @container" data-browse-list="">
        {layout.current.sections.map((section) => {
          const members = section.ids.flatMap((id) => byId.get(id) ?? []);
          const viewAll = section.viewAll;
          return (
            <AppsSection key={section.key} id={`ca-section-${section.key}`} title={section.title} note={section.note}
              viewAll={viewAll ? { label: t("apps.viewAll"), onClick: () => go(viewAll) } : undefined}>
              {members.length > WINDOW_FROM
                ? <WindowedRows items={members} scroller={scroller} render={row} />
                : members.map((entry) => row(entry))}
            </AppsSection>
          );
        })}
      </div>
    );
  })();

  return (
    <div
      ref={scrim}
      className="ca-scrim"
      data-connect-apps=""
      data-native-bar={nativeBar ? "" : undefined}
      data-handoff={returning ? "" : undefined}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div ref={dialog} data-tour="apps-panel" role="dialog" aria-modal="true" aria-label={t("connectApps.title")} tabIndex={-1} className="ca-dialog"
        data-wipe-in={slideIn ? "pop" : undefined} onKeyDown={onDialogKey}
        onAnimationEnd={(event) => { if ((event.target as Element).parentElement?.parentElement === event.currentTarget) setSlideIn(false); }}>
        <div className="ca-layout" data-fit={page.kind === "detail" ? "" : undefined}>
          {nativeBar && (
            <div aria-hidden className={cn("mobile-edge mobile-sheet-edge pointer-events-none absolute inset-x-0 top-0 z-50 h-[calc(var(--m-safe-top)+10px)] transition-opacity duration-150", scrolled ? "opacity-100" : "opacity-0")} />
          )}
          <button type="button" data-tour="apps-close" className="ca-icon-button ca-close" aria-label={t("connectApps.close")} onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
          <div className="ca-bar" data-sub={sub ? "" : undefined}>
            {page.kind === "detail" && (
              <button type="button" className="ca-icon-button" aria-label={t("connectApps.back")} onClick={phone ? handleBack : back}>
                <Icon name="chevron-left" size={16} />
              </button>
            )}
            {page.kind === "yours" && (
              <button type="button" className="ca-back-text" onClick={back}>
                <span aria-hidden="true"><Icon name="chevron-left" size={16} /></span>
                <span>{t("connectApps.title")}</span>
              </button>
            )}
            {sub && (
              <h3 aria-hidden="true" className="ca-bar-title" data-shown={scrolled ? "" : undefined}>
                {page.kind === "yours" ? t("connectApps.manage") : page.id === MCP_PAGE ? t("connectApps.mcp") : page.id === CUSTOM_MCP ? t("connectApps.customMcp") : detailEntry?.label}
              </h3>
            )}
          </div>
          <div className="ca-body">
            <div ref={scroller} className="ca-scroll" onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 40)}>
              <div key={pageKey} className="ca-pane" data-nav={nav ?? undefined}>
                {!sub && (
                  <div className="ca-home">
                    <div className="ca-head">
                      <h2 className="ca-title" id="ca-title">{t("connectApps.title")}</h2>
                      {connections.state === "home-offline" || connections.state === "failed" || connections.listFailed ? (
                        <div className="ca-unchecked" role="alert">
                          <span>{t(connections.state === "home-offline" ? "connectApps.homeOffline.short" : "connectApps.unchecked")}</span>
                          <button type="button" className="ca-pill" onClick={connections.reload}><span>{t("connectApps.retry")}</span></button>
                        </div>
                      ) : (
                        <button type="button" className="ca-installed" aria-label={t("connectApps.yours")} onClick={() => go({ kind: "yours" })}>
                          {connected.length > 0 && (
                            <span className="ca-stack" aria-hidden="true">
                              {connected.slice(0, 4).map((entry) => <span key={entry.id}><AppTile entry={entry} size={18} /></span>)}
                            </span>
                          )}
                          <span>{t("apps.connectedCount", { count: connected.length })}</span>
                          <span data-chevron="" aria-hidden="true" className="inline-flex"><Icon name="chevron-right" size={12} /></span>
                        </button>
                      )}
                    </div>
                    <div className="ca-controls">
                      <div className="ca-search-row">
                        <div className="ca-search">
                          <div className="ca-field" data-filled={query ? "" : undefined}>
                            <Icon name="search" size={14} />
                            <input
                              ref={input}
                              type="text"
                              role="combobox"
                              aria-label={t("connectApps.search")}
                              aria-autocomplete="list"
                              aria-expanded={showResults}
                              aria-controls="ca-results"
                              aria-activedescendant={showResults && active >= 0 ? `ca-option-${active}` : undefined}
                              placeholder={t("connectApps.search")}
                              spellCheck={false}
                              value={query}
                              onChange={(event) => { setQuery(event.target.value); setResultsOpen(true); setActive(-1); }}
                              onFocus={() => setResultsOpen(true)}
                              onBlur={(event) => { if (!event.currentTarget.parentElement?.parentElement?.contains(event.relatedTarget as Node)) setResultsOpen(false); }}
                              onKeyDown={onSearchKey}
                            />
                            {query && (
                              <button type="button" className="ca-clear" onClick={() => { setQuery(""); setActive(-1); input.current?.focus(); }}>
                                {t("connectApps.clear")}
                              </button>
                            )}
                          </div>
                          {showResults && (
                            <div className="ca-results" onMouseDown={(event) => event.preventDefault()}>
                              <div id="ca-results" role="listbox" aria-label={t("connectApps.search")}>
                                {options.length === 0 && <p className="ca-empty">{t("connectApps.noResults", { query: trimmed })}</p>}
                                <ResultGroup label={t("connectApps.results.apps")} show={appHits.length > 0}>
                                  {appHits.map((entry, index) => (
                                    <Option key={entry.id} index={index} active={active} onHover={setActive} onPick={options[index]!.pick} icon={<AppTile entry={entry} size={24} />} label={entry.label} />
                                  ))}
                                </ResultGroup>
                                <ResultGroup label={t("connectApps.results.skills")} show={skillHits.length > 0}>
                                  {skillHits.map((skill, offset) => {
                                    const index = appHits.length + offset;
                                    return <Option key={skill.name} index={index} active={active} onHover={setActive} onPick={options[index]!.pick} icon={<span className="ca-option-glyph"><Icon name="file-list" size={12} /></span>} label={skill.name} />;
                                  })}
                                </ResultGroup>
                                <ResultGroup label={t("connectApps.results.categories")} show={categoryHits.length > 0}>
                                  {categoryHits.map((category, offset) => {
                                    const index = appHits.length + skillHits.length + offset;
                                    return <Option key={category} index={index} active={active} onHover={setActive} onPick={options[index]!.pick} label={label(category)} />;
                                  })}
                                </ResultGroup>
                              </div>
                            </div>
                          )}
                        </div>
                        <button type="button" className="ca-templates" data-bot-templates-link="" onClick={onTemplates}>
                          <DuskMark colour="var(--ca-mark)" size={18} animated={false} />
                          {t("connectApps.templates")}
                          <span data-arrow="" aria-hidden="true"><Icon name="arrow-right-up" size={12} /></span>
                        </button>
                      </div>
                      {layout.current && <div className="ca-chips" role="group" aria-label={t("connectApps.categoriesAria")} data-marketplace-chips="">
                        <button type="button" className="ca-chip" aria-pressed={selected === null} onClick={() => go({ kind: "home" })}>{t("apps.filter.all")}</button>
                        {inline.map((category) => (
                          <button key={category} type="button" className="ca-chip" aria-pressed={selected === category}
                            onClick={() => go(selected === category ? { kind: "home" } : { kind: "category", category })}>
                            {label(category)}
                          </button>
                        ))}
                        {more.length > 0 && (
                          <CategoryMenu
                            label={selected && (more as string[]).includes(selected) ? label(selected as Category) : t("apps.more")}
                            ariaLabel={t("apps.moreCategories")}
                            choices={more.map((category) => ({ key: category, label: label(category) }))}
                            selected={selected}
                            onPick={(category) => go({ kind: "category", category })}
                            onOpenChange={setMenuOpen}
                          />
                        )}
                      </div>}
                    </div>
                  </div>
                )}
                {body}
                <div className={(nativeCardsShown || hostedShown || onePasswordShown || tokenShown || gmailShown) && ownShown ? "ca-native-host" : "hidden"} data-native-host=""
                  data-after-ways={ownLeads ? undefined : ""}>
                  {tokenShown && <TokenCard key={`${tokenShown}:${replacing?.app === tokenShown ? replacing.id : ""}`} app={tokenShown} tokens={tokens}
                    {...(replacing?.app === tokenShown ? { replacing: replacing.id } : {})} preferToken={tokenFirst === tokenShown} takesNew={tokenCardConnects(detailEntry!)} />}
                  {gmailShown && <GmailPasswordNote connected={gmailConnected === true} />}
                  <div className={hostedShown ? "contents" : "hidden"}>
                    <McpServersPanel hostedCards={{ shown: (id) => id === hostedShown, onConnections: setHosted }} />
                  </div>
                  <div className={nativeCardsShown === "x" ? "contents" : "hidden"}><XCard onConnection={nativeSetters.x} /></div>
                  <div className={nativeCardsShown === "email" || gmailShown ? "contents" : "hidden"}><EmailCard onConnection={nativeSetters.email} guided={gmailShown} /></div>
                  {gmailShown && gmailConnected !== true && <p className="ca-fine">{t("tokenApps.gmail.work")}</p>}
                  {onePasswordShown && <OnePasswordBody status={onePassword} onChange={setOnePassword} onManage={() => leaveFor(SETTINGS("logins"))} />}
                </div>
                {detailEntry && OWN_KINDS.has(detailEntry.kind) && detailEntry.id !== CUSTOM_MCP && (
                  <div className="ca-native-facts">
                    <AppFacts facts={appFacts({ entry: detailEntry, usedBy: [] })} />
                  </div>
                )}
              </div>
            </div>
            <ScrollThumb scroller={scroller} page={pageKey} />
          </div>
          {toast && (
            <div className="ca-toast" role="status" aria-live="polite" data-kind={toast.kind}>
              <Icon name={toast.kind === "success" ? "check" : "exclamation-circle"} size={13} />
              <span>{toast.text}</span>
              <button type="button" aria-label={t("connectApps.dismiss")} onClick={() => setToast(null)}><Icon name="close" size={12} /></button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
