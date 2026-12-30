import { useEffect, useState } from "react";

import type { OwnVoiceCard, OwnVoiceWork } from "../../../../../../../../packages/shared/own-voices";
import { namingBots } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { ApiError } from "@/state/api";
import { useOwnVoices, useWorkOfVoice } from "@/state/server-data/own-voices";
import { useVoicesInUseOnTheBotsComputer } from "@/state/server-data/voice";
import { useStore } from "@/state/store";
import { Badge } from "@/components/atoms/Badge";
import { Button } from "@/components/atoms/Button";
import { TextButton } from "@/components/atoms/TextButton";
import { Problem } from "@/components/molecules/Problem";
import { WindowPresence } from "@/components/molecules/Window";
import { EventRow } from "@/components/organisms/chat/EventRow";
import { AskCard } from "@/components/organisms/message-cards/AskCard";
import { UndoSlot } from "@/components/organisms/message-cards/UndoSlot";
import { Warning } from "../../choose/ModelRow";
import { useAct } from "../act";
import { AddVoice, type OwnStep } from "../AddVoice";
import { soundOfRecording, useHowItSounds, type Ready } from "../Finished";
import { MiniPlayer } from "../MiniPlayer";
import { usePlayer } from "../player";
import { VoiceRow } from "./VoiceRow";

type Result = Extract<OwnVoiceCard, { show: "result" }>;

const finished = (work: OwnVoiceWork | null | undefined): Ready | null => (work?.state.phase === "ready" && work.recording ? { ...work, recording: work.recording, state: work.state } : null);

function useCallsWith(voice: string, isInUse: boolean): { known: boolean; cantSpeak?: string } {
  const { value, failed } = useVoicesInUseOnTheBotsComputer(isInUse), own = value?.inUse?.own;
  return { known: value !== undefined || failed, ...(own && !(own.canSpeak && own.voices.some(({ id }) => id === voice)) ? { cantSpeak: own.model } : {}) };
}

export function ResultCard({ card, threadId, messageId }: { card: Result; threadId: string; messageId: string }) {
  const { value, onCard, soundOf } = useOwnVoices({ onBotsComputer: true }), voice = value?.voices.find(({ id }) => id === card.voice);
  const { value: work, failed } = useWorkOfVoice(voice?.id ?? null), ready = finished(work), knowsHowItWasMade = ready !== null || failed;
  const { sound, tryAgain } = useHowItSounds(voice, threadId), player = usePlayer();
  useEffect(() => player.stop, [voice?.id, voice?.madeAt]);
  const using = useAct(), recordingAgain = useAct(), [opened, setOpened] = useState<{ step: OwnStep; work: Ready } | null>(null);
  const open = (step: OwnStep) => { player.stop(); setOpened({ step, work: ready! }); };
  const { state, dispatch } = useStore(), bot = state.bots.find(({ id }) => id === card.forBot.botId), inUse = bot?.voices?.own === card.voice, { known, cantSpeak } = useCallsWith(card.voice, inUse), place = onCard({ threadId, messageId });
  if (value && !voice) return <VoiceRow name={card.name} summary={t("voice.own.wasDeleted")} tone="closed" />;

  const name = voice?.name ?? card.name, isRead = ready?.recording.read ?? true, { used } = card;
  const undo = () => using.act(() => place.undo().catch((cause: unknown) => { throw cause instanceof ApiError && cause.body?.code === "changed-since" ? new Error(t("automations.card.changedSince")) : cause; }));
  return (
    <div className="flex w-full flex-col gap-4">
      <AskCard ariaLabel={name} title={name}
        footer={
          <div className="flex w-full flex-wrap items-center gap-3">
            <span className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-label text-ink-secondary">
              <span>{t("voice.own.soundsOff")}</span>
              {!knowsHowItWasMade ? null : isRead
                ? <TextButton look="accent" busy={recordingAgain.isBusy} onClick={() => { player.stop(); void recordingAgain.act(place.recordAgain); }}>{t("voice.own.recordAgain")}</TextButton>
                : <TextButton look="accent" onClick={() => open("another-take")}>{t("voice.own.anotherTake")}</TextButton>}
              {!isRead && ready!.state.words !== null && <TextButton look="accent" onClick={() => open("the-text")}>{t("voice.own.fixText")}</TextButton>}
            </span>
            {bot && (
              <span className="ms-auto flex min-h-9 items-center touch:min-h-11">
                {inUse && cantSpeak ? <Button size="card" onClick={() => dispatch(openSettings("voice"))}>{t("voice.own.changeModel")}</Button>
                  : inUse ? known && <Badge tone="success">{t("voice.own.inUse")}</Badge>
                  : <Button look="primary" size="card" busy={using.isBusy} onClick={() => void using.act(place.use)}>{t("voice.own.useFor", { bot: bot.name })}</Button>}
              </span>
            )}
          </div>
        }>
        <div className="flex flex-col gap-3">
          <MiniPlayer id="copy" name={t("voice.own.theCopy")} line={t("voice.own.sampleSays")} sound={sound} player={player} onTryAgain={tryAgain} isMain isInChat />
          {(ready || voice?.recording !== null) && <MiniPlayer id="recording" name={t("voice.own.theRecording")} sound={ready && soundOfRecording(ready, soundOf)} player={player} isInChat />}
          {cantSpeak && <span className="text-label"><Warning>{t("voice.own.cantSpeak", { model: cantSpeak, voices: t("voice.own.quoted", { voice: name }) })}</Warning></span>}
          <Problem>{using.trouble ?? recordingAgain.trouble}</Problem>
        </div>
      </AskCard>
      {used && <EventRow botId="" line={namingBots("voice.own.changedFor", [{ botId: card.forBot.botId, name: bot?.name ?? card.forBot.name }], { icon: { kind: "glyph", name: "waveform" } })}
        beside={<UndoSlot undone={used.undone === true} undoing={using.isBusy} onUndo={inUse && !used.undone ? undo : undefined} roomKept />} />}
      <WindowPresence>{opened && <AddVoice beginsAt={{ ...opened, saidInChat: threadId }} onClose={() => setOpened(null)} />}</WindowPresence>
    </div>
  );
}
