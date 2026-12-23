import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { McpOAuthStore } from "./mcp-oauth-store.ts";
import { isComposioUrl } from "./mcp-registry.ts";
import { lastGoodPath } from "./registry-file.ts";
import { parseJson, type JsonObject, type JsonValue } from "./schema.ts";

const settingsSchema = z.record(z.string(), z.json());
const COMPOSIO_FILES = ["composio-key-followed.json", "composio-connect-apps.json", "composio-auth-configs.json"];

const isObject = (value: JsonValue | undefined): value is JsonObject => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isComposioServer = (server: JsonValue): boolean => isObject(server) && typeof server.url === "string" && isComposioUrl(server.url);

function cleanConfig(file: string): string[] {
  if (!existsSync(file)) return [];
  let stored: JsonObject;
  try {
    const parsed = settingsSchema.safeParse(parseJson(readFileSync(file, "utf8")));
    if (!parsed.success) return [];
    stored = parsed.data;
  } catch {
    return [];
  }
  const { composio, ...kept } = stored;
  const servers = isObject(kept.mcpServers) ? Object.entries(kept.mcpServers) : [];
  const removed = servers.filter(([, server]) => isComposioServer(server));
  if (composio === undefined && !removed.length) return [];
  if (removed.length) kept.mcpServers = Object.fromEntries(servers.filter(([, server]) => !isComposioServer(server)));
  writeFileAtomic(file, JSON.stringify(kept, null, 2), { mode: 0o600 });
  return removed.map(([, server]) => String((server as JsonObject).url));
}

/** Removes what Composio left in the data folder and returns the addresses of its servers that were in the settings.
 * Safe at every start: an old backup can bring any of it back. */
export function removeComposioData(dataDir: string): string[] {
  const config = join(dataDir, "config.json");
  const urls = new Set<string>();
  const attempt = (what: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      console.error(`[composio] could not remove ${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  for (const file of [config, lastGoodPath(config)]) attempt("its settings", () => { for (const url of cleanConfig(file)) urls.add(url); });
  attempt("its sign-in", () => new McpOAuthStore(join(dataDir, "mcp-oauth.json")).deleteWhere(isComposioUrl));
  for (const file of COMPOSIO_FILES) attempt(file, () => rmSync(join(dataDir, file), { force: true }));
  return [...urls];
}
