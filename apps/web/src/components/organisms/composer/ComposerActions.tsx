import { Icon } from "@/components/atoms/icons/Icon";
import { useOnCall } from "@/lib/call";
import { cn } from "@/lib/cn";
import { useDraftPart } from "@/lib/drafts";
import { composerStopEnabled, voiceCallsEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { sendKeyLabel, type SendKey } from "@/lib/send-key";
import { useStopPress } from "@/lib/stop-turn";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot, type Task } from "@/state/store";
import { BoxCallButton } from "./BoxCallButton";
import { BoxMic } from "./BoxMic";
import { ComposerContextRing } from "./ComposerContextRing";
import { ComposerSendButton, ComposerStopButton, FollowUpKeyHint } from "./ComposerSendButton";
import { sendLabels, type slotColors } from "./composer-simple";
import type { useBoxDictation } from "./use-box-dictation";
import { hasWords, wordsOf } from "./use-composer-field";
import { useGlyphSwap, type SlotGlyph } from "./use-glyph-swap";
import { useSlotHandoff } from "./use-slot-handoff";

function LeavingGlyph({ glyph, ink }: { glyph: SlotGlyph; ink: string }) {
  return (
    <span aria-hidden="true" data-composer-glyph-ghost className="pointer-events-none absolute bottom-0 right-0 z-[1] flex size-7 items-center justify-center" style={{ color: ink }}>
      <Icon name={glyph} variant="filled" size={16} className="composer-glyph-out" />
    </span>
  );
}

export function ComposerActions({ bot, draftId, contextOf, slot, take, sendKey, isPhoneLayout, isOwnRow, isLocked, hasAttachments, isHeld, waitsForUpload, steers, keyHintId, onSend, onStop }: {
  bot: Bot | undefined;
  draftId: string;
  contextOf: Task | undefined;
  slot: ReturnType<typeof slotColors>;
  take: ReturnType<typeof useBoxDictation>;
  sendKey: SendKey;
  isPhoneLayout: boolean;
  isOwnRow: boolean;
  isLocked: boolean;
  hasAttachments: boolean;
  isHeld: boolean;
  waitsForUpload: boolean;
  steers: boolean;
  keyHintId: string | undefined;
  onSend: (alternate: boolean) => void;
  onStop: () => void;
}) {
  const { state } = useStore();
  const onCall = useOnCall();
  const stopPressed = Boolean(useStopPress(bot?.threadId));
  const hasContent = useDraftPart(draftId, hasWords) || hasAttachments, isSending = isHeld && !hasContent && !isLocked;
  const givesRoomToWords = useDraftPart(draftId, (text) => phoneApp() && wordsOf(text) !== "");
  const busy = Boolean(bot?.busy), filled = hasContent || isSending;
  const restsOnCall = !filled && !take.running;
  const works = busy || Boolean(bot?.waitingForTeammates && !bot.waitingOnStarted);
  const stops = works && !stopPressed && !isLocked && restsOnCall && composerStopEnabled(state.config);
  const calls = voiceCallsEnabled() && bot !== undefined, calling = calls && onCall === bot.id;

  const glyph: SlotGlyph | null = isPhoneLayout || calling || isLocked ? null
    : isSending ? "arrow-up"
    : hasContent ? (busy && !steers ? null : "arrow-up")
    : restsOnCall && calls ? "waveform" : null;
  const { marks, leaving } = useGlyphSwap({ shape: `${filled}|${isSending}|${restsOnCall}`, glyph, held: isSending });
  const actionsRef = useSlotHandoff(isPhoneLayout);
  const names = sendLabels({ busy, canSteer: steers, name: bot?.name ?? t("composer.busy.theBot"), sendLabel: sendKeyLabel(sendKey) });
  const round = { fill: slot.fill, ink: slot.ink, plain: isPhoneLayout };

  return (
    <div ref={actionsRef} data-composer-actions {...marks} className={cn("relative flex items-center", isPhoneLayout ? "gap-1" : "gap-2", isOwnRow && "ml-auto")}>
      {keyHintId && hasContent && <FollowUpKeyHint id={keyHintId} enter={steers ? "steer" : "queue"} sendKey={sendKey} />}
      {contextOf && !givesRoomToWords && <ComposerContextRing key={contextOf.threadId} threadId={contextOf.threadId} usage={contextOf.usage} hiddenUnderDictation={take.phase === "listening"} />}
      {!isLocked && <BoxMic phase={take.phase} startedAt={take.startedAt} levels={take.levels} onCall={onCall !== null} narrowLayout={isPhoneLayout} buttonRef={take.micRef} onPress={take.toggle} />}
      {restsOnCall && (stops ? <ComposerStopButton onStop={onStop} {...round} />
        : calls ? <BoxCallButton bot={bot} onCall={calling} {...round} />
        : <span aria-hidden="true" data-round-spacer="" className={cn("shrink-0", isPhoneLayout ? "size-8" : "size-7")} />)}
      {!restsOnCall && !isLocked && (
        <ComposerSendButton compact={!isPhoneLayout} waits={!isSending && busy && !steers && !phoneApp()} label={names.label} title={names.title} look={slot.button}
          disabled={(isSending && !isPhoneLayout) || waitsForUpload || !filled} onSend={(alternate) => { if (!isSending) onSend(alternate); }} holdAlternate={busy && (isPhoneLayout || phoneApp())} />
      )}
      {leaving && <LeavingGlyph key={leaving.key} glyph={leaving.glyph} ink={slot.ink} />}
    </div>
  );
}
