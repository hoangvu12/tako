import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vite-plus/test";

export const SERVER_DIR = dirname(fileURLToPath(new URL("../index.ts", import.meta.url)));
export const ROOT = join(SERVER_DIR, "..", "..");
export const FAKE_CLAUDE_CLI = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
export const TEST_CAPABILITY_KEY = "index-fixture-internal-capability";

export async function mintTestCapability(
  baseUrl: string,
  botId: string,
  threadId: string,
  options: { kind?: "agents" | "connectors" | "computer"; skillAuthoring?: boolean; deliversSavedFiles?: boolean } = {},
): Promise<string> {
  const response = await fetch(`${baseUrl}/api/testing/internal-capability`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-tako-test-capability": TEST_CAPABILITY_KEY,
    },
    body: JSON.stringify({
      botId,
      threadId,
      kind: options.kind ?? "agents",
      skillAuthoring: options.skillAuthoring ?? false,
      ...(options.deliversSavedFiles ? { deliversSavedFiles: true } : {}),
    }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { token: string }).token;
}

export const readJsonFileWhenReady = async <T = unknown>(file: string, timeout = 5_000): Promise<T> => {
  let parsed: unknown;
  await expect.poll(() => {
    try {
      parsed = JSON.parse(readFileSync(file, "utf8"));
      return true;
    } catch {
      return false;
    }
  }, { timeout }).toBe(true);
  return parsed as T;
};

export function readEventLog(dataDir: string, threadId: string): any[] {
  const file = join(dataDir, "events", `${threadId}.ndjson`);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
}
