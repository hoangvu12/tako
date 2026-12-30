import { useEffect, useState, type ReactNode } from "react";

import { PARTS_SERVICE_IDS, type Mix, type PresetNeed, type Thinks, type VoiceParts, type VoicePresets, type WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceServiceStatus } from "../../../../../../../packages/shared/voice-services";
import { SlidersHorizontal } from "@/icons";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { friendlyError } from "@/lib/plain-error";
import { settingsAsSavedNow, useAgentInUse, useVoiceReadsThatFailed } from "@/state/server-data/voice";
import { VoiceNotRead } from "@/components/organisms/voice/choose/VoiceNotRead";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { useSubPage } from "@/components/molecules/sub-page";
import { ItemRow } from "@/components/molecules/Row";
import { ModelRow, secondLine, Warning } from "@/components/organisms/voice/choose/ModelRow";
import { ElevenLabsCalls, KeyGroup, PageHead, TAKO_AGENT_NAME, UseGroup, whyNot } from "@/components/organisms/voice/choose/ServiceGroups";
import { ServiceLogo, ServiceTile } from "@/components/organisms/voice/choose/ServiceLogo";
import { servicePage } from "@/components/organisms/voice/choose/VoicePages";
import {
  serviceName, takeCallsWithChosenAgent, useLocalVoice, useOwnAgents, useVoiceServices, useVoiceSettings,
  type CallChoice, type KeyedServiceId,
} from "@/components/organisms/voice/choose/services";
import { DictationHears } from "./DictationHears";
import { changeDraft, draftOnTheWire, dropDraft, nameDraft, NEW_PRESET, rememberCallsRefused, saveDraft, startDraftFrom, useDraft, useDraftLivesWithItsPage, wasSavedJustNow, whyCallsWereRefused, type Draft } from "./draft";
import { HearsRow, type MixOnTheWire } from "./HearsRow";
import { ListedPartRow } from "./ListedPartRow";
import { ProgramTheModelsRunOn } from "./ProgramTheModelsRunOn";
import { downloadWhatItMisses, isDownloadingFor, PROGRAM_THE_MODELS_RUN_ON, type ListedPart, type PartPick, type ThinkingThatLeft } from "./part-list";
import { CalmUntilInUse, LiveRows, PartRow, partTitle, PartValue, type AddKey } from "./PartRow";
import { PresetName, UnsavedHead } from "./PresetName";
import { downloadOf, nameOf, partsLine, serviceOf } from "./presets";
import { usePresetChanges, usePresetsAsSavedNow, type PresetsRead } from "./preset-calls";
import { RunsOnRow } from "./RunsOnRow";
import { SpeaksRow } from "./SpeaksRow";
import { ThinksPicker } from "./ThinksPicker";
import { Card } from "@/components/molecules/RowGroup";
import { aiPickedToThink, SignIn, ThinksRow, whyNothingThinks } from "./ThinksRow";

type Keyed = VoiceServiceStatus & { id: KeyedServiceId };

const keyBoxOf = (asked: KeyedServiceId | null, { parts }: WirePreset, services: readonly VoiceServiceStatus[]): Keyed | undefined =>
  "live" in parts || ![parts.hears.from, parts.speaks.from].some((from) => from === asked) ? undefined : services.find((one): one is Keyed => one.id === asked);

const NO_NEEDS: readonly PresetNeed[] = [];

function useNeedsNotOnTheirWay(needs: readonly PresetNeed[]): { needsToSay: PresetNeed[]; keyIsOnItsWay(service: KeyedServiceId): (isOnItsWay: boolean) => void } {
  const [onItsWay, setOnItsWay] = useState<KeyedServiceId | null>(null);
  const isItsKey = (need: PresetNeed) => need.kind === "key" && need.service === onItsWay;
  if (onItsWay && !needs.some(isItsKey)) setOnItsWay(null);
  return { needsToSay: needs.filter((need) => !isItsKey(need)), keyIsOnItsWay: (service) => (isOnItsWay) => setOnItsWay(isOnItsWay ? service : null) };
}

const isPartsService = (id: string) => PARTS_SERVICE_IDS.find((one) => one === id);

const runsOnElevenLabs = ({ parts }: WirePreset): boolean =>
  !("live" in parts) && parts.thinks.by === "service" && parts.thinks.service === "elevenlabs" && parts.hears.from === "elevenlabs" && parts.speaks.from === "elevenlabs";

function LiveVoiceRows({ preset, live, picksItsModel }: { preset: WirePreset; live: Extract<WirePreset["parts"], { live: unknown }>["live"]; picksItsModel: boolean }) {
  const service = serviceName(live);
  const mark = <ServiceLogo id={live} size={14} />;
  if (picksItsModel) return <ModelRow id={live} use="answering" title={t("voice.presets.wholeWith", { service })} mark={mark} row={({ warning, children }) => <LiveRows service={service} warning={warning}>{children}</LiveRows>} />;
  return <LiveRows service={service}>{preset.models.live && <PartValue mark={mark} name={preset.models.live} />}</LiveRows>;
}

export interface Changes { part(part: ListedPart, pick: PartPick): void; thinks(thinks: Thinks): void }

const OWN_PRESET_MARK = <span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-ink/[0.06] text-ink-secondary"><SlidersHorizontal size={22} aria-hidden="true" /></span>;

function changeableRow(part: ListedPart, mix: MixOnTheWire, offers: VoiceParts, changes: Changes, onAddKey: AddKey | undefined): ReactNode {
  return <ListedPartRow key={part} part={part} preset={mix} offers={offers[part]} onPick={(pick) => changes.part(part, pick)} onAddKey={onAddKey} />;
}

function ChangeableThinksRow({ preset, was, canLeaveThePage, onPick }: { preset: MixOnTheWire; was: ThinkingThatLeft | undefined; canLeaveThePage: boolean; onPick(thinks: Thinks): void }) {
  const leaves = preset.parts.thinks.by === "service" ? t("voice.parts.leavesPreset", { preset: nameOf(preset) }) : undefined;
  const nothingThinks = whyNothingThinks(preset, useStore().state.instances);
  const wasModel = was?.name ?? was?.model;
  return (
    <PartRow part="thinks" tag={was ? t("voice.presets.changed") : undefined} warning={nothingThinks?.warning}
      subtitle={was && wasModel ? secondLine(t("voice.presets.wasOnlyInService", { model: wasModel, service: serviceName(was.service) })) : undefined}>
      {canLeaveThePage && nothingThinks?.leadsToSignIn && <SignIn />}
      <ThinksPicker thinks={preset.parts.thinks} answersUnpicked={preset.thinksUnpicked} pickHere={preset.thinksPickHere} name={preset.models.thinks} label={partTitle("thinks")}
        itsOwnModels={preset.thinksFrom ?? null} {...(leaves ? { leavesWithAnotherAi: leaves } : {})} onPick={onPick} />
    </PartRow>
  );
}

export function changeableRows(mix: MixOnTheWire, offers: VoiceParts, changes: Changes, onAddKey: AddKey | undefined, unsaved?: { thinksWas: ThinkingThatLeft | undefined }): ReactNode[] {
  return [
    changeableRow("hears", mix, offers, changes, onAddKey),
    <ChangeableThinksRow key="thinks" preset={mix} was={unsaved?.thinksWas} canLeaveThePage={!unsaved} onPick={changes.thinks} />,
    changeableRow("speaks", mix, offers, changes, onAddKey),
  ];
}

export function partRows(preset: WirePreset, offers: PresetsRead["offers"], picksModels: boolean, onAddKey: AddKey | undefined, changes: Changes | undefined): ReactNode[] {
  if ("live" in preset.parts) return [<LiveVoiceRows key="live" preset={preset} live={preset.parts.live} picksItsModel={picksModels} />];
  const mix = preset as MixOnTheWire, itsOwnService = picksModels ? isPartsService(preset.id) ?? null : null;
  if (changes && offers && !mix.setInAgent) return changeableRows(mix, offers, changes, onAddKey);
  return [
    changes && offers ? changeableRow("hears", mix, offers, changes, onAddKey) : <HearsRow key="hears" preset={mix} offers={offers?.hears} onAddKey={onAddKey} />,
    <ThinksRow key="thinks" preset={mix} picksItsAnsweringModel={itsOwnService} />,
    <SpeaksRow key="speaks" preset={mix} offers={offers?.speaks} picksItsVoiceModel={itsOwnService === "elevenlabs" ? itsOwnService : null} onAddKey={onAddKey} />,
  ];
}

type SaveSettings = ReturnType<typeof useVoiceSettings>["save"];

export function changesToABuiltIn(builtIn: MixOnTheWire, offers: VoiceParts, save: SaveSettings): Changes {
  const itsService = builtIn.parts.thinks.by === "service" ? builtIn.parts.thinks.service : null;
  return {
    part: (part, pick) => {
      const staysInItsCall = pick.from === itsService && (!pick.model || (builtIn.thinksStaysWith?.[part].includes(pick.model) ?? false));
      if (!staysInItsCall) return startDraftFrom(builtIn, { [part]: pick } as Partial<Mix>, offers);
      if (itsService && part === "speaks" && pick.model) void save({ models: { [itsService]: { voice: pick.model } } });
    },
    thinks: (thinks) => (thinks.by === "tako" ? startDraftFrom(builtIn, { thinks }, offers) : void save({ models: { [thinks.service]: { answering: thinks.model ?? null } } })),
  };
}

export function changesToTheUnsaved(offers: VoiceParts, save: SaveSettings): Changes {
  return {
    part: (part, pick) => changeDraft({ [part]: pick } as Partial<Mix>, offers),
    thinks: (thinks) => {
      if (thinks.by === "tako") return changeDraft({ thinks }, offers);
      dropDraft();
      void save({ models: { [thinks.service]: { answering: thinks.model ?? null } } });
    },
  };
}

export async function takeTheCalls(preset: WirePreset, use: (id: string) => Promise<void>, aDownloadRuns: boolean): Promise<string | void> {
  if (preset.needs.some((need) => need.kind === "agent")) {
    const { refused, agent: asked } = await takeCallsWithChosenAgent();
    if (refused) return whyNot(refused, asked?.name ?? TAKO_AGENT_NAME);
  }
  await use(preset.id);
  if (!aDownloadRuns && !phoneApp() && preset.needs.some((need) => need.kind === "download")) await downloadWhatItMisses(preset);
}

function whatCallsWaitFor(needs: readonly PresetNeed[], pickedForCalls: boolean, downloadRuns: boolean, aiThatIsNotReady: string, nameToDownload: (model: string) => string): string | null {
  const thinking = needs.find((need) => need.kind === "engine");
  const key = needs.find((need) => need.kind === "key");
  if (key) return t("voice.presets.callsWaitForKey", { service: serviceName(key.service) });
  if (thinking) return t(thinking.why === "none-signed-in" ? "voice.presets.callsWaitForAi" : thinking.why === "ai-not-ready" && aiThatIsNotReady ? "voice.presets.callsWaitForSignInOrModel" : "voice.presets.callsWaitForModel", { ai: aiThatIsNotReady });
  const toDownload = needs.flatMap((need) => (need.kind === "download" ? [need] : []));
  if (!pickedForCalls || toDownload.length === 0) return null;
  if (downloadRuns || toDownload.some((need) => need.isRunning)) return t("voice.presets.callsStartAfterDownload");
  return t(toDownload.length === 1 ? "voice.presets.callsWaitForOneDownload" : "voice.presets.callsWaitForSeveralDownloads", { what: listOf(toDownload.map(({ model }) => nameToDownload(model))) });
}

function namesToDownload(offers: VoiceParts | null | undefined): (model: string) => string {
  const onThisComputer = [...(offers?.hears ?? []), ...(offers?.speaks ?? [])].flatMap((offer) => (offer.from === "local" ? [offer.recommended, ...offer.models] : []));
  return (model) => model === PROGRAM_THE_MODELS_RUN_ON ? t("voice.presets.programInASentence") : onThisComputer.find(({ id }) => id === model)?.name ?? model;
}

function UnsavedPreset({ draft, presets, offers, services }: { draft: Draft; presets: VoicePresets; offers: VoiceParts; services: readonly VoiceServiceStatus[] }) {
  const { back, open } = useSubPage();
  const { dispatch } = useStore();
  const { save } = useVoiceSettings();
  const { use } = usePresetChanges();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [keyFor, setKeyFor] = useState<KeyedServiceId | null>(null);
  useDraftLivesWithItsPage();
  const asItIsNow = JSON.stringify([draft.name, draft.parts]);
  useEffect(() => { setProblem(null); }, [asItIsNow]);
  const shown = draftOnTheWire(draft, presets, offers);
  const { needsToSay, keyIsOnItsWay } = useNeedsNotOnTheirWay(shown.needs);
  const { madeFrom } = draft;
  const keyToAdd = keyBoxOf(keyFor, shown, services);
  const saveIt = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const saved = await saveDraft();
      const takesTheCalls = presets.inUse === draft.from;
      if (takesTheCalls) await use(saved.id).catch((cause) => rememberCallsRefused(saved.id, friendlyError(cause)));
      else void settingsAsSavedNow().then((config) => dispatch({ type: "configStatus", config }), () => undefined);
      const page = servicePage(saved.id);
      open(page.id, page.title, true);
    } catch (cause) {
      setProblem(friendlyError(cause));
      setSaving(false);
    }
  };
  const changes = changesToTheUnsaved(offers, save);
  return (
    <>
      <UnsavedHead mark={madeFrom ? <ServiceTile id={serviceOf(madeFrom)} large /> : OWN_PRESET_MARK} name={draft.name} isNew={draft.from === NEW_PRESET}
        line={madeFrom ? t("voice.presets.madeFrom", { preset: nameOf(madeFrom) }) : t("voice.presets.yourPreset")} triesToLeave={draft.triesToLeave} saving={saving} problem={problem}
        onName={nameDraft} onSave={() => void saveIt()} onDiscard={() => { dropDraft(); if (draft.from === NEW_PRESET) back(); }} />
      <div inert={saving} className="contents">
        <Card label={t("voice.presets.theCall")} data-settings-block="voice-preset-unsaved"><CalmUntilInUse.Provider value>{changeableRows({ ...shown, needs: needsToSay }, offers, changes, setKeyFor, { thinksWas: draft.thinksWas })}<RunsOnRow preset={shown} offers={offers} /></CalmUntilInUse.Provider></Card>
      </div>
      {keyToAdd && <KeyGroup key={keyToAdd.id} service={keyToAdd} agentStays={false} startsFocused onItsWay={keyIsOnItsWay(keyToAdd.id)} />}
    </>
  );
}

export function PresetPage({ id }: { id: string }) {
  const { back } = useSubPage();
  const draft = useDraft(id);
  const { save } = useVoiceSettings();
  const { instances } = useStore().state;
  const services = useVoiceServices() ?? [];
  const local = useLocalVoice();
  const agentsWanted = id === "elevenlabs" && services.some((one) => one.id === id && one.configured);
  const { value: agent, failed: agentNotRead, askAgain: readAgentAgain } = useAgentInUse(agentsWanted);
  const { own: ownAgents, readAgain: readOwnAgentsAgain } = useOwnAgents(agentsWanted);
  const { presets, offers, readAgain } = usePresetsAsSavedNow();
  const notRead = useVoiceReadsThatFailed();
  const { use, stopUsing, rename, remove } = usePresetChanges();
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(() => whyCallsWereRefused(id));
  const [openedBySaving] = useState(() => wasSavedJustNow(id));
  const [deleteTrouble, setDeleteTrouble] = useState<string | null>(null);
  const [keyFor, setKeyFor] = useState<KeyedServiceId | null>(null);
  const builtIn = presets?.builtIn.find((one) => one.id === id);
  const preset = builtIn ?? presets?.own.find((one) => one.id === id);
  const { needsToSay, keyIsOnItsWay } = useNeedsNotOnTheirWay(preset?.needs ?? NO_NEEDS);
  const deletedElsewhere = presets !== null && !preset && id !== NEW_PRESET;
  useEffect(() => { if (deletedElsewhere) back(); }, [deletedElsewhere, back]);
  if (notRead.nothingToShow) return <VoiceNotRead block="voice-preset-unread" onTryAgain={notRead.askAgain} />;
  if (!presets) return null;
  if (draft && offers) return <UnsavedPreset draft={draft} presets={presets} offers={offers} services={services} />;
  if (!preset) return null;

  const change = async (run: () => Promise<string | void>) => {
    setBusy(true);
    setTrouble(null);
    try {
      setTrouble(await run() ?? null);
      readAgain();
    } catch (cause) {
      setTrouble(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  const deleteIt = async () => {
    setBusy(true);
    setDeleteTrouble(null);
    try {
      await remove(id);
      back();
    } catch (cause) {
      setDeleteTrouble(friendlyError(cause));
      setBusy(false);
    }
  };
  const onThisComputer = id === "computer" && builtIn !== undefined;
  const itsOneService = builtIn ? (onThisComputer ? null : id) : "live" in preset.parts ? preset.parts.live : null;
  const service = itsOneService ? services.find((one) => one.id === itsOneService) as Keyed | undefined : undefined;
  const keyed = service?.configured ?? false;
  const cannotRunHere = onThisComputer && preset.needs.some((need) => need.kind === "cannot-run");
  const head = builtIn
    ? <PageHead id={serviceOf(builtIn)} mark={<ServiceTile id={serviceOf(builtIn)} large />} title={nameOf(builtIn)}
        line={"live" in builtIn.parts ? t("voice.presets.liveTag") : cannotRunHere ? t("voice.presets.notForThisComputer") : service ? t("voice.presets.wholeWith", { service: serviceName(service.id) }) : partsLine(builtIn)} />
    : <PageHead id={id} title={preset.name ?? ""} line={t("voice.presets.yourPreset")} mark={OWN_PRESET_MARK} />;
  if (cannotRunHere) return head;

  const inUse = presets.inUse === id;
  const presetInUse = [...presets.builtIn, ...presets.own].find((one) => one.id === presets.inUse);
  const mixed = builtIn && offers && !("live" in builtIn.parts) ? { builtIn: builtIn as MixOnTheWire, offers } : null;
  const picks = mixed ? changesToABuiltIn(mixed.builtIn, mixed.offers, save) : undefined;
  const rows = partRows({ ...preset, needs: needsToSay }, offers, keyed && builtIn !== undefined, builtIn ? undefined : setKeyFor, picks);
  const keyToAdd = keyBoxOf(keyFor, preset, services);
  const isLive = "live" in preset.parts;
  const dictationGroup = isLive && (
    <Card label={t("voice.services.dictation")} data-settings-block="voice-live-dictation"><DictationHears presets={presets} besideALiveVoice /></Card>
  );
  const otherCallService = services.find((one) => one.id !== id && one.id !== "local" && one.calls && one.configured);
  const fallback: CallChoice | null = otherCallService ? otherCallService.id as CallChoice : presets.builtIn.some((one) => one.id === "computer" && one.needs.length === 0) ? "local" : null;
  const downloading = isDownloadingFor(preset, local?.models ?? []);
  const aDownloadRuns = downloading || preset.needs.some((need) => need.kind === "download" && need.isRunning);
  const cannotBeUsedYet = preset.needs.some((need) => need.kind !== "download" && need.kind !== "agent");
  const callsWaitFor = whatCallsWaitFor(needsToSay, inUse, downloading, aiPickedToThink(preset, instances), namesToDownload(offers));
  const useForCalls = () => takeTheCalls(preset, use, downloading);
  const actions = [t("voice.settings.useForCalls"), t("voice.settings.stopUsing")];
  const underTheCall = trouble ? <Warning>{trouble}</Warning> : callsWaitFor ? <span data-voice-calls-wait="">{callsWaitFor}</span> : isLive ? t("voice.presets.oneModelNoMix") : builtIn ? undefined : t("voice.presets.savedAsYouGo");
  return (
    <CalmUntilInUse.Provider value={!inUse}>
      {head}
      {service && <KeyGroup service={service} agentStays={agent !== null && agent.takoAgent} onItsWay={keyIsOnItsWay(service.id)} />}
      {agentsWanted && (agent || agentNotRead)
        ? agent ? <ElevenLabsCalls state={agent} own={ownAgents} onReadOwnAgain={readOwnAgentsAgain} takesCalls={inUse || (presetInUse !== undefined && runsOnElevenLabs(presetInUse))} partRows={rows} fallback={fallback} />
          : <VoiceNotRead block="voice-agent-unread" onTryAgain={readAgentAgain} />
        : (
          <>
            <UseGroup inUse={inUse} worksNow={!cannotBeUsedYet} action={t("voice.settings.useForCalls")} actions={actions} busy={busy}
              blocked={cannotBeUsedYet || agentsWanted} size={aDownloadRuns ? null : downloadOf(preset)} sizeWhenShown={downloadOf(preset)}
              onAct={() => void change(useForCalls)} onStop={() => void change(stopUsing)} rows={[...rows, <RunsOnRow key="runs-on" preset={preset} offers={offers} />, <ProgramTheModelsRunOn key="program" preset={preset} offers={offers} />]}
              footnote={underTheCall && <span className="block max-sm:min-h-[2lh]">{underTheCall}</span>} />
            {keyToAdd && <KeyGroup key={keyToAdd.id} service={keyToAdd} agentStays={false} startsFocused onItsWay={keyIsOnItsWay(keyToAdd.id)} />}
            {dictationGroup}
          </>
        )}
      {!builtIn && (
        <Card label={t("voice.presets.thisPreset")} data-settings-block="voice-preset-own">
          <PresetName name={preset.name ?? ""} startsFocused={openedBySaving} onRename={async (name) => { await rename(id, name); readAgain(); }} />
          <ItemRow title={t("voice.presets.delete")} hint={t("voice.presets.deleteHint")} message={deleteTrouble && <Warning>{deleteTrouble}</Warning>}>
            <Button size="row" data-voice-preset-delete="" disabled={busy} onClick={() => void deleteIt()}>{t("common.delete")}</Button>
          </ItemRow>
        </Card>
      )}
    </CalmUntilInUse.Provider>
  );
}
