import { useState } from "react";

import { VOICE_SERVICE_IDS, type DictationServiceId, type Voice, type VoiceServiceId, type VoiceServiceStatus } from "../../../../../packages/shared/voice-services";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { SetupList } from "../voice/choose/SetupList";
import { saveVoiceSettings, serviceName, speaks, useLocalVoice, useServiceVoices, useVoiceServices, type CallChoice } from "../voice/choose/services";
import { PRIMARY, SECONDARY, StepFrame } from "./FunnelSteps";
import { TourTako } from "./TourTakos";

type CallService = VoiceServiceStatus & { id: VoiceServiceId };
const holdsCalls = (service: VoiceServiceStatus): service is CallService => service.calls && (VOICE_SERVICE_IDS as readonly string[]).includes(service.id);

export function VoiceStep({ onNext }: { onNext: () => void }) {
  const { state, dispatch } = useStore();
  const services = (useVoiceServices() ?? []).filter(holdsCalls);
  const local = useLocalVoice();
  const [chosen, setChosen] = useState<CallChoice | null>(null);
  const [voices, setVoices] = useState<Partial<Record<VoiceServiceId, string>>>({});
  const picked = chosen ?? services[0]?.id ?? "local";
  const service = services.find((one) => one.id === picked);
  const language = state.config?.voice?.language ?? "auto";
  const list = useServiceVoices(service?.configured ? service.id : null);
  const offered = list && "voices" in list ? list.voices.filter((voice) => speaks(voice, language)) : [];
  const ready = service ? service.configured : local !== null && local.model.phase !== "missing" && local.model.phase !== "failed";

  const carryOn = () => {
    const voice = service && voices[service.id];
    if (service && voice) for (const bot of state.bots) dispatch({ type: "updateBot", botId: bot.id, patch: { voices: { ...bot.voices, [service.id]: voice } } });
    const agentNeeded = picked === "elevenlabs";
    const dictation = !service ? "local" : service.dictation ? (service.id as DictationServiceId) : undefined;
    void saveVoiceSettings({ ...(agentNeeded ? {} : { callService: picked }), ...(dictation ? { dictationService: dictation } : {}) }).catch(() => undefined);
    onNext();
  };

  const willUse = !ready ? t("voice.setup.later")
    : picked === "local" ? (local?.model.phase === "downloading" ? t("voice.local.goesOn") : t("voice.setup.willUseLocal"))
      : picked === "elevenlabs" ? t("voice.settings.setup.dictationFirst", { service: serviceName(picked) })
        : service?.dictation ? t("voice.setup.willUse", { service: serviceName(picked) }) : t("voice.settings.setup.callsWillUse", { service: serviceName(picked) });

  return (
    <StepFrame art={<TourTako look="laptop" />} title={t("voice.setup.title")} sub={t("voice.setup.lead")} wide
      footer={<>
        {ready
          ? <button type="button" data-primary="" data-voice-continue="" onClick={carryOn} className={PRIMARY}>{t("voice.setup.continue")}</button>
          : <button type="button" data-voice-skip="" onClick={onNext} className={SECONDARY}>{t("voice.setup.skip")}</button>}
        <p className="min-h-[18px] text-center text-[13px] leading-[18px] text-ink-secondary">{willUse}</p>
      </>}>
      <SetupList services={services} local={local} picked={picked} onPick={setChosen}
        pickedServiceVoices={offered} voice={(service && voices[service.id]) ?? ""} onVoice={(voice: Voice) => service && setVoices({ ...voices, [service.id]: voice.id })} />
    </StepFrame>
  );
}
