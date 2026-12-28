import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { PickerPill } from "@/components/atoms/PickerPill";
import { Pressable } from "@/components/atoms/Pressable";
import { usePicker } from "@/components/molecules/PickerFrame";
import { WindowPresence } from "@/components/molecules/Window";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";
import { aiTiles, type AiTileId } from "@/components/organisms/onboarding/funnel";
import { ChevronRight, Zap } from "@/icons";
import { useAiOrder } from "@/lib/ai-order";
import { botAccentScope } from "@/lib/bot-accent";
import { configuredModelInstances, signInRefusedHere } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import { withTypedModels } from "@/lib/model-choices";
import { modelPickerTabs } from "@/lib/model-picker-tabs";
import { noteRecentModels, useRecentModels } from "@/lib/recent-models";
import { connectCardOf, modelName } from "@/lib/simple-model-menu";
import { starKey, useStarredModels } from "@/lib/starred-models";
import { phoneApp } from "@/lib/store-app";
import { answeringModel, backupLine, backupTitle, ownModel, useThreadBackup } from "@/lib/thread-backup";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import { DisconnectAi, type AiToDisconnect } from "./DisconnectAi";
import { modelInUse, modelOfTheBot, optionOf, variantLabel } from "./model-in-use";
import { effortLevelsFor, variantChoices } from "./model-picker-reasoning";
import { ModelPickerFace, type PickerScope } from "./ModelPickerFace";
import { PickerPopover } from "./PickerPopover";
import { effortLabel, type PickerFast, type PickerThinking } from "./PickerThinking";
import { useModelLists } from "./use-model-lists";
import { sayAboutTheModel, useSaveModel } from "./use-save-model";

export function ModelPicker({ bot, threadId, label, asRow, forThisOnly = false }: {
  bot: Bot;
  threadId?: string;
  label?: ReactNode;
  asRow?: { className: string };
  forThisOnly?: boolean;
}) {
  const { state, dispatch } = useStore();
  const mayChangeBot = useOwnerOrAdmin() === true;
  const working = Boolean(bot.busy);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<PickerScope>("bot");
  const [connecting, setConnecting] = useState<{ tile: AiTileId; everyBot: boolean } | null>(null);
  const [disconnecting, setDisconnecting] = useState<AiToDisconnect | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lists = useModelLists();

  const profile = state.bots.find((candidate) => candidate.id === bot.id) ?? bot;
  const selection = threadId ? answeringModel(profile, threadId, ownModel(profile, threadId).selection) : bot.modelSelection;
  const offered = state.instances.filter((instance) => instance.instanceId === selection.instanceId || !signInRefusedHere(instance));
  const instances = withTypedModels(offered, selection, query);
  const levels = effortLevelsFor(instances.find((instance) => instance.instanceId === selection.instanceId), selection.model) ?? [];
  const { active, needs, isAnswering, shown, level, summary } = modelInUse(instances, selection, levels);

  const backup = useThreadBackup(profile, threadId);
  const follows = !threadId ? undefined : backup ? profile.tasks?.find((task) => task.threadId === threadId)?.followsBotModel : ownModel(profile, threadId).follows;
  const isOwnThread = follows === false;
  const offersScope = mayChangeBot && !isOwnThread && !forThisOnly;
  const forEveryBot = offersScope && scope === "all";
  const save = useSaveModel({ bot, threadId, selection, active, forEveryBot, updatesBotDefault: !threadId || (mayChangeBot && !isOwnThread), hasBackup: Boolean(backup) });
  const { waitingStarKey } = save;
  useLayoutEffect(() => { if (waitingStarKey !== null) menuRef.current?.focus({ preventScroll: true }); }, [waitingStarKey]);

  const { button, frame, close } = usePicker({
    onOpen: () => {
      setQuery("");
      setScope("bot");
      lists.readAsItOpens(active);
    },
  });

  const botModel = modelOfTheBot(state.instances.find((instance) => instance.instanceId === profile.modelSelection.instanceId), profile.modelSelection);
  const pickBotModel = () => {
    close(true);
    if (isOwnThread) save.followTheBot(profile.modelSelection, botModel.name);
  };
  const pick = (instance: InstanceInfo, model: string, variant?: string) => {
    const isInUse = instance.instanceId === selection.instanceId && model === selection.model && (variant === undefined || variant === selection.variant);
    if (isInUse && !forEveryBot) return close(true);
    const was = selection.instanceId ? [starKey(selection.instanceId, selection.model, selection.variant)] : [];
    save.savePick({ instance, model, variant }, forEveryBot, (isSaved) => {
      if (isSaved) noteRecentModels(...was, starKey(instance.instanceId, model, variant));
      close(isSaved && menuRef.current !== null);
    });
  };

  const canOpenDirectory = !phoneApp();
  const openModelSettings = () => {
    close(false);
    dispatch({ type: "toggleAppSettings", open: true, section: "engines" });
  };
  const connect = (instance: InstanceInfo) => {
    if (!mayChangeBot) return;
    const tile = connectCardOf(offered, instance);
    if (tile) {
      close(false);
      setConnecting({ tile, everyBot: forEveryBot });
    } else if (canOpenDirectory) openModelSettings();
  };
  const connected = (tileId: AiTileId) => {
    const everyBot = offersScope && connecting?.everyBot === true;
    setConnecting(null);
    const tile = aiTiles(state.instances, engineReady).find((one) => one.id === tileId);
    const instance = tile?.candidates.find(engineReady);
    if (!tile || !instance) return;
    const { options, default: usual } = instance.models;
    const model = (options.find((option) => option.id === usual) ?? options.find((option) => !option.custom) ?? options[0])?.id;
    if (working || !model) return sayAboutTheModel(t("model.picker.connectedName", { name: tile.label }));
    save.savePick({ instance, model }, everyBot, () => {}, t("model.picker.nowUses", { name: profile.name, model: modelName(instance, model) }));
  };

  const variants = variantChoices(state, selection, threadId ?? bot.threadId);
  const isUnlisted = variants && selection.variant !== undefined && !variants.options.some((option) => option.id === selection.variant);
  const levelWaitsForNothing = !working || Boolean(threadId);
  const thinking: PickerThinking = variants ? {
    kind: "variants", current: selection.variant, locked: working, onPick: save.saveVariant,
    options: variants.options.map((option) => ({ id: option.id, label: variantLabel(option, variants.instance.driverKind) })),
    ...(isUnlisted ? { unlisted: t(variants.reported ? "model.variant.unavailable" : "model.variant.unverified") } : {}),
  } : levels.length > 0 && levelWaitsForNothing
    ? { kind: "levels", levels, current: selection.effort && levels.includes(selection.effort) ? selection.effort : undefined, onPick: save.saveEffort }
    : { kind: "none" };
  const option = forThisOnly ? undefined : optionOf(active, selection.model);
  const fast: PickerFast | undefined = option?.fastMode && {
    on: selection.fastMode === true,
    ...(option.fastModeCost ? { cost: option.fastModeCost } : {}),
    notForAllBots: forEveryBot,
    onToggle: save.toggleFast,
  };

  const { starred, toggle: toggleStarred } = useStarredModels();
  const recent = useRecentModels();
  const aiOrder = useAiOrder();
  const tabs = modelPickerTabs({
    instances, selection, query, starred, recent,
    listed: configuredModelInstances(instances, selection.instanceId),
    bot: { name: profile.name, selection: profile.modelSelection, follows },
    probing: lists.probing, loading: lists.loading, refreshing: lists.refreshing, refreshFailed: lists.refreshFailed,
    order: aiOrder.order,
  });

  const title = [
    backup ? backupTitle(backup, modelName(active, selection.model)) : summary,
    !backup && follows !== undefined && (follows ? t("model.followsBot", { name: profile.name }) : t("model.ownModel")),
    !backup && needs,
    working && t("model.picker.nextMessageHint"),
  ].filter(Boolean).join("\n");
  const dot = needs && !backup && <span data-model-attention="" className="size-1.5 shrink-0 rounded-full bg-warning" />;
  const bolt = isAnswering && fast?.on && <Zap data-model-fast="" size={12} fill="currentColor" aria-label={t("model.picker.fastMode")} className="shrink-0 text-accent-text" />;
  const named = backup ? (
    <span className="flex min-w-0 flex-1 flex-col">
      {label}
      <span data-model-backup="" className="text-small text-ink-secondary drawer:text-body">{backupLine(backup)}</span>
    </span>
  ) : label;

  return (
    <>
      {asRow ? (
        <Pressable {...button} data-tour="model" title={title} className={asRow.className}>
          {named}
          <span className="flex min-w-0 max-w-[55%] shrink-0 items-center gap-1.5 text-lead text-ink-secondary">
            {dot}
            <span className="min-w-0 truncate">{shown}{level}</span>
            {bolt}
          </span>
          <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-ink-tertiary" />
        </Pressable>
      ) : (
        <div className="flex w-full items-center justify-between gap-4 max-sm:flex-wrap max-sm:gap-y-1.5 max-sm:[&>:first-child]:basis-auto">
          {named}
          <PickerPill {...button} data-tour="model" title={title} value={shown} level={level} mark={active && <InstanceProviderMark instance={active} size={14} />} end={<>{dot}{bolt}</>} className="max-sm:ms-auto max-sm:max-w-full" />
        </div>
      )}
      <PickerPopover {...frame} menuRef={menuRef} label={t("model.choose")} query={query} onQuery={setQuery}>
        <fieldset disabled={waitingStarKey !== null} {...(asRow && botAccentScope(bot.color))} className="contents [&_button:disabled]:opacity-50 [&_button[aria-busy=true]]:opacity-100">
          <ModelPickerFace
            tabs={tabs}
            query={query}
            bot={profile}
            ownRows={tabs.follow ? [{
              id: "follow", avatar: true, picked: false, onPick: pickBotModel, title: botModel.title, label: t("model.backup.follow", { name: profile.name }),
              meta: [botModel.name, profile.modelSelection.effort && effortLabel(profile.modelSelection.effort)].filter(Boolean).join(" · "),
            }] : undefined}
            thinking={thinking}
            fast={fast}
            onQuery={setQuery}
            onPick={pick}
            onToggleStar={toggleStarred}
            onReorder={aiOrder.reorder}
            onShowAi={lists.lookForLocalModels}
            onSetUp={connect}
            onCheckAgain={(instance) => lists.readAgain(instance.instanceId)}
            onMore={mayChangeBot && canOpenDirectory ? openModelSettings : undefined}
            onDisconnect={mayChangeBot ? ({ instanceId }, provider) => { close(false); setDisconnecting({ instanceId, provider }); } : undefined}
            scope={offersScope ? { value: scope, onChange: setScope } : undefined}
            waitingStarKey={waitingStarKey}
          />
        </fieldset>
      </PickerPopover>
      <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} opened={connecting.tile} onClose={() => setConnecting(null)} onConnected={connected} />}</WindowPresence>
      <DisconnectAi ai={disconnecting} onClose={() => setDisconnecting(null)} />
    </>
  );
}
