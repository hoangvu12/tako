// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { fixture, showFailedReply, unmount } from "@/testing/failed-reply-card";
import type { Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "darwin" } }, ready: true }),
}));
const opened = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/app-links", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/app-links")>(), openExternalLink: async (url: string) => { opened.push(url); } }));

const { failedTurnTool } = await import("../../../../../../packages/shared/failed-turn");

const T0 = Date.now();
fixture.instances = [{ instanceId: "antigravity", driverKind: "antigravityAgent", displayName: "Antigravity", access: "plan",
  snapshot: { state: "available", authenticated: true }, models: { default: "gemini", options: [{ id: "gemini", label: "Gemini" }] } } as unknown as InstanceInfo];
fixture.bots = [{ id: "kai", name: "Kai", modelSelection: { instanceId: "antigravity", model: "gemini" } } as Bot];

afterEach(async () => { await unmount(); opened.length = 0; });

let n = 0;
async function card(verifyUrl?: string) {
  n += 1;
  const ask: Message = { id: `ask-${n}`, role: "user", kind: "text", at: T0 + 1, text: "plan my week" };
  const failed: Message = { id: `failed-${n}`, role: "bot", kind: "activity", at: T0 + 2,
    tool: failedTurnTool("Google needs you to verify this account before Antigravity can answer.", { reason: "account_check", errorRef: "D-7F3K", ...(verifyUrl ? { verifyUrl } : {}) }) };
  return showFailedReply([ask, failed], { onRetry: vi.fn() });
}

describe("an Antigravity account Google holds for verification", () => {
  it("says so in one sentence and opens Google's page from the row's own field", async () => {
    const buttons = await card("https://accounts.google.com/signin/continue");
    expect(document.querySelector("[data-failed-reply]")!.textContent).toContain("Google needs you to verify this account");
    expect(buttons[0]!.textContent).toBe("Open Google's page");
    await act(async () => buttons[0]!.click());
    expect(opened).toEqual(["https://accounts.google.com/signin/continue"]);
  });

  it("opens Antigravity's own site for any other address, or none", async () => {
    const other = await card("https://evil.test/accounts.google.com/");
    await act(async () => other[0]!.click());
    await unmount();
    const none = await card();
    await act(async () => none[0]!.click());
    expect(opened).toEqual(["https://antigravity.google", "https://antigravity.google"]);
  });
});
