import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { isRecord } from "../../packages/shared/json.ts";
import { writeFileAtomic } from "./atomic.ts";
import type { McpServerSpec } from "./contracts.ts";
import { DRY_RUN_NAME_ENV, DRY_RUN_UPSTREAM_ENV } from "./dry-run-env.ts";
import { toolUiResource } from "./mcp-app-observer.ts";

export const MCP_APP_CATALOG_STALE_MS = 7 * 24 * 60 * 60_000;

export type UiExtensionState = "ok" | "refused" | "unknown";

export interface McpAppCatalogEntry {
  apps: boolean;
  uiExtension: UiExtensionState;
  at: number;
}

interface StoredEntry extends McpAppCatalogEntry {
  hash: string;
}

type Json = Record<string, unknown>;

export const MCP_RESTART_ENV = "TAKO_MCP_RESTART";

export const HARNESS_SET_MCP_ENV: ReadonlySet<string> = new Set([MCP_RESTART_ENV, DRY_RUN_NAME_ENV, DRY_RUN_UPSTREAM_ENV]);

/** Headers are left out, so a refreshed sign-in token is the same server, and so is the restart count, so a restarted
 * server keeps its apps; hashed, so no credential is stored. */
export function mcpServerConfigHash(server: McpServerSpec | Json): string {
  const record = server as Json;
  const { [MCP_RESTART_ENV]: _restarts, ...env } = isRecord(record.env) ? record.env : {};
  const identity = typeof record.url === "string"
    ? { type: record.type === "sse" ? "sse" : "http", url: record.url }
    : { command: record.command, args: Array.isArray(record.args) ? record.args : [], env };
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

const hasUi = (tool: unknown): boolean => isRecord(tool) && typeof tool.name === "string" && Boolean(toolUiResource(tool));

function isEntry(value: unknown): value is StoredEntry {
  return isRecord(value) && typeof value.hash === "string" && typeof value.apps === "boolean"
    && (value.uiExtension === "ok" || value.uiExtension === "refused" || value.uiExtension === "unknown")
    && typeof value.at === "number";
}

export class McpAppCatalog {
  private readonly file: string | null;
  private entries: Map<string, StoredEntry> | null = null;

  constructor(file: string | null) {
    this.file = file;
  }

  private load(): Map<string, StoredEntry> {
    if (this.entries) return this.entries;
    this.entries = new Map();
    if (!this.file) return this.entries;
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      const servers = isRecord(parsed) && parsed.v === 1 && isRecord(parsed.servers) ? parsed.servers : {};
      for (const [name, entry] of Object.entries(servers)) if (isEntry(entry)) this.entries.set(name, entry);
    } catch { /* none yet, or unreadable: learned again */ }
    return this.entries;
  }

  private save(): void {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
      writeFileAtomic(this.file, JSON.stringify({ v: 1, servers: Object.fromEntries(this.load()) }, null, 2), { mode: 0o600 });
    } catch (error) {
      console.error("mcp apps: could not save the app catalog", error);
    }
  }

  get(name: string, server: McpServerSpec | Json): McpAppCatalogEntry | undefined {
    const entry = this.load().get(name);
    if (!entry || entry.hash !== mcpServerConfigHash(server)) return undefined;
    const { hash: _hash, ...rest } = entry;
    return rest;
  }

  stale(name: string, server: McpServerSpec | Json): boolean {
    const entry = this.get(name, server);
    return !entry || Date.now() - entry.at > MCP_APP_CATALOG_STALE_MS;
  }

  private put(name: string, server: McpServerSpec | Json, update: (previous: McpAppCatalogEntry | undefined) => McpAppCatalogEntry): McpAppCatalogEntry {
    const next = update(this.get(name, server));
    const entries = this.load();
    const before = entries.get(name);
    const stored: StoredEntry = { ...next, hash: mcpServerConfigHash(server) };
    entries.set(name, stored);
    const { at: _a, ...was } = before ?? { at: 0 };
    const { at: _b, ...now } = stored;
    if (!before || JSON.stringify(was) !== JSON.stringify(now) || stored.at - before.at > 60 * 60_000) this.save();
    return next;
  }

  recordList(name: string, server: McpServerSpec | Json, tools: unknown[], uiExtension?: UiExtensionState): McpAppCatalogEntry {
    return this.put(name, server, (previous) => ({
      apps: tools.some(hasUi),
      uiExtension: uiExtension ?? previous?.uiExtension ?? "unknown",
      at: Date.now(),
    }));
  }

  recordTool(name: string, server: McpServerSpec | Json, definition: unknown): McpAppCatalogEntry | undefined {
    if (!hasUi(definition)) return undefined;
    return this.put(name, server, (previous) => ({
      apps: true,
      uiExtension: previous?.uiExtension ?? "unknown",
      at: previous?.at ?? Date.now(),
    }));
  }

  forget(name: string): void {
    if (this.load().delete(name)) this.save();
  }
}
