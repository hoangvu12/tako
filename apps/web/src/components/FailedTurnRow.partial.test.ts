import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { InstanceInfo, Message } from "@/state/store";
import { failedTurnTool } from "../../../../packages/shared/failed-turn";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { dispatch: vi.fn() };
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, config: {}, instances: [] as InstanceInfo[], bots: [] }, dispatch: fixture.dispatch, refreshInstances: vi.fn(), refreshModels: vi.fn() }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "darwin" }, localComputer: { available: true } }, ready: true }),
  useCaptionChrome: () => ({}),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => null }));

const { FailedTurnRow } = await import("./ChatView");
const { activityPreview } = await import("@/lib/failed-turn");
const { eventOf } = await import("@/lib/event-of");
const cause = "Stopped because the tool call “read_file” failed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const show = (tool: NonNullable<Message["tool"]>) => renderToStaticMarkup(createElement(FailedTurnRow, { tool, engine: undefined, onRetry: vi.fn() }));

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

describe("a turn whose reply came back but a step failed", () => {
  it("reads as one quiet line, not as a broken turn, with the cause one press away", () => {
    const tool = failedTurnTool(cause, { terminal: true, partial: true });
    expect(show(tool)).toBe("");
    expect(eventOf({ id: "m1", role: "bot", kind: "activity", at: 1, tool }, { botId: "fox" })).toMatchObject({ words: "Partly done", tone: "quiet", opens: { kind: "text", text: cause } });
  });

  it("shows nothing under a reply that already said what failed", () => {
    expect(show(failedTurnTool(cause, { terminal: true, partial: true, owned: true }))).toBe("");
    expect(failedTurnTool(cause, { owned: true })).not.toHaveProperty("owned");
  });

  it("is still the red failure row when the turn did not finish", () => {
    const html = show(failedTurnTool(cause, { terminal: true }));
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("partly done");
  });

  it("says partly done in the chat list preview too", () => {
    expect(activityPreview(failedTurnTool(cause, { partial: true }), undefined)).toBe("Partly done: a step didn't work");
    expect(activityPreview(failedTurnTool(cause), undefined)).not.toContain("partly done");
  });
});
