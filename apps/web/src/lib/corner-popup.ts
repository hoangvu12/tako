import { emailGateDone } from "@/lib/email-gate";
import { hintSeen, MET_CHIEF_HINT, welcomeDue, type WelcomeViewer } from "@/lib/onboarding";
import type { AppState } from "@/state/store";

export function cornerPopupWaits(state: AppState,
  { quiet = false, idle = false, viewer, duringFirstChat = false }: { quiet?: boolean; idle?: boolean; viewer?: WelcomeViewer | null; duringFirstChat?: boolean } = {}): boolean {
  const busy = idle && (state.bots.some(bot => bot.busy || bot.tasks?.some(task => task.busy)));
  const setup = state.welcomeOpen
    || welcomeDue(state.config, { remoteClient: false, legacyDone: emailGateDone(), ...(viewer ? { canSave: viewer.canSave } : {}) });
  return !state.connected || !state.config || setup || busy || quiet || (!duringFirstChat && firstChatQuiet(state))
    || state.appSettingsOpen || state.settingsOpen || state.pluginsOpen || state.shortcutsOpen;
}

/** No bot has finished a turn yet: a new install's first chat. Promotions wait for its first reply. Unknown (null)
 * until the first snapshot has loaded the bots. */
export function firstReplyPending(state: Pick<AppState, "bots" | "hydrated">): boolean | null {
  if (!state.hydrated) return null;
  const answered = (usage: { turns: number } | undefined) => (usage?.turns ?? 0) > 0;
  return !state.bots.some((bot) => bot.tasks?.some((task) => answered(task.usage)));
}

/** After a first run that met the Chief, its first conversation stays the person's: every corner notice waits until
 * they have written and had a reply. */
export function firstChatQuiet(state: Pick<AppState, "bots" | "hydrated" | "config">): boolean {
  return hintSeen(state.config?.onboarding, MET_CHIEF_HINT) && firstReplyPending(state) !== false;
}
