import { useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/atoms/Button";
import { ItemRow } from "@/components/molecules/Row";
import { useSubPage } from "@/components/molecules/sub-page";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { settingsAsSavedNow } from "@/state/server-data/voice";
import { useStore } from "@/state/store";
import { secondLine, Warning } from "../choose/ModelRow";
import { cancelDownload, downloadedSoFar, downloadModel, downloadSize, serviceName, sizesSoFar, useModelsOnThisComputer } from "../choose/services";
import { ServiceLogo } from "../choose/ServiceLogo";
import { servicePage } from "../choose/VoicePages";
import { DownloadBar } from "./DownloadBar";
import type { MixOnTheWire } from "./HearsRow";
import { fileToDownloadFor, forgetItWasRemoved, forgetThinkingThatLeft, modelOnThisComputer, offersAsOnThisComputerNow, OWN_SERVER, savePart, wasRemovedByThePerson, type ListedPart, type Offer, type PartPick } from "./part-list";
import { PartList, type FollowsCalls, type ThisPhone } from "./PartList";
import { CalmUntilInUse, DownloadsWithThePagesOwnButton, PartRow, PartSize, partTitle, type AddKey } from "./PartRow";

export interface ForDictation { followsCalls?: FollowsCalls; thisPhone?: ThisPhone; hint: string; besideALiveVoice: boolean; pickTrouble?: { why: string; forget(): void } }

export function DictationRowShell({ besideALiveVoice, hint, warning, children }: { besideALiveVoice: boolean; hint: ReactNode; warning?: string; children: ReactNode }) {
  if (besideALiveVoice) return <PartRow part="hears" joins={false} warning={warning} subtitle={hint}>{children}</PartRow>;
  return <ItemRow title={partTitle("hears")} hint={warning ? <Warning>{warning}</Warning> : hint}>{children}</ItemRow>;
}

export function ListedPartRow({ part, preset: asThePageReadIt, offers: asThePageReadThem, onAddKey, onPick, dictation }: { part: ListedPart; preset: MixOnTheWire; offers: readonly Offer[]; onAddKey?: AddKey; onPick?: (pick: PartPick) => void; dictation?: ForDictation }) {
  const hereNow = useModelsOnThisComputer(), offers = offersAsOnThisComputerNow(asThePageReadThem, hereNow);
  const [answered, setAnswered] = useState<{ to: MixOnTheWire; preset: MixOnTheWire } | null>(null);
  const preset = answered?.to === asThePageReadIt ? answered.preset : asThePageReadIt;
  const { state, dispatch } = useStore();
  const { open } = useSubPage();
  const [refusedHere, setRefusal] = useState<string | null>(null), refusal = refusedHere ?? dictation?.pickTrouble?.why;
  const saved = preset.parts[part], from = saved.from, asSavedNow = JSON.stringify(preset.parts);
  useEffect(() => { setRefusal(null); }, [preset.id, asSavedNow]);
  useEffect(() => () => forgetThinkingThatLeft(preset.id), [preset.id]);
  const notSetUp = from !== "local" && preset.needs.some((need) => need.kind === "key" && need.service === from);
  const keyMissing = notSetUp && from !== OWN_SERVER, addressMissing = notSetUp && from === OWN_SERVER;
  const cannotRunHere = from === "local" && preset.needs.some((need) => need.kind === "cannot-run");
  const onThisComputer = cannotRunHere ? undefined : modelOnThisComputer(offers, saved), here = onThisComputer?.onComputer;
  const phase = here?.state.phase, received = here && "received" in here.state ? here.state.received : 0;
  const itRunsOn = hereNow.find(({ id }) => id === here?.downloadedAs)?.runsOn;
  const waitsOnlyForWhatItRunsOn = Boolean(here && itRunsOn?.some(({ bytesLeft }) => bytesLeft > 0) && phase !== "ready" && phase !== "missing" && received >= here.bytes);
  const arriving = here && !waitsOnlyForWhatItRunsOn ? { received, whole: here.bytes } : undefined;
  const waitsQuietly = useContext(DownloadsWithThePagesOwnButton);
  const downloadsFromHere = !phoneApp();
  const calm = useContext(CalmUntilInUse) && phase === "missing" && here !== undefined && !wasRemovedByThePerson(here.downloadedAs);
  const showAsTheServerHasIt = async () => {
    const asTheServerHasIt = await settingsAsSavedNow().catch(() => state.config && { ...state.config });
    if (asTheServerHasIt) dispatch({ type: "configStatus", config: asTheServerHasIt });
  };
  const arrived = phase === "ready", sawItArrive = useRef(arrived);
  useEffect(() => {
    if (arrived && !sawItArrive.current) void showAsTheServerHasIt();
    sawItArrive.current = arrived;
  });
  const download = (id: string) => { setRefusal(null); dictation?.pickTrouble?.forget(); forgetItWasRemoved(id); downloadModel(id).catch((cause) => setRefusal(friendlyError(cause))); };
  const cancel = (id: string) => { cancelDownload(id).catch((cause) => setRefusal(friendlyError(cause))); };
  const pick = async (next: PartPick) => {
    setRefusal(null);
    if (onPick) onPick(next);
    else {
      try {
        setAnswered({ to: asThePageReadIt, preset: await savePart(preset.id, part, next) as MixOnTheWire });
      } catch (cause) {
        setRefusal(friendlyError(cause));
        return;
      }
    }
    const missing = waitsQuietly ? undefined : fileToDownloadFor(offers, next);
    if (missing) download(missing);
    if (!onPick) await showAsTheServerHasIt();
  };
  const properName = saved.model === undefined ? undefined : offers.flatMap((offer) => (offer.from === from ? [offer.recommended, ...offer.models] : [])).find(({ id }) => id === saved.model)?.name;
  const soFar = arriving && sizesSoFar(arriving.received, arriving.whole);
  const downloading = phase === "downloading" && soFar && arriving ? (waitsQuietly ? downloadedSoFar(arriving.received, arriving.whole) : t("voice.parts.downloading", soFar)) : undefined;
  const stoppedWithoutAFault = phase === "unfinished" && soFar ? t("voice.parts.downloadStopped", soFar) : undefined;
  const stopped = !soFar || !here ? undefined
    : here.state.phase === "failed" ? t(here.state.offline ? "voice.parts.downloadOffline" : "voice.parts.downloadFailed", soFar)
    : phase !== "missing" || waitsQuietly || calm ? undefined
    : onThisComputer && wasRemovedByThePerson(here.downloadedAs) ? t("voice.parts.removed", { model: onThisComputer.name }) : t("voice.parts.notDownloaded", { size: soFar.size });
  const missing = keyMissing ? t(part === "hears" ? "voice.parts.needsKeyToHear" : "voice.parts.needsKeyToSpeak", { service: serviceName(from) }) : cannotRunHere ? t("voice.presets.notForThisComputer") : stopped;
  const follows = dictation?.followsCalls;
  const subtitle = refusal ? <Warning>{refusal}</Warning> : downloading ? secondLine(downloading) : stoppedWithoutAFault ? secondLine(stoppedWithoutAFault) : dictation ? secondLine(dictation.hint) : undefined;
  const controls = (
    <>
      {downloading && arriving && <DownloadBar {...arriving} says={downloading} />}
      {downloading && here && <Button size="row" data-voice-part-cancel="" onClick={() => cancel(here.downloadedAs)}>{t("voice.key.cancel")}</Button>}
      {downloadsFromHere && here && arriving && ((phase === "missing" && !waitsQuietly && !calm) || phase === "unfinished" || phase === "failed") && (
        <Button size="row" data-voice-part-download="" onClick={() => download(here.downloadedAs)}>{t(phase === "missing" ? "voice.local.download" : received > 0 ? "voice.parts.resume" : "voice.parts.tryAgain")}</Button>
      )}
      {keyMissing && onAddKey && <Button size="row" data-voice-part-add-key={from} onClick={() => onAddKey(from)}>{t("voice.key.add")}</Button>}
      {addressMissing && (!onPick || dictation) && <Button size="row" data-voice-part-address="" onClick={() => { const page = servicePage(OWN_SERVER); open(page.id, page.title); }}>{t("voice.settings.ownServer.address")}</Button>}
      {calm && here && <PartSize>{downloadSize(here.bytes)}</PartSize>}
      <PartList part={part} title={dictation ? t("voice.services.dictation") : partTitle(part)} offers={offers} picked={{ ...saved, nameOnTheServer: preset.models[part], inItsServicesOwnCall: preset.thinksStaysWith?.[part] }} onPick={(next) => void pick(next)}
        languageFiles={downloadsFromHere ? { download, cancel } : undefined}
        followsCalls={follows} thisPhone={dictation?.thisPhone} mark={follows?.picked ? null : <ServiceLogo id={from} size={14} />} value={follows?.picked ? t("voice.dictation.sameAsCalls") : properName ?? preset.models[part] ?? serviceName(from)} />
    </>
  );
  if (dictation) return <DictationRowShell besideALiveVoice={dictation.besideALiveVoice} hint={subtitle} warning={refusal ? undefined : missing}>{controls}</DictationRowShell>;
  return <PartRow part={part} warning={refusal ? undefined : missing} subtitle={subtitle}>{controls}</PartRow>;
}
