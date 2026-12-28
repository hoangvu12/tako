import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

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
import { AnimatePresence } from "motion/react";

import { SignInTogetherWindow } from "@/components/organisms/message-cards/ConnectorCardWindow";
import { useDialogExit } from "@/components/molecules/dialog-exit";
import { EmailCard } from "./EmailCard";
import { Icon } from "@/components/atoms/icons/Icon";
import { McpServersPanel } from "./McpServersPanel";
import { takeConnectAppsReturn } from "@/components/organisms/onboarding/SidebarTemplates";
import { XCard } from "./XCard";
import { AppPage, type OwnCardHow } from "./AppPage";
import { AppRow, LinkRow, RowWords, type RowState } from "./AppRow";
import { byPopularity, CATEGORY_LABEL, categoryCounts, inCategory, popularity, searchApps, type AppEntry, type Connection } from "./catalog";
import { CUSTOM_MCP, EMAIL, GMAIL } from "./native-entries";
import { OnePasswordBody } from "./OnePasswordBody";
import { HOME, MCP_SERVERS_ID, type AppListPage, type ConnectAppsPage } from "./open";
import { GmailPassword, TokenCard } from "./TokenCard";
import { useApps } from "./use-apps";
import { useConnectAppsNav } from "./use-nav";
import { useConnectAppsPhoneBar } from "./use-phone-bar";
import { AppsRail, BesideConnected, EmptyList, formatCount, Group, AppSearch, listedNames, UncheckedList } from "./window-parts";
import { ScrollThumb } from "@/components/atoms/ScrollThumb";
import { say } from "@/components/molecules/Toasts";
import { WindowedRows } from "@/components/molecules/WindowedRows";
import "./connect-apps.css";

const NARROW = "(max-width: 639.98px)";
const WINDOWED_ROWS_MIN = 40;
const TOAST = "connect-apps";
const isServersPage = (page: ConnectAppsPage) => page.kind === "detail" && (page.id === MCP_SERVERS_ID || page.id === CUSTOM_MCP);
const isListed = (entry: AppEntry) => entry.kind !== "custom";

function listTitle(page: AppListPage, device?: string): string {
  if (page.kind === "home") return device ? t("connectApps.yourAppsOn", { device }) : t("connectApps.yourApps");
  if (page.kind === "popular") return t("connectApps.popular");
  return page.kind === "all" ? t("connectApps.allApps") : t(CATEGORY_LABEL[page.category]);
}

interface FrozenRowOrder { key: string; mine: string[]; rest: string[]; unknown: ReadonlySet<string> }

function useEscapeWhenFocusIsLost(onEscape: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const at = document.activeElement;
      if (at && at !== document.body && at !== document.documentElement) return;
      event.preventDefault();
      onEscape();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onEscape]);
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
  const compact = useMediaQuery(NARROW) || phoneApp();
  const { page, trail, view, nav, go, back } = useConnectAppsNav(requested, nonce, compact);
  const openServers = () => go({ kind: "detail", id: MCP_SERVERS_ID });
  const open = (id: string) => go({ kind: "detail", id });
  const apps = useApps({ forBot: page.kind === "detail" && page.forBot === true, open });
  const { entries, byId, ready, unchecked, connections, remote } = apps;
  const [query, setQuery] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const scrim = useDialogExit<HTMLDivElement>(".ca-dialog");
  const layout = useRef<FrozenRowOrder | null>(null);
  const scrollOf = useRef(new WeakMap<ConnectAppsPage, number>());
  const [returning] = useState(takeConnectAppsReturn);
  const [slidesOnArrival, setSlidesOnArrival] = useState(returning);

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
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, []);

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
  const rows = (list: AppEntry[]) => list.length > WINDOWED_ROWS_MIN ? <WindowedRows items={list} pitch={compact ? 66 : 52} scroller={scroller} render={row} /> : list.map(row);

  const searchField = () => dialog.current?.querySelector<HTMLInputElement>(".ca-search input");
  const onListKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const at = document.activeElement;
    const field = searchField();
    const stops = [...(scroller.current?.querySelectorAll<HTMLElement>(".ca-row-open, .ca-row-link") ?? [])];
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
  useEscapeWhenFocusIsLost(onEscape);
  const onDialogKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onEscape();
      return;
    }
    if (event.key !== "Tab" || !dialog.current) return;
    const focusable = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled], [tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const at = document.activeElement;
    if (event.shiftKey && (at === first || at === dialog.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && at === last) { event.preventDefault(); first.focus(); }
  };

  const unreadCard = unread && (
    <Group tight={page.kind !== "detail"}>
      <div className="ca-row" role="alert">
        <RowWords name={t(offline ? "connectApps.homeOffline.short" : "connectApps.unchecked")} hint={t(offline ? "connectApps.homeOffline.hint" : "connectApps.unchecked.hint")} />
        <Button size="row" data-again="" onClick={connections.reload}>{t("connectApps.retry")}</Button>
      </div>
    </Group>
  );
  const results = () => (
    <>
      <p className="sr-only" role="status">{hits.length ? appCount(hits.length) : t("connectApps.noApp", { query: trimmed })}</p>
      {unreadCard}
      {hits.length > 0 ? <Group title={t("connectApps.section.apps")}>{rows(hits)}</Group> : (
        <>
          <EmptyList title={t("connectApps.noApp", { query: trimmed })} hint={t("connectApps.noApp.hint")} />
          <Group>
            {[EMAIL, CUSTOM_MCP].flatMap((id) => byId.get(id) ?? []).map(row)}
          </Group>
        </>
      )}
    </>
  );
  const lists = () => {
    if (!layout.current || page.kind === "detail") return null;
    const connected = drawn(layout.current.mine);
    const rest = drawn(layout.current.rest);
    const home = page.kind === "home";
    return (
      <>
        {unreadCard}
        {home && !connected.length && !unread && (unchecked.length > 0 ? <UncheckedList checks={unchecked} />
          : mine.length > 0 ? <EmptyList icon="plug" title={t("apps.connected")} oneLineEach hint={listedNames(mine.map(({ label }) => label))} />
          : <EmptyList icon="plug" title={t("connectApps.nothingYet")} hint={t("connectApps.nothingYet.hint")} />)}
        {connected.length > 0 && <Group title={t("apps.connected")} beside={home && <BesideConnected unchecked={unchecked} foundLate={mine.filter((entry) => !connected.includes(entry) && !rest.includes(entry)).map(({ label }) => label)} />} data-list="connected">{rows(connected)}</Group>}
        {home && <Group tight={connected.length > 0}><LinkRow label={t("connectApps.ownServers")} value={apps.ownServerCount ? formatCount(apps.ownServerCount) : undefined} onOpen={openServers} data-own-servers="" /></Group>}
        {rest.length > 0 && <Group title={home ? t("connectApps.popular") : appCount(rest.length)} data-list="apps">{rows(rest)}</Group>}
        {home && compact && (
          <Group title={t("connectApps.categories")}>
            <LinkRow label={t("connectApps.allApps")} value={total === null ? undefined : formatCount(total)} onOpen={() => pick({ kind: "all" })} />
            {categories.map(({ category, count }) => <LinkRow key={category} label={t(CATEGORY_LABEL[category])} value={total === null ? undefined : formatCount(count)} onOpen={() => pick({ kind: "category", category })} />)}
          </Group>
        )}
        {home && compact && <Group tight><LinkRow label={t("connectApps.templates")} onOpen={onTemplates} data-bot-templates-link="" /></Group>}
      </>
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
        <div className="ca-servers" data-own-servers-page="">
          {offline && unreadCard}
          <McpServersPanel hideHosted noNew={offline} />
        </div>
      );
    }
    if (!detail) return null;
    return <AppPage entry={detail} apps={apps} compact={compact} unreadCard={unreadCard} ownBotsOnly={eachDeviceOwn} ownCard={ownCard} onOpen={open} />;
  };

  const sub = page.kind === "detail" || trail.length > 0;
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
        data-compact={compact ? "" : undefined} data-wipe-in={slidesOnArrival ? "pop" : undefined} onKeyDown={onDialogKey}
        onAnimationEnd={(event) => { if ((event.target as Element).parentElement?.parentElement === event.currentTarget) setSlidesOnArrival(false); }}>
        <AnimatePresence>{connections.choosing && <SignInTogetherWindow key="choose" {...connections.choosing} />}</AnimatePresence>
        <div className="ca-layout">
          {nativeBar && (
            <div aria-hidden className={cn("mobile-edge mobile-sheet-edge pointer-events-none absolute inset-x-0 top-0 z-50 h-[calc(var(--m-safe-top)+10px)] transition-opacity duration-150", scrolled ? "opacity-100" : "opacity-0")} />
          )}
          <button type="button" data-tour="apps-close" className="ca-close" aria-label={t("connectApps.close")} onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
          {!compact && (
            <AppsRail at={searching ? null : listPage} connectedCount={unread || !ready || unchecked.length ? null : mine.length} total={total} categories={total === null ? null : categories} onPick={pick} onTemplates={onTemplates} />
          )}
          <div className="ca-panel">
            <header className="ca-title">
              {sub && (
                <button type="button" className="ca-back" aria-label={t("connectApps.back")} onClick={phone ? handleBack : back}>
                  <Icon name="chevron-left" size={16} />
                </button>
              )}
              <h2>{title}</h2>
            </header>
            <div key={pageKey} className="ca-pane" data-nav={nav ?? undefined} onKeyDown={onListKey}>
              {page.kind !== "detail" && <AppSearch query={query} total={total} onQuery={setQuery} onKeyDown={onSearchKey} />}
              <div className="ca-body">
                <div ref={scroller} className="ca-scroll" onScroll={(event) => {
                  scrollOf.current.set(page, event.currentTarget.scrollTop);
                  setScrolled(event.currentTarget.scrollTop > 0);
                }}>
                  <div className="ca-content">{!ready && !isServersPage(page) ? <p className="ca-loading" aria-busy="true">{t("connectors.loadingCatalog")}</p>
                    : page.kind === "detail" ? detailPage() : searching ? results() : lists()}</div>
                </div>
                <ScrollThumb scroller={scroller} watch={pageKey} className="ca-scrollbar" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const appCount = (count: number) => t(count === 1 ? "connectApps.appCount.one" : "connectApps.appCount.many", { count: formatCount(count) });
