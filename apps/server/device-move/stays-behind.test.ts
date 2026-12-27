import { expect, it } from "vite-plus/test";

import type { BotRecord } from "../store.ts";
import { hasOwnSettings, staysBehind, type StaysBehindDeps } from "./stays-behind.ts";

const FRESH = {
  id: "main", threadId: "chat", name: "Tako", title: "", description: "", soul: "", notifications: true, color: "chrome", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, resumeCursors: {}, createdAt: 1, cloudBackend: "vps", defaultBot: {},
} as unknown as BotRecord;

it("counts no settings of the person's own on a main bot nobody changed", () => {
  expect(hasOwnSettings(FRESH, null, {})).toBe(false);
  expect(hasOwnSettings({ ...FRESH, readsOtherChats: true }, null, {})).toBe(false);
});

it.each([
  { readsOtherChats: false }, { limitMode: "ask" }, { notifications: false }, { memoryEnabled: false }, { composio: false }, { voiceNotes: false },
  { xResearch: true }, { fallback: [] }, { connectorTools: {} }, { cacheKeepWarm: false },
  { approvals: "read-only" }, { section: "Garden" }, { pinned: true },
] as Array<Partial<BotRecord>>)("counts %o as a setting of the person's own", (setting) => {
  expect(hasOwnSettings({ ...FRESH, ...setting }, null, {})).toBe(true);
});

it("counts a spending cap and an app account choice", () => {
  expect(hasOwnSettings(FRESH, 5, {})).toBe(true);
  expect(hasOwnSettings(FRESH, null, { gmail: "ca_work" })).toBe(true);
});

it.each([
  ["Windows", "C:\\Users\\someone\\.tako", "\\"],
  ["Linux", "/home/someone/.tako", "/"],
])("names a helper's own copy of the code and a folder outside Tako's as staying behind on %s, and not a folder that goes along", async (_where, dataDir, slash) => {
  const copy = [dataDir, "worktrees", "garden", "tako-0a1b2c3d"].join(slash);
  const outside = `${dataDir}-old${slash}garden`;
  const inTheWorkspace = [dataDir, "workspaces", "main", "garden"].join(slash);
  const none = () => [];
  const deps: StaysBehindDeps = {
    dataDir, waits: none, webhooks: none, goalRoutines: none, jobs: none, messengers: none, toolServers: () => ({}), enginesReady: async () => new Set(["claude"]),
    heldTurns: none, laterRuns: none, waitingEmails: none, hasTasks: () => false, spendingCap: () => null, browserSession: () => "main",
  };
  const tasks = [copy, outside, inTheWorkspace].map((cwd, index) => ({ threadId: `chat-${index}`, title: "", createdAt: 1, updatedAt: 1, unread: false, resumeCursors: {}, cwd }));
  expect(await staysBehind(deps, { ...FRESH, tasks }, "desk")).toEqual([{ kind: "folder", names: [outside, copy].sort() }]);
});
