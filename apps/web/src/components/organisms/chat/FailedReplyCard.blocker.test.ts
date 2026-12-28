// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fixture, showFailedReply, unmount } from "@/testing/failed-reply-card";
import type { Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "darwin" } }, ready: true }),
}));

const { failedTurnTool } = await import("../../../../../../packages/shared/failed-turn");

const T0 = Date.now();

fixture.instances = [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true } } as InstanceInfo];
fixture.bots = [{ id: "echo", name: "Echo", modelSelection: { instanceId: "claude", model: "sonnet" } } as Bot];

const ask: Message = { id: "ask", role: "user", kind: "text", at: T0 + 1, text: "book it" };
const show = async (tool: NonNullable<Message["tool"]>) => {
  const row: Message = { id: `row-${Math.random()}`, role: "bot", kind: "activity", at: T0 + 2, tool };
  return showFailedReply([ask, row], { onRetry: vi.fn() });
};

beforeEach(() => fixture.dispatch.mockClear());
afterEach(unmount);

describe("the browser blocker card", () => {
  it("says what stuck and offers Take over, Skip and Stop", async () => {
    const buttons = await show(failedTurnTool("stopped: the same browser step did nothing 3 times on shop.example.com", { blocker: { kind: "loop", site: "shop.example.com" } }));
    expect(document.body.textContent).toContain("Stopped so it doesn't keep trying");
    expect(document.body.textContent).toContain("The same browser step did nothing 3 times in a row on shop.example.com.");
    expect(buttons.map((button) => button.textContent)).toEqual(["Take over", "Skip", "Stop"]);
    await act(async () => buttons[1]!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "send", botId: "echo", threadId: "main", text: "Skip that step and carry on with the rest." }));
    expect(document.querySelector("[data-notice-tone]")).toBeNull();
  });

  it("offers no take-over where the site itself said no", async () => {
    const buttons = await show(failedTurnTool("stopped: bank.example.com was tried again", { blocker: { kind: "credentials", site: "bank.example.com" } }));
    expect(document.body.textContent).toContain("bank.example.com refused the sign-in details, so it won't try them again.");
    expect(buttons.map((button) => button.textContent)).toEqual(["Skip", "Stop"]);
  });
});
