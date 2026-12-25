import { hintSeen, hintSeenPatch, type OnboardingStatus } from "@/lib/onboarding";
import { savedHere, savedInWindow } from "@/lib/saved";

/** The What's new popup's campaign: each person sees it once. A new id shows it once more. */
export const WHATS_NEW_NOTICE = "whats-new-2026-11";
export const ROUTINE_SLEEP_NOTICE = "routine-sleep-v1";
/** The Move from Grok Bot popup: each person sees it once, first of all, after their welcome. */
export const GROK_MOVE_NOTICE = "grok-move-2026-11";
/** Other AI tools on this computer with memory or skills never brought in: the import offered once, after the welcome. */
export const BRING_NOTICE = "bring-tools-v1";

/**
 * Every notice, in the order a launch asks them: one launch shows one notice, the first one due. The rest wait for later launches, in this order.
 */
export const NOTICES = [
  GROK_MOVE_NOTICE,
  WHATS_NEW_NOTICE,
  BRING_NOTICE,
  ROUTINE_SLEEP_NOTICE,
] as const;

export type NoticeId = (typeof NOTICES)[number];

export type NoticeFacts = Record<NoticeId, boolean | null>;

/** `launch`: the notice this launch already showed (launchNotice), the only one that may show again in it. */
export function nextNotice(facts: NoticeFacts, seen: (id: NoticeId) => boolean, launch: NoticeId | null = null): NoticeId | null {
  for (const id of NOTICES) {
    if (seen(id) || (launch !== null && id !== launch)) continue;
    if (facts[id] === null) return null;
    if (facts[id]) return id;
  }
  return null;
}

const LAUNCH_KEY = "tako.launch.notice";
// Where browser storage is blocked, this page's memory stands in for it, so a claim still holds for the page.
let launchMemory: NoticeId | null = null;
const isNotice = (id: unknown): id is NoticeId => (NOTICES as readonly unknown[]).includes(id);

/** The first notice this launch showed, kept for the window's session, so a reload is the same launch. */
export function launchNotice(): NoticeId | null {
  try {
    const id = savedInWindow().getItem(LAUNCH_KEY);
    if (isNotice(id)) return id;
  } catch {}
  return launchMemory;
}

/** The first claim of a launch holds; a later one changes nothing. */
export function markLaunchNotice(id: NoticeId): void {
  if (launchNotice()) return;
  try {
    savedInWindow().setItem(LAUNCH_KEY, id);
  } catch {
    launchMemory = id;
  }
}

const stored = (id: NoticeId): string | null => { try { return savedHere().getItem(id); } catch { return null; } };
const store = (id: NoticeId, value: string) => { try { savedHere().setItem(id, value); } catch {} };

export function noticeSeen(record: OnboardingStatus | undefined, id: NoticeId): boolean {
  return hintSeen(record, id) || stored(id) === "1";
}

export function dismissNotice(record: OnboardingStatus | undefined, id: NoticeId): { onboarding: { hintsSeen: string[] } } | null {
  store(id, "1");
  return hintSeenPatch(record, id);
}
