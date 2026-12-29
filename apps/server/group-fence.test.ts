import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

import { GROUP_ALLOWED_PARTS, GROUP_ALLOWED_TOOLS, groupRouteRefused, groupSearchesTheWeb } from "./group-fence.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  if (entry.isDirectory()) return entry.name === "testing" ? [] : sources(join(dir, entry.name));
  return entry.name.endsWith(".ts") && !entry.name.includes(".test.") ? [join(dir, entry.name)] : [];
});

describe("what a chat-app group's turn may reach", () => {
  it("refuses every internal route in the source but the engine's hooks and its own long results", () => {
    const paths = new Set(sources(ROOT).flatMap((file) => [...readFileSync(file, "utf8").matchAll(/\/api\/internal\/[a-z][a-z0-9/-]*[a-z0-9]/g)].map((match) => match[0])));
    expect(paths.size).toBeGreaterThan(40);
    for (const needed of ["/api/internal/threads", "/api/internal/session-search"]) expect(paths.has(needed), needed).toBe(true);
    const open = [...paths].filter((path) => ["GET", "POST", "PUT", "PATCH", "DELETE"].some((method) => !groupRouteRefused(method, path))).sort();
    expect(open).toEqual(["/api/internal/hook", "/api/internal/read-file", "/api/internal/tool-output"]);
  });

  it("takes the method as well as the path", () => {
    expect(groupRouteRefused("POST", "/api/internal/hook")).toBe(false);
    expect(groupRouteRefused("post", "/api/internal/hook")).toBe(false);
    expect(groupRouteRefused("GET", "/api/internal/hook")).toBe(true);
    expect(groupRouteRefused("DELETE", "/api/internal/tool-output")).toBe(true);
    expect(groupRouteRefused("POST", "/api/internal/hook/x")).toBe(true);
    expect(groupRouteRefused("POST", "/api/internal/threads")).toBe(true);
  });

  it("mounts only the engine's hooks and keeps only the bot's memory, where the message came from, how to read that and what a group is", () => {
    expect([...GROUP_ALLOWED_TOOLS]).toEqual(["hooks"]);
    expect([...GROUP_ALLOWED_PARTS].sort()).toEqual(["channel", "coordination", "memory", "memory-changes", "webhook"]);
  });
});

it("takes only Claude's own search for a web search, not an added tool with its name", () => {
  expect(groupSearchesTheWeb({ provider: "claudeAgent", tool: "WebSearch" })).toBe(true);
  expect(groupSearchesTheWeb({ provider: "codex", tool: "WebSearch" })).toBe(false);
  expect(groupSearchesTheWeb({ provider: "claudeAgent", tool: "mcp__notes__WebSearch" })).toBe(false);
});
