import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { BotAvatar } from "@/components/atoms/Avatar";
import { BareField } from "@/components/atoms/BareField";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { TabPanel, Tabs } from "@/components/atoms/Tabs";
import { TextButton } from "@/components/atoms/TextButton";
import { InDrawer } from "@/components/molecules/Window";
import { Search, X } from "@/icons";
import { cn } from "@/lib/cn";
import { modelsAwaitEngine } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import { STARRED_TAB, type ModelPickerTabs, type PickerAiTab } from "@/lib/model-picker-tabs";
import type { MenuGroup, MenuStarredRow } from "@/lib/simple-model-menu";
import type { Bot, InstanceInfo } from "@/state/store";
import { AccountList, AiList } from "./AiList";
import { Forward, Gutter, ModelRow, PickedTick, RowLines, StillLooking } from "./ModelRow";
import { MENU_LABEL, MENU_NOTE, MENU_ROWS, MENU_STROKE, PICKED_ROW, SIMPLE_MENU_META, SIMPLE_MENU_ROW } from "./picker-look";
import { PickerTabStrip } from "./PickerTabStrip";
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

const HITS = "hits";

function Scope({ scope }: { scope: NonNullable<ModelPickerFaceProps["scope"]> }) {
  const choices: Array<{ value: PickerScope; label: string; hint: string }> = [
    { value: "bot", label: t("model.picker.thisBot"), hint: t("model.picker.thisBotHint") },
    { value: "all", label: t("model.picker.allBots"), hint: t("model.picker.allBotsHint") },
  ];
  return (
    <div data-picker-scope="" className="flex h-[30px] items-center gap-2 pe-1 ps-2 touch:h-10 drawer:h-13 drawer:bg-menu drawer:px-4">
      <span aria-hidden="true" className="min-w-0 flex-1 truncate">{t("model.picker.useFor")}</span>
      <SegmentedControl label={t("model.picker.useFor")} value={scope.value} onValueChange={scope.onChange} options={choices} />
    </div>
  );
}

export function ModelPickerFace(props: ModelPickerFaceProps) {
  const { tabs, firstTab, query } = props;
  const isInDrawer = use(InDrawer);
  const [chosenTab, setChosenTab] = useState(firstTab?.opensHere ? firstTab.id : tabs.picked);
  const accountRow = useRef<HTMLButtonElement>(null);
  const [shownAccount, setShownAccount] = useState<Readonly<Record<string, string>>>({});
  const [accountsOpen, setAccountsOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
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
  const shown = searching ? HITS : tab;
  const hasFoot = Boolean(props.thinking || props.scope || (ai && ai.accounts.length > 1));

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
  const lookedIn = useRef<string | null>(null);
  useEffect(() => {
    if (!shownInstance || lookedIn.current === shownInstance.instanceId) return;
    lookedIn.current = shownInstance.instanceId;
    onShowAi?.(shownInstance);
  }, [shownInstance, onShowAi]);
  const askedForModels = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (group?.body.kind !== "empty" || !modelsAwaitEngine(group.instance) || askedForModels.current === group.instance.instanceId) return;
    if (tabs.busy && !group.body.loading) return;
    askedForModels.current = group.instance.instanceId;
    if (!group.body.loading) props.onCheckAgain(group.instance);
  });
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
  const sharedNames = new Set(tabs.groups.map((one) => one.provider).filter((provider, index, all) => all.indexOf(provider) !== index));
  const starredRow = ({ instance, provider, row }: MenuStarredRow) => (
    <ModelRow key={row.star} instance={instance} row={row} logo={logoed ? provider : undefined}
      account={sharedNames.has(provider) ? tabs.groups.find((one) => one.instance === instance)?.label : undefined} waiting={props.waitingStarKey === row.star} onPick={props.onPick} onToggleStar={props.onToggleStar} />
  );
  const placeholder = tab === STARRED_TAB ? t("model.picker.searchStarred") : showsFirstTab ? t("model.picker.searchIn", { name: firstTab.label }) : group ? t("model.picker.searchIn", { name: group.provider }) : t("model.search");

  return (
    <Tabs value={shown} onValueChange={showTab} data-model-picker-face="" className="flex min-h-0 flex-1 flex-col text-[13px] leading-[18px] text-ink touch:text-[14px] touch:leading-5 drawer:text-[16px] drawer:leading-[22px]">
      <PickerTabStrip tabs={tabs.tabs} firstTab={firstTab} shown={shown} accountOf={accountOf} onReorder={props.onReorder} onMore={props.onMore} onPress={() => setAccountsOpen(false)} />

      <div data-picker-search className="group/search flex h-9 shrink-0 items-center gap-2 pe-2 ps-3.5 touch:h-10 drawer:mx-4 drawer:mb-3 drawer:h-12 drawer:rounded-[12px] drawer:bg-field drawer:px-4">
        <Search size={16} strokeWidth={MENU_STROKE} className="shrink-0 text-ink-tertiary group-focus-within/search:text-ink-secondary" aria-hidden="true" />
        <BareField
          data-menu-search
          value={query}
          onValueChange={props.onQuery}
          placeholder={placeholder}
          aria-label={t("model.search")}
          className="flex-1 self-stretch"
        />
        {query && (
          <IconButton size="tight" label={t("model.simple.clearSearch")} onClick={() => props.onQuery("")}>
            <X size={14} strokeWidth={MENU_STROKE} aria-hidden="true" />
          </IconButton>
        )}
        {!query && group?.readsSignedOut && props.onSetUp && (
          <TextButton size="small" data-picker-sign-in={group.instance.instanceId} title={t("model.picker.signInHint", { name: group.provider })} onClick={() => props.onSetUp!(group.instance)}>
            {t("model.picker.signIn")}
          </TextButton>
        )}
        {tabs.hits && <span role="status" className="sr-only">{t("model.results", { count: hitCount })}</span>}
      </div>

      {!tabs.hits && !accountsOpen && props.ownRows && props.ownRows.length > 0 && (
        <div data-picker-own-rows className={cn(MENU_ROWS, "px-1.5 pb-0.5 drawer:mx-4 drawer:mb-3 drawer:p-0")}>
          {props.ownRows.map((own) => (
            <Pressable key={own.id} data-menu-row data-picker-own-row={own.id} aria-pressed={own.picked} tabIndex={-1} title={own.title} onClick={own.onPick} className={cn(SIMPLE_MENU_ROW, PICKED_ROW, "min-h-8")}>
              <Gutter>{own.avatar && props.bot && <BotAvatar bot={props.bot} size={isInDrawer ? 20 : 16} state="happy" animated={false} label="" />}</Gutter>
              <RowLines label={own.label}>
                {own.meta && <span className={cn(SIMPLE_MENU_META, "whitespace-normal text-pretty")}>{own.meta}</span>}
              </RowLines>
              {own.picked && <PickedTick />}
            </Pressable>
          ))}
        </div>
      )}

      <TabPanel value={shown} tabIndex={-1} className="flex min-h-0 flex-1 flex-col">
        <div ref={list} data-picker-list="" data-more-below={moreBelow || undefined} onScroll={measure}
          className={cn("flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pb-1.5 drawer:px-4", "data-more-below:[mask-image:linear-gradient(#000_calc(100%-30px),transparent)]", hasFoot ? "drawer:pb-3" : "drawer:pb-(--window-end) drawer:data-more-below:[mask-image:none]")}>
          {tabs.hits ? (hitCount > 0 ? <>{firstTab && firstTab.hits > 0 && firstTab.list}<div className={MENU_ROWS}>{tabs.hits.map(starredRow)}</div></> : (
            <div className="flex flex-col gap-2.5 px-2 py-2.5 drawer:px-4">
              <span className="text-ink">{t("model.picker.noMatch", { query: tabs.query })}</span>
              {tabs.tabs.length > 0 && <span className="text-[12px] leading-4 text-ink-tertiary drawer:text-body">{tabs.tabs.length === 1 ? t("model.picker.searchedOne", { name: accountOf(tabs.tabs[0]!).provider }) : t("model.picker.searchedAll", { count: tabs.tabs.length })}</span>}
            </div>
          )) : accountsOpen && ai && group ? (
            <AccountList ai={ai} shown={group} iconSize={isInDrawer ? 20 : 14} onDisconnect={props.onDisconnect}
              onShow={(instanceId) => {
                setShownAccount((shownNow) => ({ ...shownNow, [ai.id]: instanceId }));
                setAccountsOpen(false);
              }} />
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
              {group ? <AiList group={group} busy={tabs.busy} waitingStarKey={props.waitingStarKey} onPick={props.onPick} onToggleStar={props.onToggleStar} onCheckAgain={props.onCheckAgain} onSetUp={props.onSetUp} /> : (
                <>
                  {tabs.starred.length > 0 && <div className={MENU_ROWS}>{tabs.starred.map(starredRow)}</div>}
                  {tabs.recent.length > 0 && <div className={MENU_LABEL}>{t("model.picker.recent")}</div>}
                  {tabs.recent.length > 0 && <div className={MENU_ROWS}>{tabs.recent.map(starredRow)}</div>}
                  {tabs.starred.length === 0 && tabs.recent.length === 0 && (
                    tabs.empty === "loading" ? (
                      <StillLooking>{t("model.simple.lookingModels")}</StillLooking>
                    ) : <p className={cn(MENU_NOTE, "py-2")}>{tabs.empty === "none" ? t("model.noProviders") : t("model.picker.starredEmpty")}</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </TabPanel>

      {hasFoot && (
        <>
          <div role="separator" className="mx-2 mb-1 h-[0.5px] shrink-0 bg-ink/[0.12] drawer:hidden" />
          <div data-picker-foot className={cn(MENU_ROWS, "px-1.5 pb-2 drawer:mx-4 drawer:mb-(--window-end) drawer:p-0 over-keyboard:hidden")}>
            {ai && group && ai.accounts.length > 1 && (
              <Pressable ref={accountRow} data-picker-account-row aria-expanded={accountsOpen} onClick={() => setAccountsOpen((open) => !open)} className="flex h-[30px] items-center gap-2 rounded-square pe-1 ps-2 text-start hover:bg-ink/[0.06] touch:h-10 drawer:h-13 drawer:rounded-none drawer:bg-menu drawer:px-4">
                <span className="min-w-0 flex-1 truncate">{t("model.account")}</span>
                <span className="max-w-[150px] truncate text-ink-tertiary drawer:max-w-[55%] drawer:text-lead drawer:text-ink-secondary">{group.account ?? group.instance.displayName}</span>
                <span className="flex w-6 justify-center drawer:w-auto"><Forward /></span>
              </Pressable>
            )}
            {props.scope && <Scope scope={props.scope} />}
            {props.thinking && <PickerThinkingPart thinking={props.thinking} fast={props.fast} />}
          </div>
        </>
      )}
    </Tabs>
  );
}
