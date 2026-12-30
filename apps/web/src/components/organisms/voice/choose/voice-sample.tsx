import { useEffect, useSyncExternalStore } from "react";

import type { OwnVoiceMissing } from "../../../../../../../packages/shared/own-voices";
import type { Voice } from "../../../../../../../packages/shared/voice-services";
import { Pause, Play } from "@/icons";
import { t } from "@/lib/i18n";

export interface HeardVoice extends Voice { saidInChat?: string }

type SamplePhase = "waiting" | "playing" | "failed";

class SampleRefused extends Error {
  readonly missing?: OwnVoiceMissing;
  constructor(status: number, missing: OwnVoiceMissing | undefined) {
    super(`HTTP ${status}`);
    this.missing = missing;
  }
}

let now: { voice: string; phase: SamplePhase; missing?: OwnVoiceMissing } | null = null;
let current = new AbortController();
const watchers = new Set<() => void>();

function show(next: typeof now): void {
  now = next;
  for (const changed of watchers) changed();
}

export function stopSample(): void {
  current.abort();
  show(null);
}

export async function sampleOf({ id: voice, saidInChat }: Pick<HeardVoice, "id" | "saidInChat">, stop: AbortSignal): Promise<Blob> {
  const answer = await fetch(saidInChat ? `/api/threads/${encodeURIComponent(saidInChat)}/voice-sample` : "/api/voice/samples", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voice }), signal: stop });
  if (!answer.ok) throw new SampleRefused(answer.status, ((await answer.json().catch(() => null)) as { code?: OwnVoiceMissing } | null)?.code);
  return answer.blob();
}

export function urlUntil(stop: AbortSignal, sound: Blob): string {
  const url = URL.createObjectURL(sound);
  if (stop.aborted) URL.revokeObjectURL(url);
  else stop.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
  return url;
}

async function play(voice: HeardVoice, stop: AbortSignal): Promise<void> {
  const { id, sampleUrl } = voice, sound = new Audio(sampleUrl || urlUntil(stop, await sampleOf(voice, stop)));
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
  play(voice, signal).catch((cause: unknown) => { if (!signal.aborted) show({ voice: voice.id, phase: "failed", missing: cause instanceof SampleRefused ? cause.missing : undefined }); });
}

function whyNotPlayed(missing: OwnVoiceMissing | undefined): string {
  if (missing === "own-voice-away") return t("voice.sampleAway");
  return missing === "own-voice-gone" ? t("voice.own.wasDeleted") : t("voice.sampleFailed");
}

function watch(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

export const canBeHeard = ({ sampleUrl, canSaySample, saidInChat }: HeardVoice): boolean => Boolean(sampleUrl || canSaySample || saidInChat);

export function useVoiceSample(): { phaseOf(voice: Voice): SamplePhase | undefined; failureOf(voice: Pick<Voice, "id">): string | undefined; press(voice: HeardVoice): void } {
  const sample = useSyncExternalStore(watch, () => now, () => null);
  useEffect(() => stopSample, []);
  return { phaseOf: ({ id }) => sample?.voice === id ? sample.phase : undefined, failureOf: ({ id }) => sample?.voice === id && sample.phase === "failed" ? whyNotPlayed(sample.missing) : undefined, press };
}

export function SampleMark({ phase }: { phase: SamplePhase | undefined }) {
  const Mark = phase === "playing" ? Pause : Play;
  return <Mark size={11} fill="currentColor" aria-hidden="true" />;
}
