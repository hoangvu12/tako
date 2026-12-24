import type { ChatBackup } from "../host/chat-backup.ts";
import { sendBackupFile } from "../workspace-backup-http.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createChatBackupRoutes(deps: {
  ready: ChatBackup["ready"];
  ask(botId: string, threadId: string): { status: number; body: Record<string, unknown> };
}): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (method === "POST" && path === "/api/chat-backup") {
      const { botId, threadId } = await readBody(req);
      const asked = deps.ask(String(botId), String(threadId));
      return json(res, asked.status, asked.body);
    }
    const id = /^\/api\/chat-backup\/([\w-]+)$/.exec(path)?.[1];
    if (!id || method !== "GET") return PASS;
    const file = deps.ready(id);
    if (!file) return json(res, 404, { error: "This backup is no longer here. Ask for a new one." });
    await sendBackupFile(res, file.path, file.name);
  };
}
