import { useContext, useRef } from "react";

import { Mic, RefreshCw, Square } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { PlatformContext } from "@/mobile/platform";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { AskCard } from "@/components/organisms/message-cards/AskCard";
import { clock } from "@/components/organisms/voice/VoiceNoteBubble";
import { Warning } from "../../choose/ModelRow";
import { NoMicrophone, type useSentence } from "../ReadASentence";
import { isUnderWay, type Recording } from "../recording";
import { LiveWave } from "../Wave";

export function ReadCard({ sentence: { sentence, language, another }, recording: { take, start, stop }, isSending, warning, onBack, onFile }: {
  sentence: ReturnType<typeof useSentence>;
  recording: Recording;
  isSending: boolean;
  warning: string | null;
  onBack?: () => void;
  onFile(file: File): void;
}) {
  const isNarrow = useContext(PlatformContext) !== null, picker = useRef<HTMLInputElement>(null);
  const heard = take.phase === "recording" || take.phase === "recorded" ? take : { levels: [], seconds: 0 };
  const isBusy = isUnderWay(take) || (isSending && take.phase === "recorded"), counts = take.phase === "opening" || take.phase === "counting";
  return (
    <AskCard ariaLabel={t("voice.own.read")} title={t("voice.own.read")}
      meta={<IconButton size="row" look="quiet" label={t("voice.own.anotherSentence")} disabled={isBusy || isSending} onClick={another} className="-me-1.5 -mt-1"><RefreshCw size={14} /></IconButton>}
      footer={
        <div data-voice-own-recorder={take.phase} className={cn("flex min-h-9 w-full items-center justify-end touch:min-h-11", isBusy ? "gap-3" : "gap-2")}>
          <span role="status" className={counts ? "min-w-0 flex-1 text-body text-ink-secondary" : "sr-only"}>{counts ? t("voice.own.getReady") : take.phase === "recording" ? t("voice.own.pressStop") : ""}</span>
          {isBusy && !counts && <span className="min-w-0 flex-1"><LiveWave size={isNarrow ? "narrow-card" : "card"} moments={heard.levels} /></span>}
          {isBusy && <span className="shrink-0 text-label tabular-nums text-ink-secondary">{take.phase === "counting" ? take.left : clock(heard.seconds)}</span>}
          {onBack && !isBusy && <span className="-ms-4 me-auto"><Button size="card" look="quiet" disabled={isSending} onClick={onBack}>{t("voice.own.back")}</Button></span>}
          <input ref={picker} type="file" accept="audio/*,video/*" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) onFile(file);
          }} />
          {!isBusy && <Button size="card" busy={isSending} onClick={() => picker.current!.click()}>{t("voice.own.chooseFile")}</Button>}
          <Button look={counts ? "secondary" : "primary"} size="card" icon={isBusy ? <Square fill="currentColor" /> : <Mic />} busy={isBusy && isSending} disabled={!isBusy && isSending} aria-disabled={counts || undefined}
            onClick={isBusy ? stop : start}>{t(isBusy ? "chat.stop" : "voice.own.record")}</Button>
        </div>
      }>
      <div className="flex flex-col gap-3">
        <p lang={language} className="m-0 text-pretty text-title text-ink">{sentence}</p>
        {take.phase === "no-microphone" ? <NoMicrophone why={take.why} /> : warning && <span className="text-label"><Warning>{warning}</Warning></span>}
      </div>
    </AskCard>
  );
}
