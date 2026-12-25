import { useState } from "react";
import { t } from "@/lib/i18n";
import { savedHereIfAllowed, type SavedStorage } from "@/lib/saved";

const SEEN_KEY = (teamId: string) => `tako.team-private-chats.${teamId}` as const;

/** Whether this team's sentence is still to be said here; saying it marks it said, so it shows in one private chat only. */
export function teamPrivateChatsLineDue(teamId: string, storage: Pick<SavedStorage, "getItem" | "setItem"> | null | undefined): boolean {
  if (!storage) return true;
  try {
    if (storage.getItem(SEEN_KEY(teamId))) return false;
    storage.setItem(SEEN_KEY(teamId), String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

/** Who can read a team bot's shared chats (its main chat, a routine's report). */
export function sharedChatAudience(team: string, onlyPeopleAdded?: boolean): string {
  return onlyPeopleAdded ? t("team.sharedHeaderPeople") : t("team.sharedHeader", { team });
}

/** Above the first private chat with any of the team's bots on this device, once: the same thing as a sentence. */
export function TeamPrivateFirstLine({ team }: { team: { id: string; name: string } }) {
  const [due] = useState(() => teamPrivateChatsLineDue(team.id, savedHereIfAllowed()));
  if (!due) return null;
  return <p role="status" data-team-private-chats className="mx-5 mb-2 text-[13px] text-ink-secondary">{t("team.privateChats", { team: team.name })}</p>;
}
