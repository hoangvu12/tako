import { useState } from "react";

import type { Hears, VoicePresets } from "../../../../../../../packages/shared/voice-presets";
import { Smartphone } from "@/icons";
import { useThisDeviceTake } from "@/lib/dictation/this-device";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { setVoicePrefs, useVoicePrefs } from "@/lib/voice-input/prefs";
import { useSubPage } from "@/components/molecules/sub-page";
import { secondLine } from "@/components/organisms/voice/choose/ModelRow";
import { downloadModel, serviceName, useVoiceSettings, type KeyedServiceId, type ServiceId } from "@/components/organisms/voice/choose/services";
import { servicePage } from "@/components/organisms/voice/choose/VoicePages";
import type { MixOnTheWire } from "./HearsRow";
import { DictationRowShell, ListedPartRow } from "./ListedPartRow";
import { PartList, type FollowsCalls, type ThisPhone } from "./PartList";
import { fileToDownloadFor, type PartPick } from "./part-list";

const NBSP = "\u00a0";
const isSame = (one: Hears, two: Hears): boolean => one.from === two.from && one.model === two.model;

function withItsService(from: ServiceId, model: string | undefined): string | undefined {
  const service = serviceName(from);
  return !model || from === "local" || model.startsWith(service) ? model : `${service} ${model}`;
}

export function DictationHears({ presets, besideALiveVoice }: { presets: VoicePresets | null; besideALiveVoice: boolean }) {
  const { voice, save } = useVoiceSettings();
  const { open } = useSubPage();
  const [pickTrouble, setPickTrouble] = useState<string | null>(null);
  const thisPhoneListens = useThisDeviceTake() !== null, { dictateThrough } = useVoicePrefs(), onThisPhone = thisPhoneListens && dictateThrough === "this-device";
  const own = voice?.dictationHears ?? null, read = presets?.dictation, now = read?.now ?? null, offers = read?.offers ?? [];
  const hears = own ?? now?.hears;
  const asTheServerSeesIt = now && hears && isSame(now.hears, hears) ? now : null;
  const inUse = presets ? [...presets.builtIn, ...presets.own].find(({ id }) => id === presets.inUse) : undefined;
  const callsUseALiveVoice = inUse !== undefined && "live" in inUse.parts;
  const picked = (pick: Hears | null) => {
    setPickTrouble(null);
    if (thisPhoneListens) setVoicePrefs({ dictateThrough: "service" });
    void save({ dictationHears: pick }).catch((cause: unknown) => setPickTrouble(friendlyError(cause)));
  };
  const followsCalls: FollowsCalls | undefined = callsUseALiveVoice ? undefined
    : { picked: own === null, hears: read?.callsHear && withItsService(read.callsHear.from, read.callsHear.name), onPick: () => picked(null) };
  const thisPhone: ThisPhone | undefined = thisPhoneListens ? { picked: onThisPhone, onPick: () => setVoicePrefs({ dictateThrough: "this-device" }) } : undefined;
  const onPick = ({ from, model }: PartPick) => picked({ from, ...(model ? { model } : {}) } as Hears);
  const pickAndDownload = (pick: PartPick) => {
    onPick(pick);
    const missing = fileToDownloadFor(offers, pick);
    if (missing) void downloadModel(missing).catch((cause: unknown) => setPickTrouble(friendlyError(cause)));
  };
  const toItsKey = (service: KeyedServiceId) => { const page = servicePage(service); open(page.id, page.title); };
  const title = t("voice.services.dictation");

  if (onThisPhone) {
    return (
      <DictationRowShell besideALiveVoice={besideALiveVoice} hint={secondLine(t("dictation.thisPhone.hint"))}>
        <PartList part="hears" title={title} offers={offers} picked={hears ?? { from: null }} followsCalls={followsCalls} thisPhone={thisPhone}
          mark={<Smartphone size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />} value={t("mobile.settings.phone")} onPick={pickAndDownload} />
      </DictationRowShell>
    );
  }
  if (!hears) {
    const nothingHears = !presets ? undefined : t(callsUseALiveVoice ? "voice.dictation.ownHears" : "voice.parts.noHearing");
    return (
      <DictationRowShell besideALiveVoice={besideALiveVoice} hint={secondLine(NBSP)} warning={pickTrouble ?? nothingHears}>
        <PartList part="hears" title={title} offers={offers} picked={{ from: null }} followsCalls={followsCalls} thisPhone={thisPhone}
          mark={null} value={t(followsCalls ? "voice.dictation.sameAsCalls" : "model.choose")} onPick={pickAndDownload} />
      </DictationRowShell>
    );
  }
  const name = asTheServerSeesIt?.name;
  const hint = callsUseALiveVoice ? t("voice.dictation.ownHears") : name ? t("voice.dictation.hearsHint", { model: withItsService(hears.from, name)! }) : NBSP;
  const asAPreset: MixOnTheWire = {
    id: "dictation", runs: "in-tako", parts: { hears, thinks: { by: "tako" }, speaks: { from: "local" } },
    models: name ? { hears: name } : { hears: offers.find(({ from }) => from === hears.from)?.models.find(({ id }) => id === hears.model)?.name ?? serviceName(hears.from) },
    needs: asTheServerSeesIt?.needs ?? [],
  };
  return <ListedPartRow part="hears" preset={asAPreset} offers={offers} onPick={onPick} onAddKey={toItsKey} dictation={{ followsCalls, thisPhone, hint, besideALiveVoice, ...(pickTrouble ? { pickTrouble: { why: pickTrouble, forget: () => setPickTrouble(null) } } : {}) }} />;
}
