import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, X, Zap } from "@/icons";
import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import { levelForEveryBot, switchEveryBot, type BotSave, type DeviceModels, type ModelPick, type SaveAnswer } from "@/lib/model-for-all";
import { useDeviceApi } from "@/lib/other-device";
import { nudgeModelLists } from "@/lib/model-lists-fresh";
import { useAiAppsOfAnyComputer } from "@/state/server-data/far-computer";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import type { EffortLevel } from "../../../../../../packages/shared/wire";
import type { ModelVariantOption } from "../../../../../../packages/shared/runtime-events";
import { configuredModelInstances, isCustomOnly, modelsAwaitEngine, signInRefusedHere } from "@/lib/engine-rail";
import { isAutoFreeModel, isFreeModel, modelName, connectCardOf, unansweredReason, variantSuffix } from "@/lib/simple-model-menu";
import { modelPickerTabs } from "@/lib/model-picker-tabs";
import { modelSelectionForPick, withTypedModels } from "@/lib/model-choices";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { ELEVATED_FLOAT } from "@/components/atoms/elevated";
import { keepsItsOwnLogin, needsCli, needsSignIn } from "@/lib/engine-needs";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { offersLocalModels, probeLocalModels } from "@/components/organisms/engines/local-model-probe";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { useCloseWhenOff } from "@/components/organisms/app-frame/OfflineDevice";
import { StoreRefContext } from "@/state/store-ref-context";
import { cn } from "@/lib/cn";
import { phoneApp } from "@/lib/store-app";
import { ModelPickerFace, type PickerScope } from "./ModelPickerFace";
import { PickerPopover, usePickerKeys } from "./PickerPopover";
import { effortLabel, type PickerFast, type PickerThinking } from "./PickerThinking";
import { aiTiles, type AiTileId } from "@/components/organisms/onboarding/funnel";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";
import { Toast } from "@/components/molecules/Toast";
import { starKey, useStarredModels } from "@/lib/starred-models";
import { useAiOrder } from "@/lib/ai-order";
import { noteRecentModels, useRecentModels } from "@/lib/recent-models";
import { friendlyError } from "@/lib/plain-error";
import { effortLevelsFor, variantChoices } from "./model-picker-reasoning";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";

import { t } from "@/lib/i18n";
import { threadsOnOwnModel } from "../../../../../../packages/shared/thread-model";
import { ThreadModelsLine } from "./ThreadModelsLine";
import { UsageBars } from "@/components/organisms/usage/EngineUsage";
import { answeringModel, backupLine, backupTitle, ownModel, useThreadBackup } from "@/lib/thread-backup";

function modelLabel(instance: InstanceInfo | undefined, model: string): string {
  return instance?.models.options.find((option) => option.id === model)?.label ?? model;
}

function modelProvider(instance: InstanceInfo | undefined, model: string): string | undefined {
  return instance?.models.options.find((option) => option.id === model)?.provider;
}

export const variantLabel = (option: ModelVariantOption, driverKind?: string): string =>
  option.id === "default" && driverKind === "opencodeGo" ? t("model.variant.openCodeDefault") : option.label;


export function ModelPicker({
  bot,
  threadId,
  className,
  contained = false,
  label,
  asRow,
  forThisOnly = false,
}: {
  bot: Bot;
  threadId?: string;
  className?: string;
  contained?: boolean;
  label?: ReactNode;
  asRow?: { className: string; present: (menu: { open: boolean; close: () => void; content: ReactNode }) => ReactNode };
  forThisOnly?: boolean;
}) {
  const { state, dispatch, refreshInstances, refreshModels: refreshInstanceModels } = useStore();
  const [open, setOpen] = useState(false);
  const working = Boolean(bot.busy);
  const [query, setQuery] = useState("");
  const [loadingInstances, setLoadingInstances] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [refreshFailedId, setRefreshFailedId] = useState<string | null>(null);
  const [probing, setProbing] = useState<ReadonlySet<string>>(() => new Set());
  const ownerOrAdmin = useOwnerOrAdmin();
  // A guest changes only their own conversation's model, never the shared bot's default; thread-only until authority loads.
  const mayChangeBot = ownerOrAdmin === true;
  const [scope, setScope] = useState<PickerScope>("bot");
  const request = useDeviceApi();
  const otherDevices = JSON.stringify(onlineDevicesBeside(bot, state.bots));
  const aiAppsOf = useAiAppsOfAnyComputer();
  const readModels = (device: string): Promise<DeviceModels> => aiAppsOf(device).catch(() => "unanswered" as const);
  useEffect(() => {
    if (scope !== "all") return;
    (JSON.parse(otherDevices) as string[]).forEach(readModels);
  }, [scope, otherDevices]);
  const [waitingStarKey, setWaitingStarKey] = useState<string | null>(null);
  useLayoutEffect(() => { if (waitingStarKey !== null) menuRef.current?.focus({ preventScroll: true }); }, [waitingStarKey]);
  const storeRef = useContext(StoreRefContext);
  const latestBots = useRef(() => state.bots);
  latestBots.current = () => storeRef?.state().bots ?? state.bots;
  const runForAll = useRef<AbortController | null>(null);
  useEffect(() => {
    if (bot.deviceOffline) runForAll.current?.abort();
    return () => runForAll.current?.abort();
  }, [bot.id, bot.deviceOffline]);
  const [handoff, setHandoff] = useState<{ tile: AiTileId; scope: PickerScope } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "done" | "error" } | null>(null);
  const [disconnecting, setDisconnecting] = useState<{ instance: InstanceInfo; provider: string; busy?: boolean } | null>(null);
  const [changedBotModel, setChangedBotModel] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const refreshingRef = useRef(false);
  const menuId = useId();
  const profile = state.bots.find((candidate) => candidate.id === bot.id) ?? bot;
  const selection = threadId ? answeringModel(profile, threadId, ownModel(profile, threadId).selection) : bot.modelSelection;
  useEffect(() => setRefreshFailedId(null), [state.instanceListsHeard]);
  const offered = state.instances.filter((instance) => instance.instanceId === selection.instanceId || !signInRefusedHere(instance));
  const instances = withTypedModels(offered, selection, query);
  const active = instances.find((instance) => instance.instanceId === selection.instanceId);
  const pickerInstances = configuredModelInstances(instances, selection.instanceId);
  const selectedVariantLabel = selection.variant === undefined ? undefined : variantLabel(
    active?.models.options.find((option) => option.id === selection.model)?.variants?.find((option) => option.id === selection.variant)
      ?? { id: selection.variant, label: selection.variant },
    active?.driverKind,
  );

  const refreshLocalInstances = useCallback(() => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setLoadingInstances(true);
    void refreshInstances({ cached: true })
      .finally(() => {
        refreshingRef.current = false;
        setLoadingInstances(false);
      });
  }, [refreshInstances]);

  const refreshModels = (instanceId: string | undefined) => {
    if (refreshingRef.current || !instanceId) return;
    refreshingRef.current = true;
    setRefreshingId(instanceId);
    setRefreshFailedId(null);
    void refreshInstances({ reportErrors: true, onlyEngine: instanceId })
      .then(() => refreshInstanceModels(instanceId))
      .catch(() => setRefreshFailedId(instanceId))
      .finally(() => {
        refreshingRef.current = false;
        setRefreshingId(null);
      });
  };

  useEffect(() => {
    if (!open) return;
    nudgeModelLists(request);
    const listsModels = Boolean(active?.snapshot.chatgptPlan || active?.models.options.some((option) => !option.custom)) || isCustomOnly(active);
    if (listsModels && !modelsAwaitEngine(active)) refreshLocalInstances();
    else refreshModels(active?.instanceId);
  }, [open, refreshLocalInstances]);

  useCloseWhenOff(open, close);
  function close(refocus: boolean) {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  }

  const lookForLocal = (instance: InstanceInfo) => {
    if (needsCli(instance) || probing.has(instance.instanceId)) return;
    setProbing((current) => new Set(current).add(instance.instanceId));
    void probeLocalModels(instance.instanceId, refreshInstanceModels).then(() => setProbing((current) => {
      const next = new Set(current);
      next.delete(instance.instanceId);
      return next;
    }));
  };
  const lookForLocalIn = (instance: InstanceInfo) => {
    if (offersLocalModels(instance, instance.models.options.filter((option) => option.custom).length)) lookForLocal(instance);
  };

  const canOpenDirectory = !phoneApp();
  const openModelSettings = () => {
    close(false);
    dispatch({ type: "toggleAppSettings", open: true, section: "engines" });
  };
  function openMenu() {
    setChangedBotModel(false);
    setQuery("");
    setScope("bot");
    setOpen(true);
  }

  const backup = useThreadBackup(profile, threadId);
  const follows = !threadId ? undefined : backup ? profile.tasks?.find((task) => task.threadId === threadId)?.followsBotModel : ownModel(profile, threadId).follows;
  const ownThread = follows === false;
  const offersScope = mayChangeBot && !ownThread && !forThisOnly;
  const updatesBotDefault = !threadId || (mayChangeBot && !ownThread);
  const unanswered = unansweredReason(instances, selection);
  const botModelInstance = state.instances.find((instance) => instance.instanceId === profile.modelSelection.instanceId);
  const botModelName = modelName(botModelInstance, profile.modelSelection.model, profile.modelSelection.variant);
  const botModelTitle = !botModelInstance ? profile.modelSelection.model : isAutoFreeModel(botModelInstance, profile.modelSelection.model) ? t("model.free.hint")
    : `${botModelInstance.displayName} · ${modelLabel(botModelInstance, profile.modelSelection.model)}${variantSuffix(botModelInstance, profile.modelSelection.model, profile.modelSelection.variant)}`;
  const ownModelThreads = threadsOnOwnModel(profile.modelSelection, profile.tasks ?? []).length;

  const pickBotModel = () => {
    if (follows !== false) {
      close(true);
      return;
    }
    close(true);
    dispatch({ type: "setModel", botId: bot.id, threadId: threadId ?? bot.threadId, updateBotDefault: false, selection: profile.modelSelection, ...(working ? { nextTurn: true } : {}) });
    if (working) setToast({ text: t("model.picker.nextMessage", { model: botModelName }), tone: "done" });
  };

  const saveAsBotModel = ({ bot: one, threadId: thread, selection: next }: BotSave) => new Promise<SaveAnswer>((onSettled) => {
    dispatch({ type: "setModel", botId: one.id, threadId: thread, updateBotDefault: true, selection: next, onSettled, ...(one.busy ? { nextTurn: true } : {}) });
  });

  const applyAll = async (picked: ModelPick, done: (outcome: PickOutcome) => void) => {
    const { instance, model, variant } = picked;
    const run = new AbortController();
    runForAll.current = run;
    setWaitingStarKey(starKey(instance.instanceId, model, variant));
    const outcome = await switchEveryBot(picked, {
      opened: { botId: bot.id, threadId: threadId ?? bot.threadId },
      bots: () => latestBots.current(),
      modelsOf: readModels,
      save: saveAsBotModel,
      saveForNewBots: (device, defaultModelSelection) => apiOf(device)("/api/config", { method: "PATCH", body: JSON.stringify({ defaultModelSelection }) })
        .then(() => ({ saved: true as const }), (error: unknown) => ({ saved: false as const, reason: friendlyError(error) })),
      closed: run.signal,
    });
    setWaitingStarKey(null);
    if (outcome.result === "stopped") {
      if (!outcome.text) return;
      setToast({ text: outcome.text, tone: "error" });
      return done("asked");
    }
    if (run.signal.aborted && !outcome.allSaved) dispatch({ type: "error", message: outcome.text });
    else setToast({ text: outcome.text, tone: outcome.anySaved ? "done" : "error" });
    if (!run.signal.aborted) done(outcome.anySaved ? "applied" : "asked");
  };

  const commit = (instance: InstanceInfo, model: string, variant: string | undefined, to: PickerScope, done: (outcome: PickOutcome) => void, toastText?: string) => {
    if (to === "all" && mayChangeBot) return void applyAll({ instance, model, variant, pickedFrom: { device: bot.device?.id ?? THIS_DEVICE, models: state.instances } }, done);
    const nextSelection = modelSelectionForPick(selection, instance, model);
    if (variant !== undefined) nextSelection.variant = variant;
    dispatch({ type: "setModel", botId: bot.id, threadId: threadId ?? bot.threadId, updateBotDefault: updatesBotDefault, selection: nextSelection, ...(working ? { nextTurn: true } : {}) });
    if (updatesBotDefault && threadId) setChangedBotModel(true);
    if (toastText) setToast({ text: toastText, tone: "done" });
    else if (working) setToast({ text: t("model.picker.nextMessage", { model: modelName(instance, model, variant) }), tone: "done" });
    done("applied");
  };

  const pick = (instance: InstanceInfo, model: string, variant?: string) => {
    const to = offersScope ? scope : "bot";
    const inUse = instance.instanceId === selection.instanceId && model === selection.model && (variant === undefined || variant === selection.variant);
    if (inUse && to === "bot") return close(true);
    const was = selection.instanceId ? [starKey(selection.instanceId, selection.model, selection.variant)] : [];
    commit(instance, model, variant, to, (outcome) => {
      if (outcome === "applied") noteRecentModels(...was, starKey(instance.instanceId, model, variant));
      close(outcome === "applied" && menuRef.current !== null);
    });
  };

  const connected = (tileId: AiTileId) => {
    const to = handoff?.scope ?? "bot";
    setHandoff(null);
    const tile = aiTiles(state.instances, engineReady).find((one) => one.id === tileId);
    const instance = tile?.candidates.find(engineReady);
    if (!tile || !instance) return;
    if (working) return setToast({ text: t("model.picker.connectedName", { name: tile.label }), tone: "done" });
    const options = instance.models.options;
    const model = (options.find((option) => option.id === instance.models.default) ?? options.find((option) => !option.custom) ?? options[0])?.id;
    if (!model) return setToast({ text: t("model.picker.connectedName", { name: tile.label }), tone: "done" });
    commit(instance, model, undefined, offersScope ? to : "bot", () => {}, t("model.picker.nowUses", { name: profile.name, model: modelName(instance, model) }));
  };

  const levels = effortLevelsFor(active, selection.model) ?? [];
  const savesLevelToBot = updatesBotDefault && !backup;
  const writeEffort = (effort: EffortLevel | undefined) => {
    const { effort: _effort, ...model } = selection;
    if (offersScope && scope === "all" && !backup) {
      const name = `${modelName(active, selection.model)} · ${effort ? effortLabel(effort) : t("model.effort.default")}`;
      void levelForEveryBot({ selection: effort ? { ...model, effort } : model, name, opened: { botId: bot.id, threadId: threadId ?? bot.threadId } }, latestBots.current(), saveAsBotModel)
        .then(({ text, anySaved }) => setToast({ text, tone: anySaved ? "done" : "error" }));
      return;
    }
    dispatch({ type: "setModel", botId: bot.id, threadId, ...(threadId && savesLevelToBot ? { updateBotDefault: true } : {}),
      selection: effort ? { ...model, effort } : model, ...(working && threadId ? { nextTurn: true } : {}) });
  };
  const pickVariant = (variant: string | undefined) => {
    const { effort: _effort, variant: _variant, ...model } = selection;
    dispatch({ type: "setModel", botId: bot.id, threadId, ...(threadId && savesLevelToBot ? { updateBotDefault: true } : {}),
      selection: { ...model, ...(variant !== undefined ? { variant } : {}) } });
  };
  const fastOption = forThisOnly ? undefined : active?.models.options.find((option) => option.id === selection.model && option.fastMode);
  const fast: PickerFast | undefined = fastOption && {
    on: selection.fastMode === true,
    ...(fastOption.fastModeCost ? { cost: fastOption.fastModeCost } : {}),
    notForAllBots: offersScope && scope === "all",
    onToggle: () => {
      const { fastMode, ...slow } = selection;
      dispatch({ type: "setModel", botId: bot.id, threadId, ...(threadId && savesLevelToBot ? { updateBotDefault: true } : {}),
        selection: fastMode ? slow : { ...slow, fastMode: true }, ...(working && threadId ? { nextTurn: true } : {}) });
    },
  };
  const fastBolt = fast?.on && <Zap data-model-fast="" size={12} fill="currentColor" aria-label={t("model.picker.fastMode")} className="ms-1 shrink-0 text-accent-text" />;
  const variants = variantChoices(state, selection, threadId ?? bot.threadId);
  const unlistedVariant = variants && selection.variant !== undefined && !variants.options.some((option) => option.id === selection.variant);
  const levelAppliesToNextMessage = !working || Boolean(threadId);
  const thinking: PickerThinking = variants ? {
      kind: "variants", current: selection.variant, locked: working, onPick: pickVariant,
      options: variants.options.map((option) => ({ id: option.id, label: variantLabel(option, variants.instance.driverKind) })),
      ...(unlistedVariant ? { unlisted: t(variants.reported ? "model.variant.unavailable" : "model.variant.unverified") } : {}),
    }
    : levels.length > 0 && levelAppliesToNextMessage
      ? { kind: "levels", levels, current: selection.effort && levels.includes(selection.effort) ? selection.effort : undefined, onPick: (effort) => writeEffort(effort) }
      : { kind: "none" };
  const listedVariant = selection.variant === undefined ? "" : variantSuffix(active, selection.model, selection.variant);
  const levelName = listedVariant ? undefined
    : selection.variant !== undefined ? selectedVariantLabel
      : selection.effort && levels.includes(selection.effort) ? effortLabel(selection.effort) : undefined;

  const onSheetKey = usePickerKeys({ query, onQuery: setQuery, close: () => close(true) });

  const currentOption = active?.models.options.find((option) => option.id === selection.model);
  const attention = !active ? undefined
    : needsCli(active) ? t("model.setupRequired")
      : needsSignIn(active) && !keepsItsOwnLogin(active) && !isCustomOnly(active) && !currentOption?.custom ? t("model.signInRequired") : currentOption?.orgBlocked ? t("model.orgBlocked") : undefined;
  const summary = active
    ? `${isAutoFreeModel(active, selection.model) ? modelName(active, selection.model)
      : `${active.displayName} · ${isFreeModel(active) ? modelName(active, selection.model) : modelLabel(active, selection.model)}`}${
        modelProvider(active, selection.model) ? ` · ${modelProvider(active, selection.model)}` : ""
      }${selectedVariantLabel ? ` · ${selectedVariantLabel}` : selection.effort && levels.includes(selection.effort)
        ? ` · ${t("model.simple.thinkingSummary", { level: effortLabel(selection.effort) })}` : ""}`
    : selection.model;
  const followLine = follows === true ? `\n${t("model.followsBot", { name: profile.name })}` : follows === false ? `\n${t("model.ownModel")}` : "";
  const attentionLine = attention ? `\n${attention}` : "";
  const busyLine = working ? `\n${t("model.picker.nextMessageHint")}` : "";

  const triggerProps = {
    ref: triggerRef,
    "data-tour": "model",
    type: "button" as const,
    onClick: () => (open ? close(false) : openMenu()),
    onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Escape" && open) {
        event.preventDefault();
        event.stopPropagation();
        close(false);
      } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open) {
        event.preventDefault();
        openMenu();
      }
    },
    "aria-expanded": open,
    "aria-haspopup": "dialog" as const,
    "aria-controls": open ? menuId : undefined,
    title: backup ? `${backupTitle(backup, modelName(active, selection.model))}${busyLine}` : `${summary}${followLine}${attentionLine}${busyLine}`,
  };

  const trigger = (
    <button
      {...triggerProps}
      className={cn(
        "group flex h-8 items-center rounded-full pl-2.5 pr-2 text-[13px] leading-[18px] text-ink-secondary inset-ring inset-ring-ink/[0.07] disabled:cursor-not-allowed disabled:text-ink-tertiary",
        contained
          ? "min-w-0 max-w-[58%] max-sm:ms-auto max-sm:max-w-full"
          : cn("shrink-0", ELEVATED_FLOAT, "aria-expanded:bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_7%)] aria-expanded:text-ink"),
      )}
    >
      <span className="relative mr-1.5 flex shrink-0 group-disabled:opacity-50">
        {active
          ? <InstanceProviderMark instance={active} size={14} subtle />
          : <span className="size-3.5 rounded-full bg-ink/[0.08]" aria-hidden="true" />}
        {attention && !backup && <span data-model-attention className="absolute -bottom-0.5 -right-0.5 size-1.5 rounded-full bg-warning ring-[1.5px] ring-app" />}
      </span>
      <span className={cn("min-w-0 max-w-[160px] truncate", contained && "max-sm:max-w-none")}>{unanswered ?? modelName(active, selection.model)}</span>
      {!unanswered && (listedVariant || levelName) && <span data-model-level="" className="shrink-0 whitespace-pre text-ink-secondary">{listedVariant || ` · ${levelName}`}</span>}
      {!unanswered && fastBolt}
      {backup && !contained && <span data-model-backup="" className="ms-1.5 shrink-0 text-ink-tertiary">{t("model.backup.chip")}</span>}
      <UsageBars engine={selection.instanceId} className="ml-1.5" />
      <ChevronDown size={12} strokeWidth={2} aria-hidden="true" className="ml-1 shrink-0 text-ink-tertiary" />
    </button>
  );

  const { starred, toggle: toggleStarred } = useStarredModels();
  const recent = useRecentModels();
  const aiOrder = useAiOrder();
  const tabs = modelPickerTabs({
    instances,
    listed: pickerInstances,
    selection,
    bot: { name: profile.name, selection: profile.modelSelection, follows },
    query,
    probing,
    loading: loadingInstances,
    refreshing: refreshingId,
    refreshFailed: refreshFailedId,
    starred,
    recent,
    order: aiOrder.order,
  });

  const connectInstance = (instance: InstanceInfo) => {
    if (!mayChangeBot) return;
    const tile = connectCardOf(offered, instance);
    if (tile) {
      close(false);
      setHandoff({ tile, scope });
    } else if (canOpenDirectory) openModelSettings();
  };

  const menuBody = (
    <fieldset disabled={waitingStarKey !== null} className="contents [&_button:disabled]:opacity-50 [&_button[aria-busy=true]]:opacity-100"><ModelPickerFace
      tabs={tabs}
      query={query}
      bot={profile}
      ownRows={tabs.follow ? [{
        id: "follow", avatar: true, picked: false, onPick: pickBotModel, title: botModelTitle, label: t("model.backup.follow", { name: profile.name }),
        meta: [botModelName, profile.modelSelection.effort && effortLabel(profile.modelSelection.effort)].filter(Boolean).join(" · "),
      }] : undefined}
      thinking={thinking}
      fast={fast}
      idPrefix={menuId}
      onQuery={setQuery}
      onPick={pick}
      onToggleStar={toggleStarred}
      onReorder={aiOrder.reorder}
      onShowAi={lookForLocalIn}
      onSetUp={connectInstance}
      onCheckAgain={(instance) => refreshModels(instance.instanceId)}
      onMore={mayChangeBot && canOpenDirectory ? openModelSettings : undefined}
      onDisconnect={mayChangeBot ? (instance, provider) => { close(false); setDisconnecting({ instance, provider }); } : undefined}
      scope={offersScope ? { value: scope, onChange: setScope } : undefined}
      waitingStarKey={waitingStarKey}
    /></fieldset>
  );

  const menu = !asRow && (
    <PickerPopover open={open} anchor={triggerRef} alsoInside={rootRef} menuRef={menuRef} id={menuId} label={t("model.choose")} query={query} onQuery={setQuery} onClose={close}>
      {menuBody}
    </PickerPopover>
  );

  const sheetMenu = asRow?.present({
    open,
    close: () => close(false),
    content: (
      <div ref={menuRef} id={menuId} data-model-picker-content="" data-presented="" onKeyDown={onSheetKey} className="flex min-h-0 flex-1 flex-col">
        {menuBody}
      </div>
    ),
  });

  const rowTrigger = asRow && (
    <button {...triggerProps} className={asRow.className}>
      <span className="min-w-0 flex-1">
        {label}
        {backup && <span data-model-backup="" className="mt-0.5 block text-[13px] leading-[18px] text-ink-secondary">{backupLine(backup)}</span>}
      </span>
      <span className="flex min-w-0 max-w-[55%] shrink-0 items-center gap-1.5 text-[15px] text-ink-secondary">
        {attention && !backup && <span data-model-attention className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />}
        <span className="min-w-0 truncate">{unanswered ?? modelName(active, selection.model)}</span>
        {!unanswered && (listedVariant || levelName) && <span data-model-level="" className="shrink-0 whitespace-pre">{listedVariant || ` · ${levelName}`}</span>}
        {!unanswered && fastBolt}
      </span>
      <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-ink-tertiary" />
    </button>
  );

  return (
    <div ref={rootRef} aria-owns={open && !asRow ? menuId : undefined} className={cn(contained ? "w-full" : "relative", className)}>
      {rowTrigger ? rowTrigger : contained ? (
        <div className="flex items-center justify-between gap-4 max-sm:flex-wrap max-sm:gap-y-1.5 max-sm:[&>:first-child]:basis-auto">
          {backup ? (
            <span className="flex shrink-0 flex-col">
              {label}
              <span data-model-backup="" className="whitespace-nowrap text-[12px] leading-4 text-ink-secondary">{backupLine(backup)}</span>
            </span>
          ) : label}
          {trigger}
        </div>
      ) : (
        trigger
      )}
      {menu}
      {sheetMenu}
      {handoff && <ConnectAiDialog tested={null} opened={handoff.tile} onClose={() => setHandoff(null)} onConnected={connected} />}
      {toast && <Toast text={toast.text} tone={toast.tone} onDone={() => setToast(null)} data-notice-toast="model" />}
      {!contained && changedBotModel && !open && ownModelThreads > 0 && (
        <div data-thread-models-notice role="status"
          className="menu-surface absolute right-0 top-full z-30 mt-1 flex w-max max-w-[min(300px,calc(100vw-2rem))] items-center gap-2 py-1.5 pl-3 pr-1.5 text-[13px] leading-[18px]">
          <ThreadModelsLine bot={profile} />
          <button type="button" aria-label={t("common.close")} onClick={() => setChangedBotModel(false)}
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      <ConfirmDialog
        open={disconnecting !== null}
        title={t("engines.disconnectTitle", { name: disconnecting?.provider ?? "" })}
        body={t("engines.disconnectBody", { name: disconnecting?.provider ?? "" })}
        tone="neutral"
        confirmLabel={t("engines.disconnect")}
        pending={disconnecting?.busy}
        onCancel={() => { if (!disconnecting?.busy) setDisconnecting(null); }}
        onConfirm={() => {
          if (!disconnecting || disconnecting.busy) return;
          const { instance, provider } = disconnecting;
          setDisconnecting({ ...disconnecting, busy: true });
          void request(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ hidden: true }) })
            .then(() => {
              setToast({ text: t("model.picker.disconnected", { name: provider }), tone: "done" });
              return refreshInstances().catch(() => {});
            }, (cause: unknown) => setToast({ text: friendlyError(cause), tone: "error" }))
            .finally(() => setDisconnecting(null));
        }}
      />
    </div>
  );
}

type PickOutcome = "applied" | "asked";

function onlineDevicesBeside(bot: Bot, bots: readonly Bot[]): string[] {
  return [...new Set(bots.filter((one) => one.device?.id !== bot.device?.id && !one.deviceOffline).map((one) => one.device?.id ?? THIS_DEVICE))];
}
