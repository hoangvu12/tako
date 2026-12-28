import { useSyncExternalStore } from "react";
import { Loader2, Square } from "@/icons";

import { speaker, type SpeechSnapshot } from "@/lib/tts";
import type { ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import { IconButton } from "@/components/atoms/IconButton";
import { ACTION_ICON, MESSAGE_ACTION_TOUCH } from "./MessageActions";

type SpeakArgs = {
  text: string;
  botId?: string;
  messageId: string;
  voiceId?: string;
  tts: ConfigStatus["tts"];
  localVoice: boolean;
};

const followSpeech = (changed: () => void) => speaker.subscribe(changed);

export function useSpeechOf(messageId: string): SpeechSnapshot["status"] {
  const status = () => speaker.state.messageId === messageId ? speaker.state.status : "idle";
  return useSyncExternalStore(followSpeech, status, status);
}

export function useSpeakAction({ text, botId, messageId, voiceId, tts, localVoice }: SpeakArgs) {
  const status = useSpeechOf(messageId);
  const standIn = tts?.standIn === "system";
  const configured = localVoice || standIn || Boolean(tts?.configured);
  const ready = localVoice || standIn || (configured && Boolean(voiceId || tts?.voice || tts?.provider === "system"));
  const mine = status !== "idle";
  const preparing = status === "preparing";
  const label = !configured
    ? t((tts?.provider ?? "elevenlabs") === "elevenlabs" ? "chat.speak.needsKey" : "chat.speak.needsSetup")
    : !ready
      ? t("chat.speak.needsVoice")
    : mine
      ? t("chat.speak.stop")
      : t("chat.speak.read");
  const toggle = () => {
    if (mine) return speaker.stop();
    void speaker.speak(text, { botId, messageId, voiceId });
  };
  return { ready, mine, preparing, label, toggle };
}

export function StopSpeakingButton(args: SpeakArgs) {
  const { ready, preparing, label, toggle } = useSpeakAction(args);
  return (
    <IconButton label={label} square size="tight" onClick={toggle} disabled={!ready} className={MESSAGE_ACTION_TOUCH}>
      {preparing ? <Loader2 {...ACTION_ICON} className="animate-spin text-accent" /> : <Square {...ACTION_ICON} className="fill-current text-accent" />}
    </IconButton>
  );
}
