import { useCallback, useEffect, useRef, useState } from "react";

import { VOICE_COMPANIES, type DictationServiceId } from "../../../../../packages/shared/voice-services";
import { cleanTranscript } from "../voice-input/cleanup";
import { voicePrefs } from "../voice-input/prefs";
import { openTake, type DictationTake, type DictationTrouble, type OpenTake } from "./link";
import { draftWith, placeAt, wordsAfter, type DraftAroundWords } from "./take-text";

export type DictationPhase = "idle" | "starting" | "listening" | "finishing";

const LONGEST_TAKE_MS = 5 * 60_000;
const LAST_WORDS_MS = 8_000;
const ACCIDENTAL_TAKE_MS = 500;

export interface DictationProblem {
  why: DictationTrouble;
  service?: string;
}

type Levels = (heard: (level: number) => void) => () => void;

const SERVICE_NAMES: Partial<Record<DictationServiceId, { name: string }>> = VOICE_COMPANIES;

interface Session {
  draftId: string;
  take: DictationTake;
  original: string;
  place: DraftAroundWords;
  lastWrittenDraft: string;
  said: number;
  skip: number;
  startedAt: number;
  limit: ReturnType<typeof setTimeout> | null;
  lastWords: ReturnType<typeof setTimeout> | null;
}

export function useDictation({ draftId, text, service, thisDevice, blocked, selection, onText }: {
  draftId: string;
  text: string;
  service: DictationServiceId | null;
  thisDevice: OpenTake | null;
  blocked: boolean;
  selection(): { start: number; end: number };
  onText(text: string, caret: number): void;
}) {
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [startedAt, setStartedAt] = useState(0);
  const [loose, setLoose] = useState<{ start: number; end: number } | null>(null);
  const [problem, setProblem] = useState<(DictationProblem & { over: string }) | null>(null);
  const [heard] = useState(() => new Set<(level: number) => void>());
  const session = useRef<Session | null>(null);
  const tidy = useRef<AbortController | null>(null);
  const draft = useRef({ id: draftId, text });
  draft.current = { id: draftId, text };
  const latest = useRef({ service, thisDevice, selection, onText });
  latest.current = { service, thisDevice, selection, onText };

  const write = useCallback((s: Session, settled: string, faint: string) => {
    if (draft.current.id !== s.draftId) return;
    if (draft.current.text !== s.lastWrittenDraft) {
      s.place = { before: draft.current.text, after: "" };
      s.skip = s.said;
    }
    const words = wordsAfter(s.skip, settled, faint);
    const next = draftWith(s.place, words.settled, words.loose);
    s.said = words.length;
    s.lastWrittenDraft = next.text;
    draft.current.text = next.text;
    setLoose(next.loose);
    latest.current.onText(next.text, next.caret);
  }, []);

  const leave = useCallback((s: Session) => {
    if (s.limit) clearTimeout(s.limit);
    if (s.lastWords) clearTimeout(s.lastWords);
    if (session.current === s) session.current = null;
    setPhase("idle");
    setLoose(null);
  }, []);

  const tidyUp = useCallback((s: Session, said: string) => {
    const prefs = voicePrefs();
    const abort = new AbortController();
    tidy.current = abort;
    void cleanTranscript(said, prefs, undefined, abort.signal).then((clean) => {
      if (abort.signal.aborted || clean === said || draft.current.id !== s.draftId || draft.current.text !== s.lastWrittenDraft) return;
      const next = draftWith(s.place, clean, "");
      latest.current.onText(next.text, next.caret);
    });
  }, []);

  const stop = useCallback(() => {
    tidy.current?.abort();
    const s = session.current;
    if (!s) return;
    s.take.cancel();
    leave(s);
  }, [leave]);

  const cancel = useCallback(() => {
    const s = session.current;
    if (!s) return;
    s.take.cancel();
    leave(s);
    if (draft.current.id === s.draftId && draft.current.text === s.lastWrittenDraft && s.lastWrittenDraft !== s.original) latest.current.onText(s.original, s.place.before.length);
  }, [leave]);

  const finish = useCallback(() => {
    const s = session.current;
    if (!s || s.lastWords) return;
    if (!s.startedAt) return stop();
    if (!s.said && Date.now() - s.startedAt < ACCIDENTAL_TAKE_MS) return cancel();
    setPhase("finishing");
    s.take.finish();
    s.lastWords = setTimeout(() => {
      s.take.cancel();
      leave(s);
    }, LAST_WORDS_MS);
  }, [cancel, leave, stop]);

  const begin = useCallback((onThisDevice = false) => {
    const { service: uses, thisDevice: here, selection: where } = latest.current;
    tidy.current?.abort();
    const open = uses && !onThisDevice ? openTake : here;
    if (!open) return setProblem({ why: "nothing-set-up", over: draft.current.text });
    setProblem(null);
    setPhase("starting");
    const { start, end } = where();
    const original = draft.current.text;
    const s: Session = {
      draftId: draft.current.id, original, place: placeAt(original, start, end), lastWrittenDraft: original, said: 0, skip: 0, startedAt: 0, limit: null, lastWords: null,
      take: open({
        microphoneLive: () => {
          if (session.current !== s) return;
          s.startedAt = Date.now();
          setStartedAt(s.startedAt);
          setPhase("listening");
          s.limit = setTimeout(finish, LONGEST_TAKE_MS);
        },
        level: (level) => { if (session.current === s) for (const hear of heard) hear(level); },
        words: (settled, faint) => { if (session.current === s) write(s, settled, faint); },
        done: (said) => {
          if (session.current !== s) return;
          write(s, said, "");
          leave(s);
          tidyUp(s, wordsAfter(s.skip, said, "").settled);
        },
        failed: (why) => {
          if (session.current !== s) return;
          leave(s);
          setProblem({ why, over: draft.current.text, service: uses ? SERVICE_NAMES[uses]?.name : undefined });
        },
      }),
    };
    session.current = s;
  }, [finish, heard, leave, tidyUp, write]);

  const toggle = useCallback(() => {
    if (session.current) finish();
    else if (!blocked) begin();
  }, [begin, blocked, finish]);
  const startOnThisDevice = useCallback(() => {
    if (!session.current && !blocked) begin(true);
  }, [begin, blocked]);

  useEffect(() => {
    const s = session.current;
    if (s && (blocked || s.draftId !== draftId)) stop();
  }, [blocked, draftId, stop]);
  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (problem && problem.over !== text) setProblem(null);
  }, [problem, text]);

  const levels = useCallback<Levels>((hear) => {
    heard.add(hear);
    return () => { heard.delete(hear); };
  }, [heard]);

  return { phase, startedAt, loose: phase === "listening" ? loose : null, problem, levels, toggle, startOnThisDevice, finish, cancel, stop, dismissProblem: useCallback(() => setProblem(null), []) };
}
