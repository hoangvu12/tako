import { conversationLanguage, serverLine } from "./server-lines.ts";

export type LateBecause = "full_disk" | "archived";

const LINES = { full_disk: "server.runs.lateFullDisk", archived: "server.runs.lateArchived" } as const;

export const lateRow = (threadId: string, because: LateBecause, name: string) =>
  ({ role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(conversationLanguage(threadId), LINES[because], { name })}`, ok: true } }) as const;
