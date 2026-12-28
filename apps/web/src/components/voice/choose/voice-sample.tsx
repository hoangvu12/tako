import { useEffect, useSyncExternalStore } from "react";

import type { Voice } from "../../../../../../packages/shared/voice-services";
import { LoaderCircle, Pause, Play } from "../../../icons";

export interface HeardVoice extends Voice { saidInChat?: string }

type SamplePhase = "waiting" | "playing" | "failed";

let now: { voice: string; phase: SamplePhase } | null = null;
let current = new AbortController();
const watchers = new Set<() => void>();

function show(next: typeof now): void {
  now = next;
  for (const changed of watchers) changed();
}

function stopSample(): void {
  current.abort();
  show(null);
}

async function saidSentence({ id: voice, saidInChat }: HeardVoice, stop: AbortSignal): Promise<string> {
  const answer = await fetch(saidInChat ? `/api/threads/${encodeURIComponent(saidInChat)}/voice-sample` : "/api/voice/samples", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voice }), signal: stop });
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const url = URL.createObjectURL(await answer.blob());
  if (stop.aborted) URL.revokeObjectURL(url);
  else stop.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
  return url;
}

async function play(voice: HeardVoice, stop: AbortSignal): Promise<void> {
  const { id, sampleUrl } = voice, sound = new Audio(sampleUrl || await saidSentence(voice, stop));
  if (stop.aborted) return;
  stop.addEventListener("abort", () => sound.pause(), { once: true });
  sound.onended = () => { if (!stop.aborted) stopSample(); };
  sound.onerror = () => { if (!stop.aborted) show({ voice: id, phase: "failed" }); };
  await sound.play();
  if (!stop.aborted) show({ voice: id, phase: "playing" });
}

function press(voice: HeardVoice): void {
  const phase = now?.voice === voice.id ? now.phase : undefined;
  if (phase === "waiting") return;
  stopSample();
  if (phase === "playing") return;
  current = new AbortController();
  const { signal } = current;
  show({ voice: voice.id, phase: "waiting" });
  play(voice, signal).catch(() => { if (!signal.aborted) show({ voice: voice.id, phase: "failed" }); });
}

function watch(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

export const canBeHeard = ({ sampleUrl, canSaySample, saidInChat }: HeardVoice): boolean => Boolean(sampleUrl || canSaySample || saidInChat);

export function useVoiceSample(): { phaseOf(voice: Voice): SamplePhase | undefined; press(voice: HeardVoice): void } {
  const sample = useSyncExternalStore(watch, () => now, () => null);
  useEffect(() => stopSample, []);
  return { phaseOf: ({ id }) => sample?.voice === id ? sample.phase : undefined, press };
}

export function SampleMark({ phase }: { phase: SamplePhase | undefined }) {
  if (phase === "waiting") return <LoaderCircle size={11} aria-hidden="true" className="motion-safe:animate-spin" />;
  const Mark = phase === "playing" ? Pause : Play;
  return <Mark size={11} fill="currentColor" aria-hidden="true" />;
}
