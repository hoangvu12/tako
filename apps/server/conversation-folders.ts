import { isAbsolute, join, relative, sep } from "node:path";

const ID = /^[A-Za-z0-9_-]{1,128}$/;

export function under(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function taskWorkspaceIds(cwd: string, dataDir: string): { botId: string; threadId: string } | null {
  const [botId, threadId] = relative(join(dataDir, "task-workspaces"), cwd).split(sep);
  return botId && threadId && ID.test(botId) && ID.test(threadId) ? { botId, threadId } : null;
}

export function savedFilesDir(dataDir: string, botId: string, threadId: string): string {
  return join(dataDir, "box-uploads", botId, threadId);
}
