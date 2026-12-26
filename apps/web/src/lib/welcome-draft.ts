import { knownBeat, WELCOME_VERSION, type BeatId } from "./onboarding";
import { savedHere } from "@/lib/saved";

export interface WelcomeDraft {
  beat: BeatId;
}

export const WELCOME_DRAFT_KEY = "tako.onboarding.welcomeDraft";

export function readWelcomeDraft(): WelcomeDraft | null {
  try {
    const raw = savedHere().getItem(WELCOME_DRAFT_KEY);
    const draft = raw ? (JSON.parse(raw) as (Partial<WelcomeDraft> & { version?: unknown }) | null) : null;
    if (!draft || typeof draft !== "object" || draft.version !== WELCOME_VERSION) return null;
    const beat = knownBeat(draft.beat);
    if (!beat) return null;
    return { beat };
  } catch {
    return null;
  }
}

export function saveWelcomeDraft(draft: WelcomeDraft): void {
  try {
    savedHere().setItem(WELCOME_DRAFT_KEY, JSON.stringify({ version: WELCOME_VERSION, beat: draft.beat }));
  } catch {
  }
}

export function clearWelcomeDraft(): void {
  try {
    savedHere().removeItem(WELCOME_DRAFT_KEY);
  } catch {
  }
}
