import { extname } from "node:path";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { KeptFiles } from "./kept-files.ts";

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".woff2": "font/woff2" };

export function createFilesRoute({ files, bot }: { files: KeptFiles; bot(id: string): unknown }): RouteHandler {
  return async ({ res, path, method, json }) => {
    const [, botId, name] = /^\/api\/bots\/([\w-]+)\/designs\/files\/([\w.-]+)$/.exec(path) ?? [];
    if (!botId || !name || method !== "GET") return PASS;
    const bytes = bot(botId) ? await files.read(botId, name) : null;
    if (!bytes) return json(res, 404, { error: "This file is gone." });
    res.writeHead(200, { "content-type": TYPES[extname(name)]!, "content-length": String(bytes.length), "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
    res.end(bytes);
  };
}
