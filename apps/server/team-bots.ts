import { approvalModeFor } from "../../packages/shared/approval-mode.ts";
import type { BotRecord, GroupRecord } from "./store.ts";

export const TEAM_BOTS_SECTION = "Team Bots";

type Source = Pick<BotRecord, "id" | "name" | "title" | "description" | "soul" | "color" | "mascotExpression" | "mascotBody" | "look" | "takoBody" | "mascotFaceColor"
  | "modelSelection" | "visibility" | "access" | "toolScope" | "createdBy" | "reportsTo" | "approvalMode" | "autoApprove" | "approvalGrant">;

/** Security invariant: who the bot is, never what it knows or can sign in to: no memory, chats, connected apps, vault, browser
 * profile or folder. It runs at its source's level or lower, never at the Full access a new bot starts with. */
export function teamBotProfile(source: Source) {
  const level = approvalModeFor(source);
  return {
    approvalMode: level === "custom" ? "ask" as const : level,
    name: source.name, title: source.title, description: source.description, soul: source.soul ?? "", color: source.color,
    ...(source.mascotExpression ? { mascotExpression: source.mascotExpression } : {}),
    ...(source.mascotBody ? { mascotBody: source.mascotBody } : {}),
    ...(source.look ? { look: source.look } : {}),
    ...(source.takoBody ? { takoBody: source.takoBody } : {}),
    ...(source.mascotFaceColor ? { mascotFaceColor: source.mascotFaceColor } : {}),
    modelSelection: structuredClone(source.modelSelection),
    ...(source.visibility ? { visibility: structuredClone(source.visibility) } : {}),
    ...(source.access ? { access: structuredClone(source.access) } : {}),
    ...(source.toolScope ? { toolScope: structuredClone(source.toolScope) } : {}),
    ...(source.createdBy ? { createdBy: source.createdBy } : {}),
    ...(source.reportsTo ? { reportsTo: source.reportsTo } : {}),
    section: TEAM_BOTS_SECTION,
    teamBot: true as const,
    teamCopyOf: source.id,
    composio: false,
    readsOtherChats: false,
  };
}

export function seatsToMake(memberIds: readonly string[], bots: readonly Pick<BotRecord, "id" | "teamBot" | "teamCopyOf" | "hidden">[]): number {
  return memberIds.filter((id) => !bots.some((bot) => (bot.id === id && bot.teamBot) || (bot.teamCopyOf === id && !bot.hidden))).length;
}

export function seatTeamBots(group: Pick<GroupRecord, "memberIds" | "holds" | "heldMessages">, teamBotFor: (id: string) => Pick<BotRecord, "id"> | null): boolean {
  const swap = new Map(group.memberIds.flatMap((id) => {
    const team = teamBotFor(id);
    return team && team.id !== id ? [[id, team.id] as const] : [];
  }));
  if (!swap.size) return false;
  const to = (id: string) => swap.get(id) ?? id;
  group.memberIds = [...new Set(group.memberIds.map(to))];
  for (const key of ["holds", "heldMessages"] as const) {
    const map = group[key];
    if (map) (group as Record<typeof key, unknown>)[key] = Object.fromEntries(Object.entries(map).map(([botId, value]) => [to(botId), value]));
  }
  return true;
}
