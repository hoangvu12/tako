import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appSlug } from "./app-sign-ins.ts";
import { writeFileAtomic } from "./atomic.ts";
import { composioConnectServer, manageAppConnection, type AppConnection } from "./composio-connect.ts";
import type { StoredRemoteMcpServer } from "./mcp-registry.ts";
import type { RemoteMcpSpec } from "./contracts.ts";

const CONNECTED_READ_MS = 15_000;
const APPS_FILE = "composio-connect-apps.json";

export interface ComposioConnectAppsDeps {
  dataDir: string;
  servers(): Record<string, unknown> | undefined;
  signedIn(name: string, server: StoredRemoteMcpServer): boolean;
  withToken(name: string, server: StoredRemoteMcpServer): Promise<RemoteMcpSpec | null>;
  manage?: typeof manageAppConnection;
  now?: () => number;
}

export function createComposioConnectApps(deps: ComposioConnectAppsDeps) {
  const now = deps.now ?? Date.now, manage = deps.manage ?? manageAppConnection;
  const file = join(deps.dataDir, APPS_FILE);
  const tracked = (): string[] => {
    try { const list = JSON.parse(readFileSync(file, "utf8")) as unknown; return Array.isArray(list) ? list.flatMap((s) => appSlug(s) ?? []) : []; } catch { return []; }
  };
  let connectedRead: { at: number; slugs: Promise<string[]> } | null = null;
  const save = (list: string[]) => {
    connectedRead = null;
    try { writeFileAtomic(file, JSON.stringify(list), { mode: 0o600 }); } catch {}
  };

  async function connected(): Promise<string[]> {
    const found = composioConnectServer(deps.servers());
    const spec = found && deps.signedIn(found.name, found.server) ? await deps.withToken(found.name, found.server).catch(() => null) : null;
    if (!spec) return [];
    const answers = await Promise.all(tracked().slice(-40).map(async (slug) => ({ slug, answer: await manage(spec, slug, undefined, "list").catch(() => null) })));
    return answers.filter(({ answer }) => answer?.status === "connected").map(({ slug }) => slug);
  }

  return {
    noted(input: string, status: AppConnection["status"]): void {
      const slug = appSlug(input);
      if (!slug) return;
      const list = tracked();
      if ((status === "connected" || status === "waiting" || status === "started") && !list.includes(slug)) save([...list, slug].slice(-200));
      else if (status === "none" && list.includes(slug)) save(list.filter((s) => s !== slug));
    },
    connectedSlugs(): Promise<string[]> {
      if (!connectedRead || now() - connectedRead.at >= CONNECTED_READ_MS) {
        connectedRead = { at: now(), slugs: connected().catch(() => []) };
      }
      return connectedRead.slugs;
    },
  };
}
