// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => false }));

const { BotEditorStore, initialState } = await import("@/state/store");
const { PermissionsSection } = await import("./PermissionsSection");
const { setTeamPeople } = await import("@/state/team-people");
const { t } = await import("@/lib/i18n");
type Derived = Parameters<typeof PermissionsSection>[0]["derived"];

const base: Bot = {
  id: "pepper", name: "Pepper", threadId: "current", title: "", description: "", color: "green", unread: false,
  notifications: true, messages: [], modelSelection: { instanceId: "claude", model: "fixture" }, approvalMode: "ask",
  tasks: [{ threadId: "current", title: "Current thread", createdAt: 1, approvalMode: "ask" }],
};
const dispatch = vi.fn();
let host: HTMLDivElement;
let root: Root;

function render(bot: Bot, trustedModesAvailable = false, others: Bot[] = []) {
  const derived = {
    patch: (patch: object) => dispatch({ type: "updateBot", botId: bot.id, patch }),
    engine: { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude" },
    canCoordinate: true, approvalMode: bot.approvalMode ?? "ask", trustedModesAvailable,
    sectionName: "general", currentChief: undefined,
  } as unknown as Derived;
  flushSync(() => root.render(createElement(BotEditorStore, {
    value: { state: { ...initialState, bots: [bot, ...others] }, dispatch,
      flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(PermissionsSection, { bot, derived }),
  })));
}
const choose = (label: string) => {
  flushSync(() => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click());
  const item = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')]
    .find((button) => button.textContent?.startsWith(label));
  if (!item) throw new Error(`No ${label} level offered`);
  flushSync(() => item.click());
};
const dialogs = () => document.querySelectorAll('[role="alertdialog"], [role="dialog"]').length;

beforeEach(() => {
  dispatch.mockReset();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Full access in bot settings", () => {
  it.each([false, true])("applies to the bot and every thread at once, with no dialog (desktop bridge: %s)", (bridge) => {
    render(base, bridge);
    choose("Full access");
    expect(dialogs()).toBe(0);
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "updateBot", botId: "pepper", patch: { approvalMode: "full", applyToAllThreads: true },
    });
  });

  it("re-applies Full to every thread from its button, with no dialog and no desktop bridge", () => {
    render({ ...base, approvalMode: "full" });
    const button = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === "Apply full access to all threads");
    expect(button).toBeDefined();
    flushSync(() => button!.click());
    expect(dialogs()).toBe(0);
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "updateBot", botId: "pepper", patch: { approvalMode: "full", applyToAllThreads: true },
    });
  });

  it("still warns before Auto on this computer", () => {
    render({ ...base, computer: "local" });
    choose("Approve for me");
    expect(dispatch).not.toHaveBeenCalled();
    expect(dialogs()).toBe(1);
  });
});

describe("on a team", () => {
  const chief: Bot = { ...base, chiefOfStaff: true };
  afterEach(() => setTeamPeople(null));

  it("offers no Chief of Staff card; off a team it stays, overseeing every bot with no departments", () => {
    render(chief);
    expect(host.textContent).toContain(t("permissions.chief.title"));
    expect(host.textContent).toContain(t("permissions.chief.overseesAll"));
    expect(host.textContent).not.toMatch(/department|in charge of/i);
    setTeamPeople({ people: [], me: null, admin: true, needsYou: [] });
    render(chief);
    expect(host.textContent).not.toContain(t("permissions.chief.title"));
  });
});

describe("PermissionsSection parts", () => {
  it("leaves Chief of Staff and peer checks out of a page that asks only for approvals", () => {
    const derived = {
      patch: vi.fn(), engine: { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude" },
      canCoordinate: true, approvalMode: "ask", trustedModesAvailable: false, sectionName: "general", currentChief: undefined,
    } as unknown as Derived;
    flushSync(() => root.render(createElement(BotEditorStore, {
      value: { state: { ...initialState, bots: [base] }, dispatch,
        flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
      children: createElement(PermissionsSection, { bot: base, derived, parts: ["approval", "outbound"] }),
    })));
    expect(host.textContent).toContain("Approval level");
    expect(host.textContent).toContain("Sending on your behalf");
    expect(host.textContent).not.toContain("Chief of staff");
    expect(host.textContent).not.toContain("Ask me before contacting other bots");
    render(base);
    expect(host.textContent).toContain("Chief of staff");
    expect(host.textContent).toContain("Ask me before contacting other bots");
  });
});

describe("sending on the person's behalf", () => {
  it("never shows Ask every time for a Full access bot that sends up to the default cap without asking", () => {
    const derived = (approvalMode: string) => ({
      patch: vi.fn(), engine: { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude" },
      canCoordinate: true, approvalMode, trustedModesAvailable: false, sectionName: "general", currentChief: undefined,
    }) as unknown as Derived;
    const shown = (approvalMode: string, bot: Bot) => {
      flushSync(() => root.render(createElement(BotEditorStore, {
        value: { state: { ...initialState, bots: [bot] }, dispatch,
          flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
        children: createElement(PermissionsSection, { bot, derived: derived(approvalMode), parts: ["outbound"] }),
      })));
      return host.querySelector('button[aria-pressed="true"]')?.textContent;
    };
    expect(shown("full", { ...base, outbound: undefined })).toContain(t("permissions.outbound.allow"));
    expect(shown("ask", { ...base, outbound: undefined })).toContain(t("permissions.outbound.ask"));
    expect(shown("full", { ...base, outbound: { policy: "ask", dailyCap: 25 } })).toContain(t("permissions.outbound.ask"));
  });

  it("shows whether email waits for review, and turns it off and on", () => {
    const review = () => host.querySelector<HTMLButtonElement>('button[aria-label="Review email before sending"]')!;
    render(base);
    expect(review().getAttribute("aria-checked")).toBe("true");
    flushSync(() => review().click());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "updateBot", botId: "pepper", patch: { emailReview: false } });
    render({ ...base, outbound: { policy: "allow", dailyCap: 25 } });
    expect(review().getAttribute("aria-checked"), "an allowance from before the switch").toBe("false");
    flushSync(() => review().click());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "updateBot", botId: "pepper", patch: { emailReview: true } });
  });
});

describe("who a bot talks to", () => {
  const quill: Bot = { ...base, id: "quill", name: "Quill", threadId: "quill-main", tasks: [] };
  const button = () => [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === "Let it talk to every bot");

  it("says nothing more for a bot that talks to every bot, the default", () => {
    render(base, false, [quill]);
    expect(host.textContent).not.toContain("Set up to talk only to");
    expect(button()).toBeUndefined();
  });

  it("names the bots a peers list keeps it to, and lets a person open it to every bot in one click", () => {
    render({ ...base, peers: ["quill", "deleted-bot"] }, false, [quill]);
    expect(host.textContent).toContain("Set up to talk only to Quill.");
    flushSync(() => button()!.click());
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "updateBot", botId: "pepper", patch: { peers: null, acknowledgePeerScope: true } });
  });

  it("says so when the list leaves it no one to talk to", () => {
    render({ ...base, peers: [] }, false, [quill]);
    expect(host.textContent).toContain("Set up not to talk to other bots.");
    expect(button()).toBeDefined();
  });
});
