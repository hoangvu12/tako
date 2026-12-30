import { useEffect, useRef, useState } from "react";

import { encodeWav } from "@/lib/fish-speech";
import { speaker } from "@/lib/tts";
import { MicError, openMic, type MicCapture } from "@/lib/voice-input/mic-capture";
import { momentsIn } from "./loudness";

const SAMPLE_RATE = 24_000;
const COUNTS_FROM = 3;
const A_COUNT_MS = 1_000;
const LONGEST_SECONDS = 30;
export const LEAST_SECONDS = 5;

export interface Recorded { levels: readonly number[]; seconds: number; sound: Blob; url: string }

export type Take =
  | { phase: "idle" }
  | { phase: "opening" }
  | { phase: "no-microphone"; why: MicError["reason"] }
  | { phase: "counting"; left: number }
  | { phase: "recording"; levels: readonly number[]; seconds: number }
  | ({ phase: "recorded" } & Recorded);

const secondsOf = (frames: readonly Float32Array[]): number => frames.reduce((sum, { length }) => sum + length, 0) / SAMPLE_RATE;
const AS_IT_SOUNDS: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };

export type Recording = ReturnType<typeof useRecording>;

export function useRecording(microphone: string, onRecorded: (recorded: Recorded) => void) {
  const [take, setTake] = useState<Take>({ phase: "idle" });
  const now = useRef<{ stop(): void; letGo(): void } | null>(null), told = useRef(onRecorded);
  useEffect(() => { told.current = onRecorded; });
  const url = useRef<string | null>(null);
  const forget = () => {
    now.current?.letGo();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };
  useEffect(() => forget, []);

  const start = async () => {
    forget();
    speaker.stop();
    const frames: Float32Array[] = [];
    let mic: MicCapture | undefined, count: ReturnType<typeof setInterval> | undefined, isRecording = false, isOver = false;
    const letGo = () => { isOver = true; clearInterval(count); mic?.close(); };
    const stop = () => {
      if (isOver || !isRecording) return;
      letGo();
      const sound = new Blob([encodeWav(frames, SAMPLE_RATE)], { type: "audio/wav" });
      url.current = URL.createObjectURL(sound);
      const recorded: Recorded = { levels: momentsIn(frames), seconds: secondsOf(frames), sound, url: url.current };
      setTake({ phase: "recorded", ...recorded });
      told.current(recorded);
    };
    now.current = { stop, letGo };
    setTake({ phase: "opening" });
    try {
      mic = await openMic((frame) => {
        if (!isRecording || isOver) return;
        frames.push(frame);
        const seconds = secondsOf(frames);
        if (seconds >= LONGEST_SECONDS) stop();
        else setTake({ phase: "recording", levels: momentsIn(frames), seconds });
      }, { sampleRate: SAMPLE_RATE, sound: { ...AS_IT_SOUNDS, ...(microphone === DEFAULT_MICROPHONE ? {} : { deviceId: microphone }) } });
    } catch (cause) {
      if (!isOver) setTake({ phase: "no-microphone", why: (cause as MicError).reason });
      return;
    }
    if (isOver) return mic.close();
    let left = COUNTS_FROM;
    setTake({ phase: "counting", left });
    count = setInterval(() => {
      left -= 1;
      if (left > 0) return setTake({ phase: "counting", left });
      clearInterval(count);
      isRecording = true;
      setTake({ phase: "recording", levels: [], seconds: 0 });
    }, A_COUNT_MS);
  };
  return { take, start: () => void start(), stop: () => now.current?.stop(), clear: () => { forget(); setTake({ phase: "idle" }); } };
}

export const isUnderWay = ({ phase }: Take): boolean => phase === "opening" || phase === "counting" || phase === "recording";

export const DEFAULT_MICROPHONE = "default";

export function useMicrophones(askAgainAfter: Take["phase"]): readonly { id: string; name: string }[] {
  const [found, setFound] = useState<readonly { id: string; name: string }[]>([]);
  useEffect(() => {
    let isShown = true;
    const look = async () => {
      const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
      const named = devices.filter(({ kind, label, deviceId }) => kind === "audioinput" && label && deviceId !== DEFAULT_MICROPHONE && deviceId !== "communications");
      if (isShown) setFound(named.map(({ deviceId, label }) => ({ id: deviceId, name: label })));
    };
    void look();
    navigator.mediaDevices?.addEventListener("devicechange", look);
    return () => { isShown = false; navigator.mediaDevices?.removeEventListener("devicechange", look); };
  }, [askAgainAfter === "counting"]);
  return found;
}
