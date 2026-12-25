import type { CallTrouble } from "../../../../../packages/shared/voice-call";
import { spokenProgressOf } from "../../../../../packages/shared/spoken-progress";
import { callLanguageFor, callSpeedFor } from "@/components/bot-panel/voice-prefs";
import { currentTaskBot, visibleMessages, type Bot } from "@/state/store";
import { factsFor } from "../voice-call/facts";
import { ACCOUNT_VOICE, callPrefs, voiceForBot } from "../voice-call/prefs";
import { VoiceCallSession, type CallErrorKind, type CallPhase } from "../voice-call/session";
import { voiceVocabulary } from "../voice-input/vocabulary";
import { callChat, watchCallChat } from "./chat";
import { CallFailed, type CallHost, type OpenSound } from "./link";
import { MIC_TROUBLE } from "./microphone";
import { t } from "../i18n";

const TROUBLE: Record<CallErrorKind, CallTrouble> = {
  ...MIC_TROUBLE,
  "voice-failed": "service",
  "voice-missing": "nothing-set-up",
  unsupported: "nothing-set-up",
  unreachable: "network",
};

const SHOWN_AS: Record<Exclude<CallPhase, "connecting" | "error">, Parameters<CallHost["phase"]>[0]> = {
  listening: "your-turn",
  hearing: "person",
  thinking: "quiet",
  speaking: "bot",
};

/** What is heard and what is read out, as the turns of a call. */
function turnsOf(host: CallHost) {
  let count = 0;
  let person: string | null = null;
  let bot: { id: string; text: string; line: string } | null = null;
  const next = (who: string) => `${who}-${count += 1}`;
  const settlePerson = (text: string) => {
    if (person || text) host.words({ id: person ?? next("person"), who: "person", text, final: true });
    person = null;
  };
  return {
    said: settlePerson,
    show: (heard: string, line: string) => {
      if (heard) host.words({ id: person ??= next("person"), who: "person", text: heard, final: false });
      else settlePerson("");
      if (line === (bot?.line ?? "")) return;
      if (line) {
        bot = { id: bot?.id ?? next("bot"), text: bot ? `${bot.text} ${line}` : line, line };
        host.words({ id: bot.id, who: "bot", text: bot.text, final: false });
      } else {
        host.words({ id: bot!.id, who: "bot", text: bot!.text, final: true });
        bot = null;
      }
    },
  };
}

const voiceOf = (botId: string) => {
  const voice = voiceForBot(botId);
  return voice === ACCOUNT_VOICE ? "af_heart" : voice;
};

/** The voice on this computer: it hears a turn, the bot answers in the chat, the answer is read out. */
export const openTurnsSound: OpenSound = async (host, _started, muted) => {
  const store = callChat();
  const { botId, threadId } = host.target;
  const botNow = (): Bot | undefined => {
    const bot = store?.state().bots.find(({ id }) => id === botId);
    return bot && currentTaskBot(bot.threadId === threadId ? bot : { ...bot, messages: [] }, threadId);
  };
  const bot = botNow();
  if (!store || !bot) throw new CallFailed("service");
  const { bots, config } = store.state();
  const spoken = config?.voice?.language;
  const turns = turnsOf(host);
  const session = new VoiceCallSession(
    { id: botId, threadId },
    {
      send: (text, callId) => {
        turns.said(text);
        store.dispatch({ type: "send", botId, threadId, text, voiceCall: { callId } });
      },
      decide: (requestId, allow) => {
        turns.said(session.state.heard);
        store.dispatch({ type: "decideRequest", threadId, requestId, behavior: allow ? "allow" : "deny", message: allow ? undefined : t("call.denied") });
      },
      answer: (messageId, text) => {
        turns.said(text);
        store.dispatch({ type: "answerCard", botId, threadId, messageId, answer: text });
      },
    },
    {
      voice: voiceOf(botId), speed: callSpeedFor(bot, callPrefs().speed),
      language: callLanguageFor(bot) ?? (spoken === "auto" ? undefined : spoken),
      vocabulary: voiceVocabulary({ bots, person: config?.profile?.name }),
    },
  );
  session.skipSteps(visibleMessages(bot).filter(({ kind }) => kind === "activity").map(({ id }) => id));
  session.setMuted(muted);
  await session.start();
  if (session.state.error) {
    session.close();
    throw new CallFailed(TROUBLE[session.state.error.kind]);
  }
  const show = () => {
    const { phase, heard, caption, error } = session.state;
    if (error) return host.ended(TROUBLE[error.kind]);
    turns.show(heard, caption);
    if (phase !== "connecting" && phase !== "error") host.phase(phase === "listening" && heard ? "person" : SHOWN_AS[phase]);
  };
  const follow = () => {
    const now = botNow();
    if (!now) return;
    session.setVoice(voiceOf(botId), callSpeedFor(now, callPrefs().speed));
    session.update(factsFor(now, spokenProgressOf(store.state().config?.spokenProgress)));
  };
  session.subscribe(show);
  const stopWatching = watchCallChat(follow);
  follow();
  show();
  return {
    levels: () => ({ person: session.micLevel, bot: session.botLevel() }),
    mute: (on) => session.setMuted(on),
    close: () => {
      stopWatching();
      session.close();
    },
  };
};
