import { emailGateDone } from "@/lib/email-gate";
import { hintSeen, MET_CHIEF_HINT, welcomeDue, type WelcomeViewer } from "@/lib/onboarding";
import type { AppState } from "@/state/store";

export function cornerPopupWaits(state: AppState,
  { quiet, viewer }: { quiet: boolean; viewer: WelcomeViewer | null }): boolean {
  const busy = state.bots.some(bot => bot.busy || bot.tasks?.some(task => task.busy));
  const setup = state.welcomeOpen
    || welcomeDue(state.config, { legacyDone: emailGateDone(), ...(viewer ? { canSave: viewer.canSave } : {}) });
  return !state.connected || !state.config || setup || busy || quiet
    || state.appSettingsOpen || state.settingsOpen || state.pluginsOpen || state.shortcutsOpen;
}

export function firstReplyPending(state: Pick<AppState, "bots" | "hydrated">): boolean | null {
  if (!state.hydrated) return null;
  const answered = (usage: { turns: number } | undefined) => (usage?.turns ?? 0) > 0;
  return !state.bots.some((bot) => bot.tasks?.some((task) => answered(task.usage)));
}

export function firstChatQuiet(state: Pick<AppState, "bots" | "hydrated" | "config">): boolean {
  return hintSeen(state.config?.onboarding, MET_CHIEF_HINT) && firstReplyPending(state) !== false;
}
