import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { importLegacyMemory } from "../memory-library-import.ts";
import { closeMessageDb } from "../message-db.ts";
import { WORKSPACES_DIR, writeMemoryFile } from "../workspace.ts";
import { createMemoryLibraryRoutes } from "./memory-library.ts";
import type { RouteContext } from "./table.ts";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  rmSync(WORKSPACES_DIR, { recursive: true, force: true });
});

const routes = createMemoryLibraryRoutes({
  dataDir: DATA_DIR, bot: (id) => ({ id, name: id }), owner: () => null, aboutMe: { read: () => "", write: () => undefined }, today: () => "2026-12-25", changed: () => undefined, seenLearnings: () => undefined,
});

async function imported(bot: string): Promise<unknown> {
  let body: { imported?: unknown } = {};
  const path = `/api/bots/${bot}/library`;
  await routes({
    req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://x${path}`), path, method: "GET",
    json: (_res: ServerResponse, _status: number, data: unknown) => { body = data as typeof body; }, readBody: async () => null,
  } as unknown as RouteContext);
  return body.imported;
}

it("reports a move from the old memory files only for a bot that had any", async () => {
  writeMemoryFile("scout", "# Memory\n\nPrefers metric units\n");
  importLegacyMemory({ dataDir: DATA_DIR, layers: ["scout", "fresh"], today: "2026-12-25", profile: null });
  expect(await imported("scout")).toMatchObject({ inputs: 1, mapped: 1 });
  expect(await imported("fresh")).toBeNull();
});
