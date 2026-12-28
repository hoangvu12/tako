import { useState } from "react";

import type { VoicePresets, WirePreset } from "../../../../../../packages/shared/voice-presets";
import { t } from "@/lib/i18n";
import { whenMayLeave } from "@/lib/leave-guard";
import { phoneApp } from "@/lib/store-app";
import { friendlyError } from "@/lib/plain-error";
import { Warning } from "@/components/organisms/voice/choose/ModelRow";
import { VoiceNotRead } from "@/components/organisms/voice/choose/VoiceNotRead";
import { useVoiceReadsThatFailed } from "@/state/server-data/voice";
import { SetupList, type SetupRow } from "@/components/organisms/voice/choose/SetupList";
import { cancelDownload, removeModel, useLocalVoice, useVoiceServices } from "@/components/organisms/voice/choose/services";
import { dropDraft, useDraftLivesWithItsPage, useUnsavedPresetOpen } from "@/components/organisms/voice/presets/draft";
import { downloadWhatItMisses, isDownloadingFor } from "@/components/organisms/voice/presets/part-list";
import { takeTheCalls } from "@/components/organisms/voice/presets/PresetPage";
import { usePresetChanges, usePresetsAsSavedNow } from "@/components/organisms/voice/presets/preset-calls";
import { FunnelLater, FunnelNext, StepFrame } from "./FunnelSteps";
import { TourTako } from "./TourTakos";

interface SavedHere { preset: WirePreset; madeFrom: string }

function rowsOf({ builtIn, own }: VoicePresets, savedHere: readonly SavedHere[]): SetupRow[] {
  const asSavedNow = (saved: SavedHere): WirePreset => own.find(({ id }) => id === saved.preset.id) ?? saved.preset;
  const savedBefore = own.filter(({ id }) => !savedHere.some((saved) => saved.preset.id === id));
  return [
    ...builtIn.filter(({ needs }) => !needs.some((need) => need.kind === "cannot-run")).flatMap((preset): SetupRow[] => [
      { preset, isBuiltIn: true },
      ...savedHere.filter(({ madeFrom }) => madeFrom === preset.id).map((saved) => ({ preset: asSavedNow(saved), isBuiltIn: false })),
    ]),
    ...savedBefore.map((preset) => ({ preset, isBuiltIn: false })),
  ];
}

export function VoiceStep({ onNext }: { onNext: () => void }) {
  const services = useVoiceServices() ?? [];
  const local = useLocalVoice();
  const [savedHere, setSavedHere] = useState<readonly SavedHere[]>([]);
  const { presets, offers } = usePresetsAsSavedNow();
  const notRead = useVoiceReadsThatFailed();
  const { use } = usePresetChanges();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  useDraftLivesWithItsPage();
  const changeIsOpen = useUnsavedPresetOpen();
  const rows = presets ? rowsOf(presets, savedHere) : [];
  const preset = rows.find((row) => row.preset.id === picked)?.preset;
  const ready = preset !== undefined && !changeIsOpen && preset.needs.every((need) => need.kind === "download" || need.kind === "agent");

  const carryOn = async () => {
    if (!preset) return;
    setBusy(true);
    setTrouble(null);
    try {
      const refusal = await takeTheCalls(preset, use, isDownloadingFor(preset, local?.models ?? []));
      if (refusal) return setTrouble(refusal);
      onNext();
    } catch (cause) {
      setTrouble(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    dropDraft();
    for (const { id, state } of local?.models ?? []) {
      if (state.phase === "downloading") void cancelDownload(id).then(() => removeModel(id)).catch(() => undefined);
    }
    onNext();
  };

  return (
    <div className="contents" onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); skip(); } }}>
      <StepFrame art={<TourTako look="mic" />} title={t("voice.setup.title")} sub={t("voice.setup.lead")} wide headStaysPut
        footer={<>
          {trouble && <p role="alert" className="m-0 text-[13px] leading-[18px]"><Warning>{trouble}</Warning></p>}
          <FunnelNext data-voice-continue="" disabled={!ready} busy={busy} onClick={() => void carryOn()}>{t("voice.setup.continue")}</FunnelNext>
          <FunnelLater data-voice-skip="" onClick={skip}>{t("voice.setup.skip")}</FunnelLater>
        </>}>
        {notRead.nothingToShow ? <VoiceNotRead block="voice-setup-unread" onTryAgain={notRead.askAgain} /> : <SetupList rows={rows} presets={presets} offers={offers} services={services} picked={picked}
          onPick={(id) => whenMayLeave(() => { setTrouble(null); setPicked(id); })}
          onSaved={(saved, madeFrom) => {
            setSavedHere((before) => [...before, { preset: saved, madeFrom }]);
            setPicked(saved.id);
            if (!phoneApp()) downloadWhatItMisses(saved).catch((cause) => setTrouble(friendlyError(cause)));
          }} />}
      </StepFrame>
    </div>
  );
}
