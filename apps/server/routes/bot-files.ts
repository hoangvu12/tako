import { READ_PARAM } from "../../../packages/shared/device-link.ts";
import type { BotFilesCleaned, BotFilesRefusal } from "../../../packages/shared/storage-api.ts";
import { createBotFiles, type BotFilesDeps } from "../bot-files.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const LISTING = "/api/storage/bot-files";
const CHAT_FOLDER = /^\/api\/storage\/bot-files\/([\w-]+)\/([\w-]+)$/;

const REFUSED: Record<BotFilesRefusal, { status: number; error: string }> = {
  invalid: { status: 400, error: "That is not a chat's work folder." },
  missing: { status: 404, error: "That chat has no work folder." },
  linked: { status: 409, error: "That folder is a link to somewhere else, so it was left alone." },
  working: { status: 409, error: "The bot is working in that chat. Try again when it is done." },
  failed: { status: 500, error: "Some files could not be deleted. They may be open in another app." },
};

export function createBotFilesRoutes(deps: BotFilesDeps): RouteHandler {
  const files = createBotFiles(deps);
  return async ({ res, url, path, method, auth, json }) => {
    if (path !== LISTING && !path.startsWith(LISTING + "/")) return PASS;
    res.setHeader("cache-control", "no-store");
    if (!ownerOrAdmin(auth)) { json(res, 403, { error: "Only an admin can see or clean up the bots' files." }); return; }
    if (path === LISTING) {
      if (method === "GET") json(res, 200, await files.report(url.searchParams.get(READ_PARAM) === "known" ? 0 : undefined));
      else json(res, 405, { error: "method not allowed" });
      return;
    }
    if (method !== "DELETE") { json(res, 405, { error: "method not allowed" }); return; }
    const ids = CHAT_FOLDER.exec(path);
    const cleaned = ids ? await files.clean(ids[1]!, ids[2]!) : { ok: false as const, refusal: "invalid" as const };
    if (cleaned.ok) json(res, 200, { freedBytes: cleaned.freedBytes } satisfies BotFilesCleaned);
    else json(res, REFUSED[cleaned.refusal].status, { error: REFUSED[cleaned.refusal].error, code: cleaned.refusal });
  };
}
