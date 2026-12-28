import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronRight, Link2Off, Loader2, LogIn, Plus, RefreshCw, Search, Star, X } from "@/icons";
import type { Bot, InstanceInfo } from "@/state/store";
import { STARRED_TAB, type ModelPickerTabs, type PickerAiTab } from "@/lib/model-picker-tabs";
import type { MenuGroup, MenuModelRow, MenuStarredRow } from "@/lib/simple-model-menu";
import { modelBlurb } from "@/lib/model-friendly";
import { dropAi, stepAi } from "@/lib/ai-order";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BotAvatar } from "@/components/atoms/Avatar";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { SlidingPills } from "@/components/atoms/SlidingPills";
import { PickerThinkingPart, type PickerFast, type PickerThinking } from "./PickerThinking";

export type PickerScope = "bot" | "all";

export interface PickerOwnRow {
  id: string;
  label: string;
  meta?: string;
  title?: string;
  avatar?: boolean;
  picked: boolean;
  onPick: () => void;
}

export interface PickerFirstTab {
  id: string;
  label: string;
  mark: ReactNode;
  opensHere: boolean;
  list: ReactNode;
  hits: number;
}

export interface ModelPickerFaceProps {
  tabs: ModelPickerTabs;
  firstTab?: PickerFirstTab;
  query: string;
  bot?: Pick<Bot, "name" | "color" | "avatarUrl" | "avatarCrop" | "avatarZoom" | "avatarFocusX" | "avatarFocusY" | "look">;
  ownRows?: readonly PickerOwnRow[];
  aiHeading?: (group: MenuGroup) => { note?: string; beside?: string } | undefined;
  thinking?: PickerThinking;
  fast?: PickerFast;
  scope?: { value: PickerScope; onChange: (value: PickerScope) => void };
  waitingStarKey?: string | null;
  idPrefix: string;
  onQuery: (query: string) => void;
  onPick: (instance: InstanceInfo, model: string, variant?: string) => void;
  onToggleStar?: (key: string) => void;
  onShowAi?: (instance: InstanceInfo) => void;
  onSetUp?: (instance: InstanceInfo) => void;
  onCheckAgain: (instance: InstanceInfo) => void;
  onMore?: () => void;
  onDisconnect?: (instance: InstanceInfo, provider: string) => void;
  onReorder?: (instanceIds: string[]) => void;
}

export const MENU_GUTTER = "flex size-4 shrink-0 items-center justify-center";
const MENU_ICON = "shrink-0 text-ink-secondary";
export const MENU_LABEL = "flex h-6 shrink-0 items-end gap-2 px-2 pb-0.5 text-[12px] font-medium leading-4 text-ink-tertiary";
const MENU_LINE = "flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 px-2 text-[13px] leading-[18px] touch:h-10";
export const MENU_NOTE = "px-2 py-1 text-[12px] leading-4 text-ink-tertiary";
const MENU_ROW = "group flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 rounded-[10px] px-2 text-left text-[13px] leading-[18px] text-ink hover:bg-ink/[0.06] focus:bg-ink/[0.06] active:bg-ink/[0.08] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:h-10";
const MENU_STROKE = 1.75;
const MENU_TRAILING = "shrink-0 text-ink-tertiary rtl:-scale-x-100";
const SIMPLE_MENU_META = "min-w-0 max-w-full truncate text-[12px] leading-4 text-ink-tertiary";
export const SIMPLE_MENU_ROW = "group flex min-h-[30px] w-full min-w-0 shrink-0 items-center gap-2 rounded-[10px] px-2 py-1 text-left text-[13px] leading-[18px] text-ink hover:bg-ink/[0.06] focus:bg-ink/[0.06] active:bg-ink/[0.08] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:min-h-10";

const Gutter = ({ children }: { children?: ReactNode }) => <span className={MENU_GUTTER}>{children}</span>;
const Forward = () => <ChevronRight size={16} strokeWidth={MENU_STROKE} className={MENU_TRAILING} aria-hidden="true" />;
const PICKED_ROW = "aria-pressed:bg-ink/[0.06]";
const AI_DRAG_TYPE = "application/x-tako-ai";
const DROP_LINES = "data-ai-dragging:opacity-40"
  + " before:pointer-events-none before:absolute before:inset-y-1 before:-start-[2px] before:w-0.5 before:rounded-full before:bg-accent before:opacity-0 data-[ai-drop=before]:before:opacity-100"
  + " after:pointer-events-none after:absolute after:inset-y-1 after:-end-[2px] after:w-0.5 after:rounded-full after:bg-accent after:opacity-0 data-[ai-drop=after]:after:opacity-100";
const TAB = "relative flex h-7 w-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-ink/[0.06] aria-selected:bg-ink/[0.08] aria-selected:text-ink touch:h-9 touch:w-10 [&>:first-child]:opacity-60 aria-selected:[&>:first-child]:opacity-100";

function RowLines({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate">{label}</span>
      {children}
    </span>
  );
}

function ModelRow({ instance, row, logo, account, waiting, onPick, onToggleStar }: {
  instance: InstanceInfo;
  row: MenuModelRow;
  logo?: string;
  account?: string;
  waiting: boolean;
  onPick: ModelPickerFaceProps["onPick"];
  onToggleStar?: ModelPickerFaceProps["onToggleStar"];
}) {
  const { option } = row;
  const reason = row.blocked ? t("model.orgBlocked") : undefined;
  const starrable = !row.blocked && !row.auto && onToggleStar;
  return (
    <div data-model-row className="group/star relative">
      <button
        type="button"
        data-menu-row
        data-org-blocked={row.blocked || undefined}
        disabled={row.blocked}
        aria-pressed={row.current}
        aria-busy={waiting || undefined}
        aria-label={[option.label, option.provider, account ?? logo, reason].filter(Boolean).join(" · ")}
        title={[option.label, option.provider, account ?? logo, reason ?? modelBlurb(option)].filter(Boolean).join(" · ")}
        tabIndex={-1}
        onClick={() => onPick(instance, row.model ?? option.id, row.variant)}
        className={cn(SIMPLE_MENU_ROW, PICKED_ROW, "min-h-8", starrable ? "pe-8" : "pe-2")}
      >
        <Gutter>{logo && <InstanceProviderMark instance={instance} size={14} subtle />}</Gutter>
        <RowLines label={row.label}>
          {row.route && <span data-picker-route className={SIMPLE_MENU_META}>{row.route}</span>}
          {account && <span data-picker-row-account className={SIMPLE_MENU_META}>{account}</span>}
          {reason && <span data-picker-org-blocked className={SIMPLE_MENU_META}>{reason}</span>}
        </RowLines>
        {waiting ? <Loader2 size={14} className="shrink-0 animate-spin text-ink-tertiary" aria-hidden="true" />
          : row.current && <Check size={14} className="shrink-0 text-accent-text" aria-hidden="true" />}
      </button>
      {starrable && (
        <button
          type="button"
          data-star-toggle
          tabIndex={-1}
          aria-pressed={row.starred}
          aria-label={t(row.starred ? "model.picker.unstar" : "model.picker.star", { name: row.label })}
          onClick={() => onToggleStar(row.star)}
          className={cn("absolute end-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-[6px] text-ink-tertiary transition-colors hover:bg-ink/[0.08] hover:text-ink focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none touch:size-8",
            row.starred ? "text-accent-text hover:text-accent-text" : !row.current && "opacity-0 group-hover/star:opacity-100 group-focus-within/star:opacity-100 touch:opacity-100")}
        >
          <Star size={14} fill={row.starred ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function Quiet({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2.5 px-2 py-2.5">
      <span className="text-ink">{title}</span>
      {body && <span className="text-[12px] leading-4 text-ink-tertiary">{body}</span>}
      {children}
    </div>
  );
}

function AiList({ group, props }: { group: MenuGroup; props: ModelPickerFaceProps }) {
  const { instance, body } = group;
  if (body.kind === "empty") {
    return body.loading ? (
      <div role="status" className={cn(MENU_LINE, "text-ink-tertiary")}>
        <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
        <span className="min-w-0 flex-1 truncate">{t("model.loadingModels", { name: group.provider })}</span>
      </div>
    ) : (
      <>
        {body.failed
          ? <p role="alert" className={cn(MENU_NOTE, "ps-8")}>{t("model.simple.checkFailed")}</p>
          : body.problem
            ? <p data-picker-models-problem={body.problem.kind} className={cn(MENU_NOTE, "ps-8")}>{body.problem.line}</p>
            : <p className={cn(MENU_NOTE, "ps-8")}>{t("model.simple.noModels")}</p>}
        <button type="button" data-menu-row data-picker-refresh tabIndex={-1} disabled={props.tabs.busy} onClick={() => props.onCheckAgain(instance)} className={MENU_ROW}>
          <Gutter>
            {props.tabs.busy
              ? <Loader2 size={14} className="animate-spin text-ink-secondary" aria-hidden="true" />
              : <RefreshCw size={16} strokeWidth={MENU_STROKE} className={MENU_ICON} aria-hidden="true" />}
          </Gutter>
          <span className="min-w-0 flex-1 truncate">{t("common.checkAgain")}</span>
        </button>
      </>
    );
  }
  if (body.kind !== "models") return null;
  return (
    <>
      {body.rows.map((row, index) => (
        <div key={row.option.id} className="contents">
          {index === body.localFrom && <div className={MENU_LABEL}>{t("model.localModels")}</div>}
          <ModelRow instance={instance} row={row} waiting={props.waitingStarKey === row.star} onPick={props.onPick} onToggleStar={props.onToggleStar} />
        </div>
      ))}
      {body.probing && (
        <div role="status" className={cn(MENU_LINE, "text-ink-tertiary")}>
          <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
          <span className="min-w-0 flex-1 truncate">{t("model.lookingLocal")}</span>
        </div>
      )}
      {body.signInForOwn && props.onSetUp && (
        <button type="button" data-menu-row data-picker-own-sign-in tabIndex={-1} onClick={() => props.onSetUp!(instance)} className={MENU_ROW}>
          <Gutter><LogIn size={16} strokeWidth={MENU_STROKE} className={MENU_ICON} aria-hidden="true" /></Gutter>
          <span className="min-w-0 flex-1 truncate">{t("model.simple.signInForOwn", { name: group.provider })}</span>
          <Forward />
        </button>
      )}
    </>
  );
}

function Scope({ scope, labelId }: { scope: NonNullable<ModelPickerFaceProps["scope"]>; labelId: string }) {
  const choices: Array<{ value: PickerScope; label: string; hint: string }> = [
    { value: "bot", label: t("model.picker.thisBot"), hint: t("model.picker.thisBotHint") },
    { value: "all", label: t("model.picker.allBots"), hint: t("model.picker.allBotsHint") },
  ];
  return (
    <div className="flex h-[30px] items-center gap-2 pe-1 ps-2 touch:h-10">
      <span id={labelId} className="min-w-0 flex-1 truncate">{t("model.picker.useFor")}</span>
      <SlidingPills aria-labelledby={labelId} data-picker-scope value={scope.value} onPick={scope.onChange} className="m-0 me-0.5 shrink-0 bg-ink/[0.04] p-0.5" pillClassName="h-5 px-2.5 touch:h-[26px]"
        options={choices.map((choice) => ({ value: choice.value, label: choice.label, title: choice.hint, attrs: { "data-scope-pill": choice.value } }))} />
    </div>
  );
}

export function ModelPickerFace(props: ModelPickerFaceProps) {
  const { tabs, firstTab, query, idPrefix } = props;
  const [chosenTab, setChosenTab] = useState(firstTab?.opensHere ? firstTab.id : tabs.picked);
  const accountRow = useRef<HTMLButtonElement>(null);
  const [shownAccount, setShownAccount] = useState<Readonly<Record<string, string>>>({});
  const [accountsOpen, setAccountsOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const tabStrip = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const tabIds = [STARRED_TAB, ...(firstTab ? [firstTab.id] : []), ...tabs.tabs.map((tab) => tab.id)];
  const tab = tabIds.includes(chosenTab) ? chosenTab : STARRED_TAB;
  const ai = tabs.tabs.find((one) => one.id === tab);
  const accountOf = (one: PickerAiTab): MenuGroup => one.accounts.find((account) => account.instance.instanceId === shownAccount[one.id]) ?? one.accounts[one.home]!;
  const group = ai ? accountOf(ai) : undefined;
  const searching = tabs.hits !== null;
  const logoed = tabs.tabs.length > 1 || firstTab !== undefined;
  const showsFirstTab = firstTab !== undefined && tab === firstTab.id;
  const hitCount = (tabs.hits?.length ?? 0) + (firstTab?.hits ?? 0);
  const heading = group && props.aiHeading?.(group);

  const measure = () => {
    const box = list.current;
    if (box) setMoreBelow(box.scrollHeight - box.scrollTop - box.clientHeight > 1);
  };
  const shownInstance = group?.instance;
  const shownInstanceId = shownInstance?.instanceId;
  const { onShowAi } = props;
  useEffect(measure);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    box.scrollTop = 0;
    box.querySelector<HTMLElement>('[data-menu-row][aria-pressed="true"]')?.scrollIntoView({ block: "center" });
  }, [tab, shownInstanceId, accountsOpen, tabs.query]);
  useEffect(() => {
    tabStrip.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);
  const lookedIn = useRef<string | null>(null);
  useEffect(() => {
    if (!shownInstance || lookedIn.current === shownInstance.instanceId) return;
    lookedIn.current = shownInstance.instanceId;
    onShowAi?.(shownInstance);
  }, [shownInstance, onShowAi]);
  const accountsWereOpen = useRef(false);
  useEffect(() => {
    if (accountsOpen) list.current?.querySelector<HTMLElement>('[data-picker-account][aria-pressed="true"]')?.focus({ preventScroll: true });
    else if (accountsWereOpen.current) accountRow.current?.focus({ preventScroll: true });
    accountsWereOpen.current = accountsOpen;
  }, [accountsOpen]);

  const showTab = (id: string) => {
    setChosenTab(id);
    setAccountsOpen(false);
    if (query) props.onQuery("");
  };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const at = tabIds.indexOf(tab);
    const to = event.key === (rtl ? "ArrowLeft" : "ArrowRight") ? at + 1 : event.key === (rtl ? "ArrowRight" : "ArrowLeft") ? at - 1
      : event.key === "Home" ? 0 : event.key === "End" ? tabIds.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.altKey) {
      if (ai && (to === at + 1 || to === at - 1)) moveTab(ai.id, stepAi(aiIds, ai.id, to > at ? 1 : -1));
      return;
    }
    const next = tabIds[(to + tabIds.length) % tabIds.length]!;
    showTab(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-picker-tab="${CSS.escape(next)}"]`)?.focus();
  };
  const aiIds = tabs.tabs.map((one) => one.id);
  const canReorder = Boolean(props.onReorder) && aiIds.length > 1;
  const moveTab = (moving: string, next: string[]) => {
    if (!props.onReorder || next.every((id, index) => id === aiIds[index])) return;
    props.onReorder(next.flatMap((id) => tabs.tabs.find((one) => one.id === id)?.accounts.map((account) => account.instance.instanceId) ?? []));
    const moved = tabs.tabs.find((one) => one.id === moving);
    const status = document.getElementById(`${idPrefix}-ai-order`);
    if (status && moved) status.textContent = t("sidebar.section.moved", { name: accountOf(moved).provider, position: next.indexOf(moving) + 1, count: next.length });
  };
  const clearDrag = (from: Element) => {
    for (const element of from.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[data-ai-drop], [data-ai-dragging]") ?? []) {
      delete element.dataset.aiDrop;
      delete element.dataset.aiDragging;
    }
  };
  const side = (event: DragEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const first = event.clientX < rect.left + rect.width / 2;
    return first === (getComputedStyle(event.currentTarget).direction !== "rtl") ? "before" as const : "after" as const;
  };
  const drag = (id: string) => !canReorder || !aiIds.includes(id) ? {} : {
    draggable: true,
    "aria-keyshortcuts": "Alt+ArrowLeft Alt+ArrowRight",
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(AI_DRAG_TYPE, id);
      event.currentTarget.dataset.aiDragging = "";
    },
    onDragEnd: (event: DragEvent<HTMLElement>) => clearDrag(event.currentTarget),
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!event.dataTransfer.types.includes(AI_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (!event.currentTarget.hasAttribute("data-ai-dragging")) event.currentTarget.dataset.aiDrop = side(event);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => { delete event.currentTarget.dataset.aiDrop; },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const moving = event.dataTransfer.getData(AI_DRAG_TYPE);
      if (!moving) return;
      event.preventDefault();
      const where = side(event);
      clearDrag(event.currentTarget);
      if (moving !== id) moveTab(moving, dropAi(aiIds, moving, id, where));
    },
  };
  const tabButton = (id: string, label: string, mark: ReactNode) => (
    <button key={id} type="button" role="tab" id={`${idPrefix}-tab-${id}`} data-picker-tab={id} aria-selected={id === tab && !searching} aria-controls={`${idPrefix}-list`}
      aria-label={label} title={label} tabIndex={id === tab ? 0 : -1} onClick={() => showTab(id)} {...drag(id)} className={cn(TAB, DROP_LINES)}>
      {mark}
    </button>
  );
  const sharedTabNames = new Set(tabs.tabs.map((one) => accountOf(one).provider).filter((provider, index, all) => all.indexOf(provider) !== index));
  const sharedNames = new Set(tabs.groups.map((one) => one.provider).filter((provider, index, all) => all.indexOf(provider) !== index));
  const starredRow = ({ instance, provider, row }: MenuStarredRow) => (
    <ModelRow key={row.star} instance={instance} row={row} logo={logoed ? provider : undefined}
      account={sharedNames.has(provider) ? tabs.groups.find((one) => one.instance === instance)?.label : undefined} waiting={props.waitingStarKey === row.star} onPick={props.onPick} onToggleStar={props.onToggleStar} />
  );
  const placeholder = tab === STARRED_TAB ? t("model.picker.searchStarred") : showsFirstTab ? t("model.picker.searchIn", { name: firstTab.label }) : group ? t("model.picker.searchIn", { name: group.provider }) : t("model.search");

  return (
    <div data-model-picker-face className="flex min-h-0 flex-1 flex-col text-[13px] leading-[18px] text-ink touch:text-[14px] touch:leading-5">
      <div role="tablist" aria-label={t("model.picker.tabs")} onKeyDown={onTabKey} className="flex h-10 shrink-0 items-center gap-0.5 px-1.5 pt-1.5 touch:h-[46px]">
        {tabButton(STARRED_TAB, t("model.picker.starred"), <Star size={16} fill={tab === STARRED_TAB && !searching ? "currentColor" : "none"} aria-hidden="true" />)}
        <div ref={tabStrip} role="presentation" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          {firstTab && tabButton(firstTab.id, firstTab.label, firstTab.mark)}
          {tabs.tabs.map((one) => {
            const shown = accountOf(one);
            return tabButton(one.id, sharedTabNames.has(shown.provider) ? shown.label : shown.provider, <InstanceProviderMark instance={shown.instance} size={16} />);
          })}
        </div>
        {props.onMore && (
          <button type="button" data-picker-more="" aria-label={t("model.picker.connectTab")} title={t("model.picker.connectTab")} onClick={props.onMore} className={TAB}>
            <Plus size={16} aria-hidden="true" />
          </button>
        )}
        {canReorder && <span id={`${idPrefix}-ai-order`} role="status" className="sr-only" />}
      </div>

      <div data-picker-search className="group/search flex h-9 shrink-0 items-center gap-2 pe-2 ps-3.5 touch:h-10">
        <Search size={16} strokeWidth={MENU_STROKE} className="shrink-0 text-ink-tertiary group-focus-within/search:text-ink-secondary" aria-hidden="true" />
        <input
          data-menu-search
          value={query}
          onChange={(event) => props.onQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={t("model.search")}
          className="min-w-0 flex-1 self-stretch bg-transparent text-ink outline-none placeholder:text-ink-tertiary"
        />
        {query && (
          <button type="button" aria-label={t("model.simple.clearSearch")} onClick={() => props.onQuery("")}
            className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink">
            <X size={14} strokeWidth={MENU_STROKE} aria-hidden="true" />
          </button>
        )}
        {!query && group?.readsSignedOut && props.onSetUp && (
          <button type="button" data-picker-sign-in={group.instance.instanceId} title={t("model.picker.signInHint", { name: group.provider })} onClick={() => props.onSetUp!(group.instance)}
            className="flex h-6 shrink-0 items-center rounded-full px-2 text-[12px] leading-4 text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink">
            {t("model.picker.signIn")}
          </button>
        )}
        {tabs.hits && <span role="status" className="sr-only">{t("model.results", { count: hitCount })}</span>}
      </div>

      {!tabs.hits && !accountsOpen && props.ownRows && props.ownRows.length > 0 && (
        <div data-picker-own-rows className="flex shrink-0 flex-col gap-0.5 px-1.5 pb-0.5">
          {props.ownRows.map((own) => (
            <button key={own.id} type="button" data-menu-row data-picker-own-row={own.id} aria-pressed={own.picked} tabIndex={-1} title={own.title} onClick={own.onPick}
              className={cn(SIMPLE_MENU_ROW, PICKED_ROW, "min-h-8")}>
              <Gutter>{own.avatar && props.bot && <BotAvatar bot={props.bot} size={16} state="happy" animated={false} label="" />}</Gutter>
              <RowLines label={own.label}>
                {own.meta && <span className={cn(SIMPLE_MENU_META, "whitespace-normal")}>{own.meta}</span>}
              </RowLines>
              {own.picked && <Check size={14} className="shrink-0 text-accent-text" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}

      <div ref={list} id={`${idPrefix}-list`} role="tabpanel" aria-labelledby={searching ? undefined : `${idPrefix}-tab-${tab}`} data-picker-list data-more-below={moreBelow || undefined} onScroll={measure}
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pb-1.5 data-more-below:[mask-image:linear-gradient(#000_calc(100%-30px),transparent)]">
        {tabs.hits ? (hitCount > 0 ? <>{firstTab && firstTab.hits > 0 && firstTab.list}{tabs.hits.map(starredRow)}</> : (
          <Quiet title={t("model.picker.noMatch", { query: tabs.query })}
            body={tabs.tabs.length === 1 ? t("model.picker.searchedOne", { name: accountOf(tabs.tabs[0]!).provider }) : tabs.tabs.length > 1 ? t("model.picker.searchedAll", { count: tabs.tabs.length }) : undefined} />
        )) : accountsOpen && ai && group ? (
          <>
            <div className={MENU_LABEL}>{t("model.account")}</div>
            {ai.accounts.map((account) => (
              <button key={account.instance.instanceId} type="button" data-menu-row data-picker-account={account.instance.instanceId} tabIndex={-1} aria-pressed={account === group}
                onClick={() => {
                  setShownAccount((shown) => ({ ...shown, [ai.id]: account.instance.instanceId }));
                  setAccountsOpen(false);
                }}
                className={cn(MENU_ROW, PICKED_ROW)}>
                <Gutter><InstanceProviderMark instance={account.instance} size={14} subtle /></Gutter>
                <span className="min-w-0 flex-1 truncate">{account.account ?? account.instance.displayName}</span>
                {account === group && <Check size={14} className="shrink-0 text-accent-text" aria-hidden="true" />}
              </button>
            ))}
            {props.onDisconnect && (
              <button type="button" data-menu-row data-picker-disconnect={group.instance.instanceId} tabIndex={-1}
                onClick={() => props.onDisconnect!(group.instance, group.provider)} className={cn(MENU_ROW, "mt-1")}>
                <Gutter><Link2Off size={16} strokeWidth={MENU_STROKE} className={MENU_ICON} aria-hidden="true" /></Gutter>
                <span className="min-w-0 flex-1 truncate">{t("model.picker.disconnect", { name: group.account ?? group.provider })}</span>
              </button>
            )}
          </>
        ) : showsFirstTab ? firstTab.list : (
          <>
            {group && heading && (
              <>
                <div className={MENU_LABEL}>
                  <span className={cn("min-w-0 truncate", heading.beside && "flex-1")}>{group.label}</span>
                  {heading.beside && <span className="shrink-0 font-normal">{heading.beside}</span>}
                </div>
                {heading.note && <p className={cn(MENU_NOTE, "pt-0")}>{heading.note}</p>}
              </>
            )}
            {group ? <AiList group={group} props={props} /> : (
              <>
                {tabs.starred.map(starredRow)}
                {tabs.recent.length > 0 && <div className={MENU_LABEL}>{t("model.picker.recent")}</div>}
                {tabs.recent.map(starredRow)}
                {tabs.starred.length === 0 && tabs.recent.length === 0 && (
                  tabs.empty === "loading" ? (
                    <div role="status" className={cn(MENU_LINE, "text-ink-tertiary")}>
                      <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
                      <span className="min-w-0 flex-1 truncate">{t("model.simple.lookingModels")}</span>
                    </div>
                  ) : <p className={cn(MENU_NOTE, "py-2")}>{tabs.empty === "none" ? t("model.noProviders") : t("model.picker.starredEmpty")}</p>
                )}
              </>
            )}
          </>
        )}
      </div>

      {(props.thinking || props.scope || (ai && ai.accounts.length > 1)) && (
        <>
          <div role="separator" className="mx-2 mb-1 h-[0.5px] shrink-0 bg-ink/[0.12]" />
          <div data-picker-foot className="flex shrink-0 flex-col gap-0.5 px-1.5 pb-2">
            {ai && group && ai.accounts.length > 1 && (
              <button ref={accountRow} type="button" data-picker-account-row aria-expanded={accountsOpen} onClick={() => setAccountsOpen((open) => !open)}
                className="flex h-[30px] items-center gap-2 rounded-[10px] pe-1 ps-2 text-start hover:bg-ink/[0.06] touch:h-10">
                <span className="min-w-0 flex-1 truncate">{t("model.account")}</span>
                <span className="max-w-[150px] truncate text-ink-tertiary">{group.account ?? group.instance.displayName}</span>
                <span className="flex w-6 justify-center"><Forward /></span>
              </button>
            )}
            {props.scope && <Scope scope={props.scope} labelId={`${idPrefix}-scope`} />}
            {props.thinking && <PickerThinkingPart thinking={props.thinking} fast={props.fast} />}
          </div>
        </>
      )}
    </div>
  );
}
