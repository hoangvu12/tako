import { useEffect, useMemo, useRef, useState, type AnimationEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { useStore, type Action } from "@/state/store";
import { closeExternalPage } from "@/lib/app-links";
import { clearSettledSignIn } from "@/lib/app-sign-in";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import { useHome } from "@/state/server-data/home";
import { useMediaQuery } from "@/lib/use-media-query";
import type { TokenAppId } from "../../../../../../packages/shared/app-tokens";
import { REPLACED_BY_EMAIL } from "../../../../../../packages/shared/connected-apps";
import { Button } from "@/components/atoms/Button";
import { SignInTogetherWindow } from "@/components/organisms/message-cards/ConnectorCardWindow";
import { PopupsHere } from "@/components/molecules/PopupsHere";
import { NARROW_WINDOW, Window, WindowPresence } from "@/components/molecules/Window";
import { EmailCard } from "./EmailCard";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { PaneHeader } from "@/components/molecules/PageHead";
import { ItemRow, NavRow } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { WindowClose } from "@/components/molecules/WindowClose";
import { McpServersPanel } from "./McpServersPanel";
import { takeConnectAppsReturn } from "@/components/organisms/onboarding/SidebarTemplates";
import { XCard } from "./XCard";
import { AppPage, type OwnCardHow } from "./AppPage";
import { AppRow, type RowState } from "./AppRow";
import { byPopularity, CATEGORY_LABEL, categoryCounts, inCategory, popularity, searchApps, type AppEntry, type Connection } from "./catalog";
import { CUSTOM_MCP, EMAIL, GMAIL } from "./native-entries";
import { OnePasswordBody } from "./OnePasswordBody";
import { HOME, MCP_SERVERS_ID, type AppListPage, type ConnectAppsPage } from "./open";
import { GmailPassword, TokenCard } from "./TokenCard";
import { useApps } from "./use-apps";
import { useConnectAppsNav } from "./use-nav";
import { useConnectAppsPhoneBar } from "./use-phone-bar";
import { AppsRail, BesideConnected, formatCount, AppSearch, listedNames, TopNote, UncheckedList } from "./window-parts";
import { ScrollThumb } from "@/components/organisms/connect-apps/ScrollThumb";
import { say } from "@/components/molecules/Toasts";
import { WindowedRows } from "@/components/organisms/connect-apps/WindowedRows";
import "./connect-apps.css";

const WINDOWED_ROWS_MIN = 40;
const ROW_PITCH = { wide: 54, compact: 68 };
const APP_ROWS = { wide: "[--row-min:52px] [--row-hint-space:nowrap] [--row-hint-overflow:hidden]", compact: "[--row-min:66px] [--row-hint-space:nowrap] [--row-hint-overflow:hidden]" };
const LISTS = "gap-6 px-6 py-6 max-sm:px-4";
const TOAST = "connect-apps";
const isServersPage = (page: ConnectAppsPage) => page.kind === "detail" && (page.id === MCP_SERVERS_ID || page.id === CUSTOM_MCP);
const isListed = (entry: AppEntry) => entry.kind !== "custom";

function listTitle(page: AppListPage, device?: string): string {
  if (page.kind === "home") return device ? t("connectApps.yourAppsOn", { device }) : t("connectApps.yourApps");
  if (page.kind === "popular") return t("connectApps.popular");
  return page.kind === "all" ? t("connectApps.allApps") : t(CATEGORY_LABEL[page.category]);
}

interface FrozenRowOrder { key: string; mine: string[]; rest: string[]; unknown: ReadonlySet<string> }

const TAB_STOPS = "button:enabled, a[href], input:enabled, textarea:enabled, [tabindex]";

function keepTabInside(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(TAB_STOPS)].filter((stop) => stop.tabIndex >= 0 && stop.checkVisibility());
  const [edge, other] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
  if (document.activeElement !== edge && !(event.shiftKey && document.activeElement === event.currentTarget)) return;
  event.preventDefault();
  other?.focus();
}

export function ConnectAppsWindow({ page: requested, nonce, onClose, onTemplates }: {
  page: ConnectAppsPage;
  nonce: number;
  onClose: () => void;
  onTemplates: () => void;
}) {
  const { dispatch } = useStore();
  const otherDevice = useOtherDevice()?.name;
  const eachDeviceOwn = useHome() === null;
  const device = eachDeviceOwn ? otherDevice : undefined;
  const compact = useMediaQuery(NARROW_WINDOW) || phoneApp();
  const size = compact ? "compact" : "wide";
  const { page, trail, view, nav, go, back } = useConnectAppsNav(requested, nonce, compact);
  const openServers = () => go({ kind: "detail", id: MCP_SERVERS_ID });
  const open = (id: string) => go({ kind: "detail", id });
  const apps = useApps({ forBot: page.kind === "detail" && page.forBot === true, open });
  const { entries, byId, ready, unchecked, connections, remote } = apps;
  const [query, setQuery] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const layout = useRef<FrozenRowOrder | null>(null);
  const scrollOf = useRef(new WeakMap<ConnectAppsPage, number>());
  const [returning] = useState(takeConnectAppsReturn);
  const [slidesOnArrival, setSlidesOnArrival] = useState(returning);
  const [handsOver, setHandsOver] = useState(false);
  const toTemplates = () => { setHandsOver(true); onTemplates(); };

  const listPage: AppListPage = page.kind !== "detail" ? page : trail.findLast((past): past is AppListPage => past.kind !== "detail") ?? HOME;
  const trimmed = query.trim();
  const searching = trimmed.length > 0;
  const detail = page.kind === "detail" ? byId.get(page.id) ?? (REPLACED_BY_EMAIL.has(page.id) ? byId.get(EMAIL) : undefined) : undefined;
  const pageKey = page.kind === "detail" ? `app:${detail?.id ?? page.id}` : "lists";
  const offline = connections.state === "home-offline";
  const unread = offline || connections.state === "failed" || connections.listFailed || (ready && !connections.ready);

  useEffect(() => {
    const at = scrollOf.current.get(page) ?? 0;
    scroller.current?.scrollTo({ top: at });
    setScrolled(at > 0);
    if (dialog.current && !dialog.current.contains(document.activeElement)) dialog.current.focus({ preventScroll: true });
  }, [page]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [trimmed]);
  const known = useRef(new Map<string, Connection>());
  const justAdded = useRef<{ text: string; company: string } | null>(null);
  useEffect(() => {
    const added: AppEntry[] = [];
    for (const entry of entries) {
      if (entry.kind === "app" && connections.state !== "ready") continue;
      const now = apps.connection(entry);
      if (now === "connected" && known.current.get(entry.id) === "disconnected") added.push(entry);
      if (now !== "unknown") known.current.set(entry.id, now);
    }
    const [first] = added;
    if (!first) return;
    const company = apps.listingOf(first)?.signInCompany?.name;
    closeExternalPage();
    const text = t("connectApps.added", { name: company && added.length > 1 ? t("connectors.card.companyApps", { count: added.length, company }) : first.label });
    justAdded.current = company ? { text, company } : null;
    say(text, { kind: TOAST });
  }, [entries, apps, connections.state]);
  const settled = connections.flow?.step === "connected";
  useEffect(() => {
    if (!settled) return;
    const added = justAdded.current;
    const refused = (connections.listings ?? []).filter((one) => one.signInCompany?.name === added?.company && connections.notAllowed.includes(one.id) && !connections.isConnected(one.id));
    if (added && refused.length) say(`${added.text}. ${t("connectApps.notAllowed", { company: added.company, names: listedNames(refused.map(({ label }) => label)) })}`, { kind: TOAST });
    justAdded.current = null;
    clearSettledSignIn();
  }, [settled]);
  useEffect(() => {
    if (!remote.error) return;
    say(remote.error, { kind: TOAST, tone: "error" });
    remote.clearError();
  }, [remote]);

  useEffect(() => setQuery(""), [nonce]);
  const missingId = page.kind === "detail" && ready && !detail && !isServersPage(page) ? page.id : null;
  useEffect(() => {
    if (!missingId) return;
    setQuery(missingId);
    go(HOME);
  }, [missingId]);

  const pick = (next: AppListPage) => { setQuery(""); go(next); };
  const leaveFor = (action: Action) => { onClose(); dispatch(action); };
  const title = searching ? t("connectApps.search.title") : compact && !device && listPage.kind === "home" ? t("connectApps.section.apps") : listTitle(listPage, device);
  const pageTitle = page.kind === "detail" && compact ? (isServersPage(page) ? t("connectApps.mcp") : detail?.label ?? t("connectApps.title")) : title;
  const { phone, nativeBar, handleBack } = useConnectAppsPhoneBar(pageTitle, trail.length, back, onClose);

  const listed = useMemo(() => entries.filter(isListed), [entries]);
  const categories = useMemo(() => categoryCounts(listed), [listed]);
  const mine = listed.filter(apps.isMine);
  const total = ready && connections.listings && remote.directory.value ? listed.length : null;
  const layoutKey = `${view}:${ready}:${connections.listings !== null}:${connections.state}`;
  if (ready && page.kind !== "detail" && layout.current?.key !== layoutKey) {
    const isMine = new Set(mine);
    const members = page.kind === "category" ? inCategory(listed, page.category) : byPopularity(listed);
    const shown = page.kind === "home" || page.kind === "popular" ? members.filter((entry) => popularity(entry) !== Infinity) : members;
    const ids = (list: AppEntry[]) => list.map((entry) => entry.id);
    layout.current = {
      key: layoutKey,
      mine: offline ? [] : ids(page.kind === "home" ? mine : shown.filter((entry) => isMine.has(entry))),
      rest: ids(shown.filter((entry) => !isMine.has(entry) || offline)),
      unknown: new Set(ids(listed.filter((entry) => apps.connection(entry) === "unknown"))),
    };
  }
  if (page.kind === "home" && layout.current && !offline) {
    const { mine: there, rest, unknown } = layout.current;
    there.push(...mine.map((entry) => entry.id).filter((id) => !there.includes(id) && !rest.includes(id) && !unknown.has(id)));
  }
  const drawn = (ids: string[] | undefined) => (ids ?? []).flatMap((id) => byId.get(id) ?? []);
  const hits = useMemo(() => (searching ? searchApps(entries, trimmed) : []), [entries, searching, trimmed]);

  const openEntry = (entry: AppEntry) => entry.kind === "custom" ? openServers() : open(entry.id);
  const stateOf = (entry: AppEntry): RowState => {
    const { hint, tone, value, action } = apps.rowOf(entry);
    if (compact) return { hint, tone };
    return { hint, tone, value, ...(action ? { action: { ...action, disabled: offline || action.disabled } } : {}) };
  };
  const row = (entry: AppEntry) => <AppRow key={entry.id} entry={entry} tile={compact ? 40 : 32} state={stateOf(entry)} dimmed={offline} onOpen={() => openEntry(entry)} />;
  const rows = (list: AppEntry[]) => list.length > WINDOWED_ROWS_MIN ? <WindowedRows items={list} pitch={ROW_PITCH[size]} scroller={scroller} render={row} /> : list.map(row);

  const searchField = () => dialog.current?.querySelector<HTMLInputElement>("[data-apps-search] input");
  const onListKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const at = document.activeElement;
    const field = searchField();
    const stops = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-app-row] > button, button.list-row") ?? [])];
    const from = stops.indexOf(at as HTMLElement);
    if (from < 0 && at !== field) return;
    event.preventDefault();
    const to = event.key === "ArrowDown" ? from + 1 : from - 1;
    if (to < 0) field?.focus();
    else stops[to]?.focus();
  };
  const onSearchKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && hits[0]) {
      event.preventDefault();
      openEntry(hits[0]);
    }
  };

  const onEscape = () => {
    if (page.kind === "detail" || !query) { onClose(); return; }
    setQuery("");
    searchField()?.focus();
  };

  const unreadCard = unread && (
    <Card className={page.kind === "detail" ? undefined : "-mt-3"}>
      <div role="alert">
        <ItemRow title={t(offline ? "connectApps.homeOffline.short" : "connectApps.unchecked")} hint={t(offline ? "connectApps.homeOffline.hint" : "connectApps.unchecked.hint")}>
          <Button size="row" data-again="" onClick={connections.reload}>{t("connectApps.retry")}</Button>
        </ItemRow>
      </div>
    </Card>
  );
  const results = () => (
    <PanelSections className={LISTS}>
      <p className="sr-only" role="status">{hits.length ? appCount(hits.length) : t("connectApps.noApp", { query: trimmed })}</p>
      {unreadCard}
      {hits.length > 0 ? <Card label={t("connectApps.section.apps")} className={APP_ROWS[size]}>{rows(hits)}</Card> : (
        <>
          <TopNote title={t("connectApps.noApp", { query: trimmed })}>{t("connectApps.noApp.hint")}</TopNote>
          <Card className={APP_ROWS[size]}>{[EMAIL, CUSTOM_MCP].flatMap((id) => byId.get(id) ?? []).map(row)}</Card>
        </>
      )}
    </PanelSections>
  );
  const lists = () => {
    if (!layout.current || page.kind === "detail") return null;
    const connected = drawn(layout.current.mine);
    const rest = drawn(layout.current.rest);
    const home = page.kind === "home";
    return (
      <PanelSections className={LISTS}>
        {unreadCard}
        {home && !connected.length && !unread && (unchecked.length > 0 ? <UncheckedList checks={unchecked} />
          : mine.length > 0 ? <TopNote title={t("apps.connected")}>{listedNames(mine.map(({ label }) => label))}</TopNote>
          : <TopNote title={t("connectApps.nothingYet")}>{t("connectApps.nothingYet.hint")}</TopNote>)}
        {connected.length > 0 && <Card label={t("apps.connected")} className={APP_ROWS[size]} action={home && <BesideConnected unchecked={unchecked} foundLate={mine.filter((entry) => !connected.includes(entry) && !rest.includes(entry)).map(({ label }) => label)} />} data-list="connected">{rows(connected)}</Card>}
        {home && <Card className={connected.length > 0 ? "-mt-3" : undefined}><NavRow title={t("connectApps.ownServers")} value={apps.ownServerCount ? formatCount(apps.ownServerCount) : undefined} onClick={openServers} data-own-servers="" /></Card>}
        {rest.length > 0 && <Card label={home ? t("connectApps.popular") : appCount(rest.length)} className={APP_ROWS[size]} data-list="apps">{rows(rest)}</Card>}
        {home && compact && (
          <Card label={t("connectApps.categories")}>
            <NavRow title={t("connectApps.allApps")} value={total === null ? undefined : formatCount(total)} onClick={() => pick({ kind: "all" })} />
            {categories.map(({ category, count }) => <NavRow key={category} title={t(CATEGORY_LABEL[category])} value={total === null ? undefined : formatCount(count)} onClick={() => pick({ kind: "category", category })} />)}
          </Card>
        )}
        {home && compact && <Card className="-mt-3"><NavRow title={t("connectApps.templates")} onClick={toTemplates} data-bot-templates-link="" /></Card>}
      </PanelSections>
    );
  };

  const hostedShown = detail?.kind === "hosted" ? detail.id : null;
  const hostedCards = <McpServersPanel hostedCards={{ shown: (id) => id === hostedShown }} />;
  const ownCard = (entry: AppEntry, how: OwnCardHow) => {
    if (entry.kind === "hosted") return hostedCards;
    if (entry.kind === "logins") return <OnePasswordBody status={apps.onePassword} failed={apps.onePasswordFailed} onRetry={apps.retryOnePassword} onManage={() => leaveFor({ type: "toggleAppSettings", open: true, section: "logins" })} />;
    if (entry.kind === "token") {
      const replacing = apps.replacing?.app === entry.id ? apps.replacing.id : undefined;
      return <TokenCard key={replacing} app={entry.id as TokenAppId} tokens={apps.tokens} replacing={replacing} preferToken={how.tokenFirst} say={how.say} />;
    }
    if (entry.id === "x") return <XCard />;
    return entry.id === GMAIL ? <GmailPassword mailboxes={apps.mailboxes} say={how.say} /> : <EmailCard mailboxes={apps.mailboxes} say={how.say} />;
  };
  const detailPage = () => {
    if (isServersPage(page)) {
      return (
        <PanelSections data-own-servers-page="" className="gap-6 px-6 pt-[18px] pb-6 max-sm:px-4 max-sm:pt-2">
          {offline && unreadCard}
          <McpServersPanel hideHosted noNew={offline} />
        </PanelSections>
      );
    }
    if (!detail) return null;
    return <AppPage entry={detail} apps={apps} compact={compact} unreadCard={unreadCard} ownBotsOnly={eachDeviceOwn} ownCard={ownCard} onOpen={open} />;
  };

  const sub = page.kind === "detail" || trail.length > 0;
  const content = (<>
    <WindowPresence>{connections.choosing && <SignInTogetherWindow key="choose" {...connections.choosing} />}</WindowPresence>
    <div className="settings-layout relative">
      {nativeBar && (
        <div aria-hidden className={cn("mobile-edge mobile-sheet-edge pointer-events-none absolute inset-x-0 top-0 z-50 h-[calc(var(--m-safe-top)+10px)] transition-opacity duration-150", scrolled ? "opacity-100" : "opacity-0")} />
      )}
      <WindowClose label={t("connectApps.close")} data-tour="apps-close" onClick={onClose} className="settings-close" />
      {!compact && (
        <AppsRail at={searching ? null : listPage} connectedCount={unread || !ready || unchecked.length ? null : mine.length} total={total} categories={total === null ? null : categories} onPick={pick} onTemplates={toTemplates} />
      )}
      <div className="settings-panel">
        <PaneHeader title={title} onBack={sub ? phone ? handleBack : back : undefined} backLabel={t("connectApps.back")} />
        <div key={pageKey} className="ca-pane" data-nav={nav ?? undefined} onKeyDown={onListKey}>
          {page.kind !== "detail" && <AppSearch query={query} total={total} onQuery={setQuery} onKeyDown={onSearchKey} />}
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={scroller} className="settings-scroll" onScroll={(event) => {
              scrollOf.current.set(page, event.currentTarget.scrollTop);
              setScrolled(event.currentTarget.scrollTop > 0);
            }}>
              {!ready && !isServersPage(page) ? <EmptyNote aria-busy="true" className="py-16">{t("connectors.loadingCatalog")}</EmptyNote>
                : page.kind === "detail" ? detailPage() : searching ? results() : lists()}
            </div>
            <ScrollThumb scroller={scroller} watch={pageKey} />
          </div>
        </div>
      </div>
    </div>
  </>);
  const frame = {
    ref: dialog,
    "data-connect-apps": "",
    "data-tour": "apps-panel",
    "data-compact": compact ? "" : undefined,
    "data-wipe-in": slidesOnArrival ? "pop" : undefined,
    onAnimationEnd: (event: AnimationEvent<HTMLDivElement>) => { if ((event.target as Element).parentElement?.parentElement === event.currentTarget) setSlidesOnArrival(false); },
    className: "ca-dialog settings-window settings-look",
  };
  if (phone) return <div tabIndex={-1} data-presentation="sheet" onKeyDown={keepTabInside} {...frame}><PopupsHere>{content}</PopupsHere></div>;
  return (
    <Window size="page" aria-label={t("connectApps.title")} initialFocus={() => dialog.current} onClose={onClose} onEscape={onEscape} entrance={!returning} exit={!handsOver} {...frame}>
      {content}
    </Window>
  );
}

const appCount = (count: number) => t(count === 1 ? "connectApps.appCount.one" : "connectApps.appCount.many", { count: formatCount(count) });
