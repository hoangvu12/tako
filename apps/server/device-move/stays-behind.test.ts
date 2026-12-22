import { expect, it } from "vite-plus/test";

import type { BotRecord } from "../store.ts";
import { hasOwnSettings } from "./stays-behind.ts";

const FRESH = {
  id: "main", threadId: "chat", name: "Takodachi", title: "", description: "", soul: "", notifications: true, color: "chrome", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, resumeCursors: {}, createdAt: 1, cloudBackend: "vps", defaultBot: {},
} as unknown as BotRecord;

it("counts no settings of the person's own on a main bot nobody changed", () => {
  expect(hasOwnSettings(FRESH, null, {})).toBe(false);
  expect(hasOwnSettings({ ...FRESH, suggestions: true, readsOtherChats: true, alwaysAllow: [] }, null, {})).toBe(false);
});

it.each([
  { suggestions: false }, { readsOtherChats: false }, { limitMode: "ask" }, { notifications: false }, { memoryEnabled: false }, { composio: false }, { voiceNotes: false },
  { xResearch: true }, { fallback: [] }, { connectorTools: {} }, { cacheKeepWarm: false }, { alwaysAllow: ["Bash"] },
  { approvalMode: "ask" }, { section: "Garden" }, { pinned: true },
] as Array<Partial<BotRecord>>)("counts %o as a setting of the person's own", (setting) => {
  expect(hasOwnSettings({ ...FRESH, ...setting }, null, {})).toBe(true);
});

it("counts a spending cap and an app account choice", () => {
  expect(hasOwnSettings(FRESH, 5, {})).toBe(true);
  expect(hasOwnSettings(FRESH, null, { gmail: "ca_work" })).toBe(true);
});
