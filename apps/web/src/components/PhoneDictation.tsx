import { isValidElement, type CSSProperties, type ReactNode, type RefObject } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { NoRecognizerNote, type DictationPhase } from "@/lib/use-composer-dictation";
import { voiceShortcutLabel } from "@/lib/voice-input/shortcut";
import { Mic } from "../icons";
import { CARD_ACTION, ChatErrorCard } from "./ChatErrorBanner";
import { ComposerStopButton } from "./ComposerSendButton";
import { ELEVATED_FLOAT } from "./elevated";
import { Icon } from "./Icon";
import { OpenVoiceSettings } from "./OpenVoiceSettings";

export function PhoneMicControls({ recording, phase, micTakesCallButtonPlace, micPlace, springsIn, comesBack, startedWithEmptyDraft, stoppable, stopForMic, look, slotFill, slotInk, buttonRef, focused, onToggle, onDiscard, onStop }: {
  recording: boolean;
  phase: DictationPhase;
  micTakesCallButtonPlace: boolean;
  micPlace: string;
  springsIn: boolean;
  comesBack: boolean;
  startedWithEmptyDraft: boolean;
  stoppable: boolean;
  stopForMic: boolean;
  look: { className: string; style?: CSSProperties };
  slotFill: string;
  slotInk: string;
  buttonRef: RefObject<HTMLButtonElement | null>;
  focused: RefObject<boolean>;
  onToggle(): void;
  onDiscard(): void;
  onStop(): void;
}) {
  return (
    <>
      {recording && (
        <button type="button" onClick={onDiscard} data-composer-discard="" aria-label={t("composer.dictation.discard")} title={t("composer.voice.cancelHint")}
          className={cn("composer-press flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink", startedWithEmptyDraft && "composer-mic-in")}>
          <Icon name="close" size={16} />
        </button>
      )}
      {micTakesCallButtonPlace && !stoppable && <span aria-hidden="true" data-mic-spacer="" className="size-8 shrink-0" />}
      {stopForMic ? <ComposerStopButton onStop={onStop} accent={micTakesCallButtonPlace} inverse={micTakesCallButtonPlace} fill={slotFill} ink={slotInk} plain={!micTakesCallButtonPlace} compact={false} /> : (
        <button
          key={micPlace}
          ref={buttonRef}
          type="button"
          onFocus={() => { focused.current = true; }}
          onBlur={() => { focused.current = false; }}
          onClick={onToggle}
          data-voice-mic={recording ? "done" : "start"}
          disabled={phase === "finishing"}
          aria-label={recording ? t("composer.dictation.stop") : t("composer.dictation.start")}
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full",
            springsIn && "composer-mic-in",
            comesBack && "composer-mic-back",
            recording ? cn("composer-press", look.className) : micTakesCallButtonPlace ? "composer-press bg-ink text-app hover:opacity-90" : "text-ink-secondary hover:bg-raised hover:text-ink",
          )}
          style={recording ? look.style : undefined}
          title={recording ? t("composer.voice.stopHint", { key: voiceShortcutLabel() }) : t("composer.voice.hint", { key: voiceShortcutLabel() })}
        >
          {recording ? <Icon name="check" size={16} /> : <Mic size={16} strokeWidth={1.75} absoluteStrokeWidth className="[&_rect]:fill-current" />}
        </button>
      )}
    </>
  );
}

export function PhoneDictationError({ error, onDismiss }: { error: ReactNode; onDismiss(): void }) {
  return (
    <div className="pointer-events-auto mb-2 w-full" data-speech-note=""
      onClickCapture={(event) => { if ((event.target as Element).closest?.("[data-open-voice-settings],[data-open-system-settings]")) onDismiss(); }}>
      {isValidElement(error) && error.type === NoRecognizerNote ? (
        <ChatErrorCard tone="warning" icon="mic" title={t("composer.voice.unavailableTitle")} onDismiss={onDismiss}
          actions={<OpenVoiceSettings labelKey="composer.voice.chooseService" className={CARD_ACTION} />}>
          <p dir="auto" className="text-ink-secondary">{error}</p>
        </ChatErrorCard>
      ) : (
        <ChatErrorCard tone="warning" icon="mic" title={error} onDismiss={onDismiss} />
      )}
    </div>
  );
}

export function PhoneTidyingNote() {
  return (
    <div role="status" data-voice-tidying="" className={cn("pointer-events-auto mb-2 w-fit rounded-full px-2.5 py-1.5 text-[12px] leading-4 text-ink/56", ELEVATED_FLOAT)}>
      {t("composer.voice.tidying")}
    </div>
  );
}
