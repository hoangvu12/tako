// Half-duplex: the dictation helper is Apple's SFSpeechRecognizer on raw AVAudioEngine input with no echo cancellation,
// so a mic open during playback transcribes the bot's own voice back. The buffer-backed recognizer does not finalize on
// silence; the helper ends the stream.
import { Icon } from "./Icon";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AudioLines, Loader2, PhoneOff } from "../icons";

import { useStore, visibleMessages, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { useMenuMotion } from "./MenuMotion";
import { currentCall, deferCallCleanup, endCall, startCall, takeCallAsk, useCallAsk, useOnCall } from "@/lib/call";
import { effectiveCallMode, liveDisclosure, setCallMode, useCallMode, type CallMode } from "@/lib/call-mode";
import { NO, YES } from "../../../../packages/shared/call-consent";
import { spokenProgressLine, spokenProgressOf } from "../../../../packages/shared/spoken-progress";
import { dismissStartPrompt, hangUpLiveCall, isLiveCallRunning, startLiveCall, useLiveMedia } from "@/lib/live-call-media";
import { activeLocale, t } from "@/lib/i18n";
import { speaker } from "@/lib/tts";
import { localSystemVoiceActive } from "@/lib/local-voice";
import { primeDeviceVoice, useDeviceVoiceAvailable } from "@/lib/device-voice";
import { useSpeech } from "@/lib/tts/useSpeech";
import { pushToTalkKeys, usePushToTalk } from "@/lib/push-to-talk";
import { BotAvatar } from "./Avatar";
import { LiveKeyNeeded } from "./LiveKeyNeeded";
import { liveLineHeldElsewhere } from "./LiveCallBar";
import { isRoutineApproval, isSkillApproval, pendingApprovals, spokenApprovalPrompt } from "./PendingApproval";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { callCapabilityHelp } from "@/lib/call-capability";
import { browserListener, phoneListener, serverListeningReady, listensHere, speechBridge } from "@/lib/speech";
import { VoiceSetupDialog } from "./lazy-screens";
import { useLocalVoiceCall } from "@/lib/voice-call/availability";
import { progressWords } from "@/lib/voice-call/session";
import { CALL_TONE, VoiceCall } from "./VoiceCallBar";
import { callLanguageFor } from "./bot-panel/voice-prefs";
import { listenLocale } from "@/lib/voice-call/language";
import { voicePrefs as voiceInputPrefs } from "@/lib/voice-input/prefs";
import { phoneVoice } from "@/lib/voice-input/device";

type Phase = "listening" | "sending" | "working" | "speaking";
const CALL_ENDPOINT_MS = 1_200;

export function CallButton({ bot, fill, ink = "#ffffff", inverse, live = true }: { bot: Bot; fill?: string; ink?: string; inverse?: boolean; live?: boolean }) {
  const { state } = useStore();
  const { capabilities, ready: capabilitiesReady } = useDesktopCapabilities();
  const media = useLiveMedia();
  const liveRunning = isLiveCallRunning(media.phase);
  const onLiveCall = live && liveRunning && media.botId === bot.id;
  const liveElsewhere = liveRunning && media.botId !== bot.id;
  const onCall = useOnCall() === bot.id;
  const active = onCall || onLiveCall;
  const capabilityHelp = phoneListener() || browserListener() ? null : capabilitiesReady
    ? callCapabilityHelp(capabilities, Boolean(speechBridge()?.speechStart), serverListeningReady(state.config))
    : null;
  const builtInVoice = useLocalVoiceCall() === true;
  const supported = builtInVoice || (capabilitiesReady && !capabilityHelp);
  useDeviceVoiceAvailable();
  const localVoice = builtInVoice || state.config?.tts?.standIn === "system" || localSystemVoiceActive(state.config?.tts, bot.voice);
  const configured = localVoice || Boolean(state.config?.tts?.configured);
  const voiceReady =
    localVoice ||
    (configured && Boolean(state.config?.tts?.ready || bot.voice));
  const turnsHere = builtInVoice || !capabilitiesReady || listensHere(capabilities, state.config);
  const mode = effectiveCallMode(useCallMode(), { turnsHere, canLive: live });
  const liveMode = live && mode === "live";
  const turnsReady = builtInVoice || (capabilitiesReady && supported && voiceReady);
  const unavailable = !active && !liveElsewhere && !liveMode && !turnsReady;
  const lineHeldElsewhere = liveMode && !onCall && liveLineHeldElsewhere(media, state.liveCall);
  const voiceSetupRequired = capabilitiesReady && supported && !voiceReady;
  const [helpOpen, setHelpOpen] = useState(false);
  const [voiceSetupOpen, setVoiceSetupOpen] = useState(false);
  const helpMotion = useMenuMotion(Boolean(unavailable && helpOpen));
  const startPrompt = live && !active && media.needsKey && media.botId === bot.id;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const keyRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const keyId = useId();
  const elsewhereName = liveElsewhere ? state.bots.find((candidate) => candidate.id === media.botId)?.name : undefined;
  const label = active
    ? t("call.hangUpOn", { name: bot.name })
    : liveElsewhere
      ? elsewhereName ? t("call.live.pill", { name: elsewhereName }) : t("call.live.badge")
      : liveMode
      ? t("call.live.callWith", { name: bot.name })
      : builtInVoice
      ? t("call.callWith", { name: bot.name })
      : !capabilitiesReady
      ? t("call.checking")
      : !supported
        ? capabilityHelp?.label ?? t("call.unavailable")
        : !configured
          ? t("call.setupVoice")
          : !voiceReady
            ? t("call.pickVoice")
            : t("call.callWith", { name: bot.name });

  const reason = builtInVoice
    ? ""
    : !capabilitiesReady
    ? t("call.checkingReason")
    : capabilityHelp
      ? capabilityHelp.reason
        : !configured
          ? t("call.setupVoiceReason")
          : !voiceReady
            ? t("call.pickVoiceReason")
            : "";

  const closePopovers = useCallback(() => {
    setHelpOpen(false);
    dismissStartPrompt(bot.id);
  }, [bot.id]);

  useEffect(() => () => dismissStartPrompt(bot.id), [bot.id]);

  const start = (next: CallMode) => {
    setHelpOpen(false);
    if (next === "live" && live) {
      void startLiveCall({ botId: bot.id, threadId: bot.threadId });
      return;
    }
    if (!turnsReady) {
      setHelpOpen(true);
      return;
    }
    if (localVoice) primeDeviceVoice();
    startCall(bot.id);
  };

  const callAsked = useCallAsk() === bot.id;
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (!callAsked || !capabilitiesReady || active || liveElsewhere || !takeCallAsk(bot.id)) return;
    if (unavailable) setHelpOpen(true);
    else startRef.current(liveMode ? "live" : "turns");
  }, [callAsked, capabilitiesReady, active, liveElsewhere, unavailable, liveMode, bot.id]);

  const popoverOpen = helpOpen || startPrompt;
  useEffect(() => {
    if (!popoverOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) closePopovers();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closePopovers();
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [popoverOpen, closePopovers]);

  const keyShown = useRef(startPrompt);
  useEffect(() => {
    const opened = startPrompt && !keyShown.current;
    keyShown.current = startPrompt;
    if (opened) keyRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [startPrompt]);

  if (lineHeldElsewhere) return null;
  return (
    <div ref={rootRef} className="relative flex items-center gap-0.5">
      <button
        ref={buttonRef}
        disabled={liveElsewhere || (onLiveCall && media.phase === "ending")}
        onClick={() => {
          if (onLiveCall) {
            void hangUpLiveCall();
            return;
          }
          if (onCall) return endCall(bot.id);
          if (startPrompt) {
            closePopovers();
            return;
          }
          if (unavailable) {
            setHelpOpen((open) => !open);
            return;
          }
          start(liveMode ? "live" : "turns");
        }}
        aria-expanded={unavailable ? helpOpen : startPrompt ? true : undefined}
        aria-controls={unavailable ? helpId : startPrompt ? keyId : undefined}
        aria-label={label}
        title={label}
        data-call-button="composer"
        data-call-active={active ? "" : undefined}
        style={fill && !active ? { backgroundColor: fill, color: ink } : undefined}
        className={cn(
          "relative flex shrink-0 items-center justify-center rounded-full transition-[color,background,filter] disabled:opacity-60",
          fill ? "size-7" : "size-8",
          active
            ? "bg-danger text-white hover:brightness-110"
            : inverse
              ? "text-ink-tertiary hover:text-ink"
              : "composer-press hover:brightness-[0.88]",
        )}
      >
        {active
          ? <PhoneOff size={15} />
          : fill ? <Icon name="waveform" variant="filled" size={16} className="composer-glyph" /> : <AudioLines size={16} aria-hidden="true" />}
      </button>
      {startPrompt && (
        <div
          ref={keyRef}
          id={keyId}
          data-call-popover=""
          className="animate-pop-in absolute right-0 bottom-full z-30 mb-1.5 max-h-[calc(100dvh-80px)] w-[340px] max-w-[90vw] overflow-y-auto overscroll-contain rounded-xl shadow-2xl"
        >
          <LiveKeyNeeded />
        </div>
      )}

      {helpMotion.shown && (
        <div
          id={helpId}
          role="group"
          data-call-popover=""
          aria-label={t("call.unavailable")}
          className={cn("absolute right-0 bottom-full z-30 mb-1.5 w-[280px] rounded-xl border border-transparent bg-panel p-3 text-left shadow-2xl", helpMotion.className)} {...helpMotion.exitProps}
        >
          <div className="text-[13px] font-medium text-ink">{t("call.unavailable")}</div>
          <div className="mt-1 text-[12px] leading-[1.45] text-ink-secondary">{reason}</div>
          {live && (
            <button
              type="button"
              onClick={() => {
                setCallMode("live");
                start("live");
              }}
              className="mt-2.5 mr-2 rounded-lg border border-transparent px-3 py-1.5 text-[12px] font-medium text-ink hover:bg-raised"
              title={`${t("call.mode.liveHint")} ${liveDisclosure()}`}
            >
              {t("call.live.startInstead")}
            </button>
          )}
          {voiceSetupRequired && (
            <button
              type="button"
              aria-haspopup="dialog"
              data-voice-setup-open
              onClick={() => {
                setHelpOpen(false);
                setVoiceSetupOpen(true);
              }}
              className="mt-2.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink hover:brightness-110"
            >
              {t("call.voiceSetup.open")}
            </button>
          )}
        </div>
      )}

      {voiceSetupOpen && (
        <VoiceSetupDialog
          bot={bot}
          callName={bot.name}
          ready={supported && voiceReady}
          returnFocusRef={buttonRef}
          onClose={() => setVoiceSetupOpen(false)}
          onStartCall={() => {
            setVoiceSetupOpen(false);
            start("turns");
          }}
        />
      )}
    </div>
  );
}

export function CallOverlay({ bot }: { bot: Bot }) {
  const active = useOnCall() === bot.id;
  const media = useLiveMedia();
  const builtInVoice = useLocalVoiceCall() === true;
  const onLiveCall = media.botId === bot.id && isLiveCallRunning(media.phase);
  if (!active || onLiveCall) return null;
  if (builtInVoice) return <VoiceCall key={bot.threadId} bot={bot} />;
  return <Call key="turns" bot={bot} />;
}

function Call({ bot }: { bot: Bot }) {
  const { state: { config }, dispatch } = useStore();
  const progress = spokenProgressOf(config?.spokenProgress);
  const lastStepLine = useRef<string | null>(null);
  const speech = useSpeech();
  const initialPhase: Phase = bot.busy ? "working" : "listening";
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const pushToTalk = usePushToTalk(bot.id, phase === "listening", () => {
    setNote(t("call.pushToTalkFailed"));
  });

  const messages = visibleMessages(bot);
  const approval = pendingApprovals(messages)[0];
  const question = messages.find(
    (message) =>
      message.kind === "options" &&
      message.card?.requestId &&
      !message.card.tool &&
      !message.card.answered &&
      !message.card.dismissed,
  );

  const spokenIds = useRef<Set<string>>(new Set());
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    for (const m of messages) spokenIds.current.add(m.id);
  }

  const askedApproval = useRef<{
    requestId: string;
    routine: boolean;
    skill: boolean;
    submitted: boolean;
  } | null>(null);
  const askedQuestion = useRef<{ requestId: string; messageId: string } | null>(null);
  const phaseRef = useRef<Phase>(initialPhase);
  const alive = useRef(true);
  const sayGeneration = useRef(0);

  /** React state alone is too late: the helper can exit in the same tick as a final transcript or a mute. */
  const move = useCallback((next: Phase) => {
    phaseRef.current = next;
    if (alive.current) setPhase(next);
  }, []);

  const hush = useCallback(() => {
    void speechBridge()?.speechStop();
  }, []);

  const listen = useCallback(() => {
    if (!alive.current || currentCall() !== bot.id) return;
    move("listening");
    setHeard("");
    setNote(null);
    const locale = listenLocale({
      bot: callLanguageFor(bot),
      voiceInput: voiceInputPrefs().language,
      phone: phoneVoice() ? { app: activeLocale(), devices: globalThis.navigator?.languages ?? [] } : undefined,
    });
    void speechBridge()?.speechStart({ endpointMs: CALL_ENDPOINT_MS, ...(locale ? { locale } : {}) }).catch(() => {
      if (alive.current && currentCall() === bot.id) {
        setNote(t("call.microphoneFailed"));
      }
    });
  }, [bot.id, bot.voiceLanguage, move]);

  const say = useCallback(
    async (text: string) => {
      if (!alive.current || currentCall() !== bot.id) return false;
      const mine = ++sayGeneration.current;
      // Move first: stopSpeech() closes asynchronously and must never observe an old "listening" phase and reopen the
      // mic.
      move("speaking");
      hush();
      await speaker.speak(text, { botId: bot.id, voiceId: bot.voice });
      return alive.current && currentCall() === bot.id && sayGeneration.current === mine;
    },
    [bot.id, bot.voice, hush, move],
  );

  const sayThenListen = useCallback(
    async (text: string) => {
      const stillMine = await say(text);
      if (stillMine && phaseRef.current === "speaking") listen();
    },
    [listen, say],
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sayGeneration.current += 1;
      // StrictMode remounts effects once in development; a microtask tells that probe from real navigation.
      deferCallCleanup(bot.id, () => alive.current);
    };
  }, [bot.id]);

  useEffect(() => {
    const bridge = speechBridge();
    if (!bridge) return;
    const offTranscript = bridge.onSpeechTranscript((line) => {
      if (!alive.current || currentCall() !== bot.id || phaseRef.current !== "listening") return;
      if (line.error) {
        setNote(t("call.dictationStopped"));
        return;
      }
      if (typeof line.text !== "string") return;
      setHeard(line.text);
      if (line.partial !== false) return;
      const said = line.text.trim();
      if (!said) return listen();

      const open = askedApproval.current;
      if (open) {
        if (open.submitted) {
          move("working");
          hush();
          return;
        }
        if (YES.test(said) || NO.test(said)) {
          const allow = YES.test(said);
          if (allow && open.skill) {
            setHeard("");
            void sayThenListen(t("call.reviewSkill"));
            return;
          }
          // Stay claimed until the server's card patch arrives, or a render in that gap submits the same approval
          // again.
          open.submitted = true;
          move("working");
          hush();
          setHeard("");
          dispatch({
            type: "decideRequest",
            threadId: bot.threadId,
            requestId: open.requestId,
            behavior: allow ? "allow" : "deny",
            message: allow ? undefined : t("call.denied"),
            onError: (error: string) => {
              const pending = askedApproval.current;
              if (
                !alive.current ||
                currentCall() !== bot.id ||
                pending?.requestId !== open.requestId ||
                !pending.submitted
              ) return;
              pending.submitted = false;
              const detail = error.trim().slice(0, 240);
              const decision = open.routine ? "call.routineDecisionFailed" : "call.approvalFailed";
              void sayThenListen(
                t(decision, { detail: detail ? `: ${detail}` : "." }),
              );
            },
          });
          return;
        }
        void sayThenListen(t("call.confirmYesNo"));
        return;
      }

      const openQuestion = askedQuestion.current;
      if (openQuestion) {
        askedQuestion.current = null;
        dispatch({ type: "answerCard", botId: bot.id, threadId: bot.threadId, messageId: openQuestion.messageId, answer: said });
        move("working");
        return;
      }

      move("sending");
      dispatch({ type: "send", botId: bot.id, text: said, threadId: bot.threadId });
    });
    const offEnd = bridge.onSpeechEnd(({ code, reason, message }) => {
      if (!alive.current || currentCall() !== bot.id) return;
      if (code === 2) {
        setNote(t("call.needsDictation"));
        return;
      }
      if (code === 1) {
        setNote(
          message ??
          (reason === "helper-build-failed"
            ? t("call.dictationBuildFailed")
            : reason === "dictation-disabled"
              ? t("composer.dictation.disabled")
              : reason === "speech-not-authorized"
                ? t("call.allowSpeech")
                : reason === "mic-failed" || reason === "mic-denied"
                  ? t("composer.dictation.micFailed")
                  : t("composer.dictation.failed")),
        );
        return;
      }
      if (phaseRef.current === "listening") listen();
    });
    if (bot.busy && !approval && !question) move("working");
    else listen();
    return () => {
      offTranscript();
      offEnd();
      void speechBridge()?.speechStop();
    };
  }, [bot.id, bot.threadId, dispatch, hush, listen, move, sayThenListen]);

  useEffect(() => {
    let resumeAfterRoutine = false;
    if (askedApproval.current && approval?.requestId !== askedApproval.current.requestId) {
      resumeAfterRoutine = askedApproval.current.routine && askedApproval.current.submitted;
      askedApproval.current = null;
    }
    if (askedQuestion.current && question?.card?.requestId !== askedQuestion.current.requestId) {
      askedQuestion.current = null;
    }
    if (!approval && !question && bot.busy && phaseRef.current === "listening") {
      move("working");
      hush();
    }
    if (resumeAfterRoutine && !approval && !question && !bot.busy) {
      listen();
      return;
    }
    // Nothing may reopen capture or narrate new work while the server is
    // durably settling this exact decision.
    if (askedApproval.current?.submitted) return;
    if (approval && askedApproval.current?.requestId !== approval.requestId && phase !== "speaking") {
      askedApproval.current = {
        requestId: approval.requestId,
        routine: isRoutineApproval(approval),
        skill: isSkillApproval(approval),
        submitted: false,
      };
      spokenIds.current.add(approval.message.id);
      const skillPrompt = approval.message.card?.skillRequest?.action === "update"
        ? t("call.updateSkill", { name: bot.name })
        : t("call.enableSkill", { name: bot.name });
      void sayThenListen(isSkillApproval(approval) ? skillPrompt : spokenApprovalPrompt(approval, bot.name));
      return;
    }
    if (
      question?.card?.requestId &&
      askedQuestion.current?.requestId !== question.card.requestId &&
      phase !== "speaking"
    ) {
      askedQuestion.current = { requestId: question.card.requestId, messageId: question.id };
      spokenIds.current.add(question.id);
      const detail = question.card.subtitle.trim();
      const choices = question.card.options.length
        ? t("call.questionOptions", { options: question.card.options.join(", ") })
        : "";
      void sayThenListen(t("call.question", { name: bot.name, detail: `${detail}${/[.!?]$/.test(detail) ? "" : "."}`, choices }));
      return;
    }
    const fresh = messages.filter((m) => !spokenIds.current.has(m.id));
    if (!fresh.length) return;
    const reply = [...fresh].reverse().find((m) => m.role === "bot" && m.kind === "text" && m.text?.trim());
    const chip = [...fresh].reverse().find((m) => m.kind === "activity" && m.tool?.spoken);
    for (const m of fresh) spokenIds.current.add(m.id);

    if (reply?.text) {
      void sayThenListen(reply.text);
    } else if (chip?.tool && phase === "working") {
      const line = spokenProgressLine(chip.tool.name, progress, lastStepLine.current, progressWords);
      if (!line) return;
      lastStepLine.current = line;
      void say(line).then((stillMine) => {
        if (stillMine && phaseRef.current === "speaking") move("working");
      });
    }
  }, [messages, approval, question, phase, bot.busy, bot.name, hush, listen, move, say, sayThenListen, progress]);

  useEffect(() => {
    if (bot.busy) {
      if (phaseRef.current !== "speaking" && !askedApproval.current && !askedQuestion.current) {
        move("working");
        hush();
      }
    } else if (
      phaseRef.current === "working" &&
      !askedApproval.current &&
      !askedQuestion.current &&
      !speaker.isSpeaking()
    ) {
      listen();
    }
  }, [bot.busy, hush, listen, move]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        endCall(bot.id);
      } else if (e.code === "Space" && speaker.isSpeaking()) {
        e.preventDefault();
        sayGeneration.current += 1;
        speaker.stop();
        listen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bot.id, listen]);

  const mascotState =
    phase === "listening" ? "listening" : phase === "speaking" ? "sending" : phase === "sending" ? "thinking" : "working";
  const status =
    phase === "listening"
      ? pushToTalk
        ? t("call.pushToTalk")
        : t("botPanel.face.listening")
      : phase === "sending"
        ? t("call.oneMoment")
        : phase === "speaking"
          ? bot.name
          : t("botPanel.face.working");

  const line = note ?? speech.error ?? (phase === "listening" ? heard : speech.caption);
  const lineTone = note ? "text-warning" : speech.error ? "text-danger" : "text-ink-secondary";

  return (
    <div data-call-surface="" className="voice-call-dock pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2 bg-[linear-gradient(to_top,var(--color-app)_72%,transparent)] px-3 pb-5 pt-10 sm:px-4">
      <div className={cn("pointer-events-none max-w-[min(520px,90%)] truncate rounded-full px-3.5 py-1.5 text-[13px]", CALL_TONE, lineTone, line ? "opacity-100" : "opacity-0")}>
        {line || " "}
      </div>
      <div role="region" aria-label={t("call.callWith", { name: bot.name })} data-voice-call={phase} className={cn("pointer-events-auto flex h-[52px] max-w-full items-center gap-1.5 rounded-full p-1.5 text-ink sm:h-14 sm:p-2", CALL_TONE)}>
        <BotAvatar bot={bot} state={mascotState} size={40} animated />
        <span className="flex min-w-[120px] items-center justify-center gap-2 px-2 text-[13px] text-ink-secondary" aria-live="polite">
          {(phase === "working" || phase === "sending") && <Loader2 size={13} className="animate-spin" />}
          {phase !== "listening" ? status : pushToTalk ? t("call.releaseToSend", { keys: pushToTalkKeys() }) : t("call.saySomething")}
        </span>
        {note && (
          <button onClick={listen} className="rounded-full px-3 py-2 text-[13px] text-ink hover:bg-ink/[0.07]">
            {t("call.retryMicrophone")}
          </button>
        )}
        {speaker.isSpeaking() && (
          <button
            onClick={() => {
              sayGeneration.current += 1;
              speaker.stop();
              listen();
            }}
            className="rounded-full px-3 py-2 text-[13px] text-ink hover:bg-ink/[0.07]"
          >
            {t("call.interrupt")}
          </button>
        )}
        <button
          onClick={() => endCall(bot.id)}
          aria-label={t("call.live.hangUp")}
          title={t("call.live.hangUp")}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-danger text-white hover:brightness-110 sm:size-10"
        >
          <PhoneOff size={16} />
        </button>
      </div>
    </div>
  );
}
