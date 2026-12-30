import type { OwnVoiceEnd, OwnVoiceWork } from "../../../../../../../packages/shared/own-voices";
import { t } from "@/lib/i18n";
import { LEAST_SECONDS } from "./recording";

export type Verdict = { is: "short"; seconds: number } | { is: "nothing-heard" } | { is: "noisy" } | { is: "good" } | { is: "not-sent"; why: string } | null;

export function verdictOn(work: OwnVoiceWork | undefined, seconds: number, trouble: string | null): Verdict {
  if (seconds < LEAST_SECONDS) return { is: "short", seconds };
  if (trouble) return { is: "not-sent", why: trouble };
  if (work?.state.phase === "refused") return work.state.why === "too-little-speech" ? { is: "short", seconds: work.state.seconds } : { is: "nothing-heard" };
  if (work?.state.phase !== "waiting-for-yes" || !work.recording?.read) return null;
  return { is: work.recording.noisy ? "noisy" : "good" };
}

export function verdictWords(verdict: NonNullable<Verdict>): string {
  if (verdict.is === "not-sent") return verdict.why;
  if (verdict.is === "short") return verdict.seconds < 2 ? t("voice.own.tooShort") : t("voice.own.short", { seconds: String(Math.floor(verdict.seconds)) });
  return t(verdict.is === "noisy" ? "voice.own.noisy" : verdict.is === "good" ? "voice.own.good" : "voice.own.heardNothing");
}

const WHY_REFUSED = { "cannot-open": "voice.own.cannotOpen", "no-sound": "voice.own.noSound", "too-long": "voice.own.tooLong" } as const;

export function whyFileRefused(work: OwnVoiceWork | undefined): string | null {
  if (work?.state.phase !== "refused" || !work.recording || work.recording.read) return null;
  const { state, recording: { name: file } } = work;
  return state.why === "too-little-speech" ? t("voice.own.tooLittle", { file, seconds: String(Math.floor(state.seconds)), needs: String(state.needs) }) : t(WHY_REFUSED[state.why], { file });
}

type WhyFailed = Extract<OwnVoiceEnd, { as: "failed" }>["why"];

export const WHY_FAILED = { dictation: "voice.own.failedDictation", offline: "voice.own.failedOffline", "no-space": "voice.own.failedNoSpace", "recording-gone": "voice.own.failedGone" } as const;
export const failedBecause = (why: WhyFailed): string => t(why === "model" ? "voice.own.couldNotCopy" : WHY_FAILED[why]);
