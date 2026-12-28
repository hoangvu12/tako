import { useId, useRef, useState } from "react";

import type { PartsServiceId, Thinks, ThinksOffer, ThinksPick } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceModels } from "../../../../../../../packages/shared/voice-services";
import { Check, Loader2, Zap } from "@/icons";
import { useAiOrder } from "@/lib/ai-order";
import { cn } from "@/lib/cn";
import { configuredModelInstances, signInRefusedHere } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import { modelSelectionForPick, withTypedModels } from "@/lib/model-choices";
import { nudgeModelLists } from "@/lib/model-lists-fresh";
import { modelPickerTabs, type ModelPickerTabs } from "@/lib/model-picker-tabs";
import { modelsPageHere, openSettings } from "@/lib/open-settings";
import { useRecentModels } from "@/lib/recent-models";
import { variantSuffix, type MenuGroup, type MenuStarredRow } from "@/lib/simple-model-menu";
import { useStarredModels } from "@/lib/starred-models";
import { phoneApp } from "@/lib/store-app";
import { SheetPush } from "@/mobile/SheetPush";
import { useOfferedParts } from "@/state/server-data/voice";
import { useStore, type InstanceInfo } from "@/state/store";
import { Icon } from "@/components/atoms/icons/Icon";
import { MENU_GUTTER, MENU_LABEL, MENU_NOTE, SIMPLE_MENU_ROW } from "@/components/molecules/menu-recipe";
import { effortLevelsFor, variantChoices } from "@/components/organisms/model-picker/model-picker-reasoning";
import { ModelPickerFace } from "@/components/organisms/model-picker/ModelPickerFace";
import { PickerPopover, usePickerKeys } from "@/components/organisms/model-picker/PickerPopover";
import { effortLabel, type PickerFast, type PickerThinking } from "@/components/organisms/model-picker/PickerThinking";
import { useCloseWhenOff } from "@/components/organisms/app-frame/OfflineDevice";
import { InstanceProviderMark, ProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { ServiceLogo } from "@/components/organisms/voice/choose/ServiceLogo";
import { Warning } from "@/components/organisms/voice/choose/ModelRow";
import { serviceName, useModels, useModelsReadAgain } from "@/components/organisms/voice/choose/services";

const NOTHING_PICKED = { instanceId: "", model: "" };
const NOTHING_PROBED: ReadonlySet<string> = new Set();
const NOTHING_OFFERED: readonly ThinksOffer[] = [];
const ROOM_FOR_A_FEW_MODELS = 280;

type Listed = Extract<VoiceModels, { models: unknown }>;
interface ItsOwnModels { service: PartsServiceId; list: Listed }

function onlyWhatCallsCanUse(tabs: ModelPickerTabs, isOnCalls: (instance: InstanceInfo) => boolean): ModelPickerTabs {
  const pickable = (rows: MenuStarredRow[]) => rows.filter(({ instance }) => isOnCalls(instance));
  const listed = (group: MenuGroup): MenuGroup => isOnCalls(group.instance) ? group : { ...group, readsSignedOut: false, ...(group.body.kind === "models" ? { body: { ...group.body, rows: [] } } : {}) };
  return {
    ...tabs, starred: pickable(tabs.starred), recent: pickable(tabs.recent), hits: tabs.hits && pickable(tabs.hits), groups: tabs.groups.map(listed),
    tabs: tabs.tabs.map((tab) => ({ ...tab, accounts: tab.accounts.map(listed) })),
  };
}

interface Props {
  thinks: Thinks;
  answersUnpicked?: ThinksPick;
  pickHere?: ThinksPick;
  isBeingTried?: boolean;
  name: string | undefined;
  label: string;
  itsOwnModels: PartsServiceId | null;
  leavesWithAnotherAi?: string;
  onPick: (thinks: Thinks) => void;
}

function ItsOwnModelRows({ own: { service, list }, models, thinks, onPick }: { own: ItsOwnModels; models: Listed["models"]; thinks: Thinks; onPick: (thinks: Thinks) => void }) {
  const labelId = useId();
  const [reading, setReading] = useState(false);
  const readModelsAgain = useModelsReadAgain(service, "answering");
  const saved = thinks.by === "service" ? thinks.model : undefined;
  const isListed = list.models.some(({ id }) => id === saved);
  const noLongerOffered = saved && saved !== list.recommended && (list.trouble ? list.dropped === true && saved === list.picked : !isListed) ? saved : null;
  const answers = thinks.by === "service" ? (noLongerOffered ? list.recommended : saved ?? list.recommended) : null;
  const readAgain = async () => {
    setReading(true);
    await readModelsAgain();
    setReading(false);
  };
  return (
    <div role="group" aria-labelledby={labelId} data-thinks-own-models={service} className="flex flex-col gap-0.5">
      <div id={labelId} className={MENU_LABEL}>
        <span className={MENU_GUTTER}><ServiceLogo id={service} size={14} /></span>
        <span className="min-w-0 flex-1 truncate">{t("voice.parts.fromService", { service: serviceName(service) })}</span>
        <span className="shrink-0 font-normal">{t("voice.parts.onlyOwnCalls")}</span>
      </div>
      {noLongerOffered && <p className={cn(MENU_NOTE, "pl-8 pt-0")}><Warning>{t("voice.models.droppedCalls", { model: noLongerOffered })}</Warning></p>}
      {list.trouble && (
        <p className={cn(MENU_NOTE, "flex items-start gap-2 pl-8 pt-0")}>
          <span className="min-w-0 flex-1"><Warning>{t("voice.models.unreadCalls")}</Warning></span>
          <button type="button" data-thinks-own-models-again="" disabled={reading} aria-busy={reading || undefined} className="shrink-0 rounded text-[13px] leading-[18px] text-accent-text hover:underline disabled:opacity-50" onClick={() => void readAgain()}>
            {t("common.tryAgain")}
          </button>
        </p>
      )}
      {models.filter(({ id }) => id !== noLongerOffered).map(({ id, name }) => (
        <button key={id} type="button" data-menu-row="" data-thinks-own-model={id} aria-pressed={id === answers} tabIndex={-1} className={cn(SIMPLE_MENU_ROW, "min-h-8 aria-pressed:bg-ink/[0.06]")}
          onClick={() => onPick({ by: "service", service, ...(id === list.recommended ? {} : { model: id }) })}>
          <span className={MENU_GUTTER} />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {id === list.recommended && <span className="shrink-0 text-[12px] leading-4 text-ink-tertiary">{t("voice.models.recommended")}</span>}
          {id === answers && <Check size={14} className="shrink-0 text-accent-text" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

function WithItsOwnModels({ service, ...props }: Props & { service: PartsServiceId }) {
  const list = useModels(service, "answering");
  return <Picker {...props} own={list && !("setInAgent" in list) ? { service, list } : null} />;
}

export function ThinksPicker(props: Props) {
  return props.itsOwnModels ? <WithItsOwnModels {...props} service={props.itsOwnModels} /> : <Picker {...props} own={null} />;
}

function Picker({ thinks, answersUnpicked, pickHere, isBeingTried, name, label, own, leavesWithAnotherAi, onPick }: Props & { own: ItsOwnModels | null }) {
  const { state, dispatch, refreshInstances, refreshModels } = useStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = useState<string | null>(null);
  const offers = useOfferedParts().value?.thinks ?? NOTHING_OFFERED;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const phone = phoneApp();
  const { starred, toggle: toggleStar } = useStarredModels();
  const recent = useRecentModels();
  const aiOrder = useAiOrder();

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };
  useCloseWhenOff(open, close);
  const onSheetKey = usePickerKeys({ query, onQuery: setQuery, close: () => close(true) });
  const openMenu = () => {
    setQuery("");
    setOpen(true);
    setLoading(true);
    nudgeModelLists();
    void refreshInstances().catch(() => {}).finally(() => setLoading(false));
  };
  const signIn = modelsPageHere() ? () => {
    close(false);
    dispatch(openSettings("models"));
  } : undefined;

  const saved = thinks.by === "tako" ? thinks.pick ?? answersUnpicked : undefined;
  const picked = thinks.by === "tako" ? pickHere ?? saved : undefined;
  const selection = picked ?? NOTHING_PICKED;
  const offered = state.instances.filter((instance) => instance.instanceId === selection.instanceId || !signInRefusedHere(instance));
  const instances = withTypedModels(offered, selection, query);
  const answering = instances.find((instance) => instance.instanceId === selection.instanceId);
  const isOnCalls = ({ instanceId }: InstanceInfo) => !offers.find((one) => one.instanceId === instanceId)?.notOnCalls;
  const tabs = onlyWhatCallsCanUse(modelPickerTabs({
    instances, listed: configuredModelInstances(instances, selection.instanceId), selection, query, probing: NOTHING_PROBED, loading, refreshing, refreshFailed, starred, recent, order: aiOrder.order,
  }), isOnCalls);
  const ownModels = own ? own.list.models.filter((model) => model.name.toLowerCase().includes(tabs.query.toLowerCase())) : [];

  const pick = (next: Thinks) => {
    onPick(next);
    close(!phone);
  };
  const pickModel = (instance: InstanceInfo, model: string, variant?: string) => {
    pick({ by: "tako", pick: { ...modelSelectionForPick(selection, instance, model), engine: instance.driverKind, ...(variant === undefined ? {} : { variant }) } });
  };
  const change = (part: Pick<ThinksPick, "effort" | "variant" | "fastMode">) => {
    const next = { ...saved!, ...part };
    for (const key of ["effort", "variant", "fastMode"] as const) if (next[key] === undefined) delete next[key];
    onPick({ by: "tako", pick: next });
  };

  const model = answering?.models.options.find((option) => option.id === picked?.model);
  const levels = picked ? effortLevelsFor(answering, picked.model) ?? [] : [];
  const variants = picked ? variantChoices(state, picked, undefined) : null;
  const thinking: PickerThinking = variants ? { kind: "variants", options: variants.options, current: picked?.variant, onPick: (variant) => change({ effort: undefined, variant }) }
    : levels.length > 0 ? { kind: "levels", levels, current: picked?.effort && levels.includes(picked.effort) ? picked.effort : undefined, onPick: (effort) => change({ variant: undefined, effort }) }
      : { kind: "none" };
  const fast: PickerFast | undefined = model?.fastMode && {
    on: picked?.fastMode === true, ...(model.fastModeCost ? { cost: model.fastModeCost } : {}), onToggle: () => change({ fastMode: picked?.fastMode ? undefined : true }),
  };

  const variantName = variants?.options.find((option) => option.id === picked?.variant)?.label;
  const level = variantName ? ` · ${variantName}` : picked?.effort && levels.includes(picked.effort) ? ` · ${effortLabel(picked.effort)}` : picked ? variantSuffix(answering, picked.model, picked.variant) : "";
  const ownModel = thinks.by === "service" ? own?.list.models.find((one) => one.id === (thinks.model ?? own.list.recommended))?.name : undefined;
  const shown = `${name ?? ownModel ?? model?.label ?? t("model.choose")}${level}`;

  const mark = thinks.by === "service" ? <ServiceLogo id={thinks.service} size={14} /> : answering ? <InstanceProviderMark instance={answering} size={14} /> : picked && <ProviderMark driverKind={picked.engine} size={14} />;

  const content = (
    <ModelPickerFace
      key={own?.service}
      tabs={tabs}
      firstTab={own ? {
        id: `service:${own.service}`, label: serviceName(own.service), mark: <ServiceLogo id={own.service} size={16} />, opensHere: thinks.by === "service",
        list: <ItsOwnModelRows own={own} models={ownModels} thinks={thinks} onPick={pick} />, hits: tabs.query ? ownModels.length : 0,
      } : undefined}
      query={query}
      aiHeading={(group) => {
        const isAble = isOnCalls(group.instance);
        return isAble && !leavesWithAnotherAi ? undefined : { ...(isAble ? {} : { note: t("voice.presets.notOnCalls") }), ...(leavesWithAnotherAi ? { beside: leavesWithAnotherAi } : {}) };
      }}
      thinking={picked ? thinking : undefined}
      fast={fast}
      idPrefix={menuId}
      onQuery={setQuery}
      onPick={pickModel}
      onToggleStar={toggleStar}
      onReorder={aiOrder.reorder}
      onSetUp={signIn}
      onCheckAgain={(instance) => {
        if (refreshing) return;
        setRefreshing(instance.instanceId);
        setRefreshFailed(null);
        void refreshModels(instance.instanceId).catch(() => setRefreshFailed(instance.instanceId)).finally(() => setRefreshing(null));
      }}
      onMore={signIn}
    />
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-voice-thinks-picker=""
        aria-label={`${label}: ${shown}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-owns={open ? menuId : undefined}
        aria-busy={isBeingTried || undefined}
        onClick={() => (open ? close(false) : !isBeingTried && openMenu())}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            close(false);
          } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open && !isBeingTried) {
            event.preventDefault();
            openMenu();
          }
        }}
        className={cn(
          "group inline-flex h-7 min-w-0 max-w-[240px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 pl-3 pr-2 text-[13px] leading-[18px] tracking-[-0.08px] text-ink",
          "[transition:color_100ms_ease,background-color_100ms_ease] hover:bg-ink/[0.09] aria-expanded:bg-ink/[0.09]",
          "outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
        )}
      >
        {mark && <span className="flex size-4 shrink-0 items-center justify-center">{mark}</span>}
        <span data-voice-part-value="" title={shown} className="min-w-0 flex-1 truncate text-start">{shown}</span>
        {fast?.on && <Zap size={12} fill="currentColor" aria-label={t("model.picker.fastMode")} className="shrink-0 text-accent-text" />}
        {isBeingTried ? <Loader2 size={10} className="shrink-0 animate-spin text-ink/[0.66] motion-reduce:animate-none" aria-hidden="true" />
          : <Icon name="chevron-down" size={10} className="shrink-0 text-ink/[0.66] transition-[rotate] duration-150 ease-out group-aria-expanded:rotate-180 group-aria-expanded:text-ink motion-reduce:transition-none" />}
      </button>
      {phone ? (
        <SheetPush open={open} onClose={() => close(false)} title={label} flush>
          <div data-model-picker-content="" data-presented="" onKeyDown={onSheetKey} className="flex min-h-0 flex-1 flex-col">{content}</div>
        </SheetPush>
      ) : (
        <PickerPopover open={open} anchor={triggerRef} opensBelowFrom={ROOM_FOR_A_FEW_MODELS} menuRef={menuRef} id={menuId} label={t("model.choose")} query={query} onQuery={setQuery} onClose={close}>
          {content}
        </PickerPopover>
      )}
    </>
  );
}
