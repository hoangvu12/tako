// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fixture, showFailedReply, unmount } from "@/testing/failed-reply-card";
import type { Bot, InstanceInfo, Message } from "@/state/store";
import type { RoutineRetry } from "@/lib/routine-retry";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "darwin" } }, ready: true }),
}));

const T0 = Date.now();

fixture.instances = [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true } } as InstanceInfo];
fixture.bots = [{ id: "echo", name: "Echo", modelSelection: { instanceId: "claude", model: "sonnet" } } as Bot];

const ask: Message = { id: "ask", role: "user", kind: "text", at: T0 + 1, text: "Remind me to review the week.", routineStart: { name: "Thursday review reminder", routineId: "r1" } };
let seq = 0;
const failed = (cause: string, patch: Partial<NonNullable<Message["tool"]>> = {}): Message => ({
  id: `failed-${++seq}`, role: "bot", kind: "activity", at: T0 + 2, tool: { name: `error: ${cause}`, ok: false, ...patch },
});

const show = (message: Message, onRetry: (() => void) | undefined, routine: RoutineRetry) => showFailedReply([ask, message], { onRetry, routine });
const labels = (buttons: HTMLButtonElement[]) => buttons.map((button) => button.textContent);

beforeEach(() => fixture.dispatch.mockClear());
afterEach(unmount);

describe("a failed run of a paused routine", () => {
  it("offers Try again, which runs it once more, and says it stays paused instead of asking to turn it on", async () => {
    const onRetry = vi.fn();
    const buttons = await show(failed("claude exited 3 before result: simulated crash", { reason: "cli_exit" }), onRetry, { state: "paused", routineId: "r1", name: "Thursday review reminder" });
    expect(labels(buttons)).toEqual(["Try again", "Open routine"]);
    const note = document.querySelector("[data-routine-retry=paused]")!.textContent!;
    expect(note).toContain("Thursday review reminder");
    expect(note).not.toMatch(/turn it on/i);
    expect(note).toMatch(/leaves it paused/);
    await act(async () => buttons[0]!.click());
    expect(onRetry).toHaveBeenCalledOnce();
    await act(async () => buttons[1]!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "openRoutine", routineId: "r1", botId: "echo" }));
  });
});
