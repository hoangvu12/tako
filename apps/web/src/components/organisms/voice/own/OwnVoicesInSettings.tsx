import { useState } from "react";

import { AudioLines } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { useOwnVoices } from "@/state/server-data/own-voices";
import { useOfferedParts } from "@/state/server-data/voice";
import { Pressable } from "@/components/atoms/Pressable";
import { rowCls, rowEndCls, RowText } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { WindowPresence } from "@/components/molecules/Window";
import { AddVoice } from "./AddVoice";
import { DashedPlus, HearOwnVoice, OwnVoiceMenu, whoSpeaksWith } from "./OwnVoiceRows";

export function OwnVoicesInSettings() {
  const aModelCopiesVoices = useOfferedParts().value?.speaks.some(({ models }) => models.some(({ onComputer }) => onComputer?.copiesVoices)) ?? false;
  const { value } = useOwnVoices({ isWanted: aModelCopiesVoices }), saidInChat = useMainBot()?.threadId;
  const [isAdding, setAdding] = useState(false);
  if (!value) return null;
  return (
    <Card label={t("voice.own.title")} data-settings-block="voice-own">
      {value.voices.map((voice) => (
        <div key={voice.id} data-voice={voice.id} className={cn(rowCls, "gap-x-3")}>
          <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary"><AudioLines size={15} aria-hidden="true" /></span>
          <RowText title={voice.name} hint={whoSpeaksWith(voice)} />
          <span className={cn(rowEndCls, "gap-1")}>
            <OwnVoiceMenu voice={voice} />
            <HearOwnVoice voice={{ id: voice.id, name: voice.name, saidInChat }} />
          </span>
        </div>
      ))}
      <Pressable look="row" data-voice-own-add="" onClick={() => setAdding(true)} className={cn(rowCls, "gap-x-3")}>
        <DashedPlus />
        <RowText title={t("voice.own.add")} hint={t("voice.own.addHint")} />
      </Pressable>
      <WindowPresence>{isAdding && <AddVoice key="add" onClose={() => setAdding(false)} />}</WindowPresence>
    </Card>
  );
}
