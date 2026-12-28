// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Bot, type useStore } from "@/state/store";
import type { OwnMcpServerRow } from "../../../../packages/shared/own-mcp-servers";
import { setLocale } from "./i18n";
import { useBotMcpServers } from "./own-mcp-servers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OWN: OwnMcpServerRow[] = [
  { name: "github", source: "claudeCode" },
  { name: "files", source: "claudeCode", startedBy: ["cursorAgent"] },
  { name: "docs", source: "codex", problem: "sign-in" },
];
const AIS = [["claude", "claudeAgent", "Claude"], ["cursor", "cursorAgent", "Cursor"]].map(([instanceId, driverKind, displayName]) => ({ instanceId, driverKind, displayName }));

let root: Root;
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ servers: [{ name: "notes", enabled: true }], own: OWN })));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

async function listOf(settings: Partial<Bot>, ai = "claude") {
  const patches: object[] = [];
  const shown = {} as { now: ReturnType<typeof useBotMcpServers> };
  const bot = { id: "b1", modelSelection: { instanceId: ai, model: "m" }, ...settings } as Bot;
  function Screen() { shown.now = useBotMcpServers(bot, (patch) => { patches.push(patch); }); return null; }
  const store = { state: { ...initialState, instances: AIS }, dispatch: () => {} } as unknown as ReturnType<typeof useStore>;
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(Screen) })));
  await vi.waitFor(() => expect(shown.now.servers).toHaveLength(4));
  const row = (name: string) => shown.now.servers!.find((server) => server.name === name)!;
  return { shown, patches, row };
}

it("puts the servers of the person's AI apps after the added ones, on until the bot turns one off", async () => {
  const { shown, patches, row } = await listOf({});
  expect(shown.now.servers!.map(({ name, on, ownHint }) => [name, on, ownHint])).toEqual([
    ["notes", true, undefined], ["github", true, "From Claude Code"], ["files", true, "From Claude Code"],
    ["docs", true, "From Codex. Sign in first, in connect apps."],
  ]);
  expect(shown.now.usesAll).toBe(true);
  row("github").toggle();
  row("notes").toggle();
  expect(patches).toEqual([{ mcpServersOff: ["github"] }, { mcpServers: [] }]);
});

it("turns one back on, and all of them at once", async () => {
  const { shown, patches, row } = await listOf({ mcpServersOff: ["github", "docs"] });
  expect(row("github").on).toBe(false);
  expect(shown.now.usesAll).toBe(false);
  row("github").toggle();
  shown.now.useAll();
  expect(patches).toEqual([{ mcpServersOff: ["docs"] }, { mcpServers: null, mcpServersOff: [] }]);
});

it("keeps on what the bot's own AI starts by itself, and says that AI can start others", async () => {
  const onCursor = await listOf({ mcpServersOff: ["files", "github"] }, "cursor");
  expect(onCursor.row("files")).toMatchObject({ on: true, locked: true, ownHint: "Cursor always starts it" });
  expect(onCursor.row("github")).toMatchObject({ on: false, locked: false });
  expect(onCursor.shown.now.alsoStartedByItsAi).toBe("Cursor can also start servers that aren't listed here. Turn those off in Cursor.");
  act(() => root.unmount());
  const onClaude = await listOf({ mcpServersOff: ["files"] });
  expect(onClaude.row("files")).toMatchObject({ on: false, locked: false });
  expect(onClaude.shown.now.alsoStartedByItsAi).toBeUndefined();
});
