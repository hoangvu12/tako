// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Action, type Bot, type Message, type OptionCardData } from "@/state/store";
import { ApprovalCard } from "./ApprovalCard";
import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel } from "./PendingApproval";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RULE = "Sharing files by link from Google Drive";
const OWN_RULE = "Deleting things";
const WHY = "The second AI stopped this: you asked to get the file ready for Dana, not to open it to everyone.";

const share = (more: Partial<OptionCardData> = {}): Message => ({
  id: "m1", role: "bot", kind: "options", at: 1,
  card: {
    title: "Share a file", subtitle: "Share “Supplier prices 2027” with anyone who has the link", options: ["Allow", "Deny"],
    requestId: "r1", requestType: "permission", tool: "GOOGLEDRIVE_SHARE_FILE", outboundRequest: { tool: "GOOGLEDRIVE_SHARE_FILE", app: "Google Drive" },
    ...more,
  },
});
const stopped = () => share({ held: WHY, stoppedBy: "second-ai", ruleOffer: RULE });

let root: Root;
let sent: Action[];
beforeEach(() => { setLocale("en"); sent = []; root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const show = (element: ReturnType<typeof createElement>) => act(async () => root.render(createElement(BotEditorStore, {
  value: { state: initialState, dispatch: (action: Action) => { sent.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: element,
})));
const showCard = (message: Message) => {
  const pending = pendingApprovals([message])[0]!;
  return show(createElement(PendingApprovalPanel, { pending, botName: "Nova", actions: createElement(PendingApprovalActions, { part: "primary", pending, threadId: "t1", bot: { id: "nova", name: "Nova" } as Bot }) }));
};
const labelled = (label: string) => [...document.querySelectorAll<HTMLElement>("button, [role^=menuitem]")].find((one) => one.textContent?.startsWith(label) || one.getAttribute("aria-label") === label);
const press = (label: string) => act(async () => { labelled(label)!.click(); });
const text = () => document.body.textContent ?? "";
const answers = () => [...document.querySelectorAll("[data-approval-deny], [data-approval-allow]")].map((button) => button.textContent);

describe("the card for a step the second AI stopped", () => {
  it("asks in one sentence, says what exactly and why, and answers once by default", async () => {
    await showCard(stopped());
    expect(text()).toContain("Allow Nova to share from Google Drive?");
    expect(text()).toContain("Share “Supplier prices 2027” with anyone who has the link");
    expect(text()).toContain(WHY);
    expect(text()).not.toContain(RULE);
    expect(answers()).toEqual(["Deny", "Allow once"]);
    await press("Allow once");
    expect(sent).toEqual([expect.objectContaining({ type: "decideRequest", threadId: "t1", requestId: "r1", behavior: "allow" })]);
    expect(sent[0]).not.toHaveProperty("saveRule");
  });

  it("shows the rule before it is saved once Always allow is picked, and saves it with the yes", async () => {
    await showCard(stopped());
    await press("More ways to allow");
    expect(text()).toContain("Ask again next time");
    expect(text()).toContain("Adds to your Never ask rules");
    await press("Always allow");
    expect(text()).toContain("Adding to your Never ask rules");
    expect(text()).toContain(RULE);
    expect(answers()).toEqual(["Deny", "Allow"]);
    await act(async () => { document.querySelector<HTMLElement>("[data-approval-allow]")!.click(); });
    expect(sent).toEqual([expect.objectContaining({ type: "decideRequest", requestId: "r1", behavior: "allow", saveRule: true })]);
  });

  it("saves nothing with a no", async () => {
    await showCard(stopped());
    await press("More ways to allow");
    await press("Always allow");
    await press("Deny");
    expect(sent).toEqual([expect.objectContaining({ behavior: "deny" })]);
    expect(sent[0]).not.toHaveProperty("saveRule");
  });
});

it("names the person's own rule that paused a step, and offers no rule to allow it", async () => {
  await showCard(share({ held: `Paused by your Ask first rule: ${OWN_RULE}`, stoppedBy: "your-rule", askFirstRule: OWN_RULE }));
  expect(text()).toContain("Paused by your Ask first rule.");
  expect(document.querySelector(`[title="${OWN_RULE}"]`)?.textContent).toBe("Ask first rule");
  expect(answers()).toEqual(["Not now", "Allow"]);
  expect(labelled("More ways to allow")).toBeUndefined();
});

it("offers no yes for the whole session on a step Auto stopped, so the rule and the second AI stay in charge", async () => {
  await showCard(share({ held: `Paused by your Ask first rule: ${OWN_RULE}`, stoppedBy: "your-rule", askFirstRule: OWN_RULE, allowSession: true }));
  expect(labelled("More ways to allow")).toBeUndefined();
  await showCard(share({ ...stopped().card, allowSession: true }));
  await press("More ways to allow");
  expect(text()).not.toContain("this session");
});

it("offers no rule when the second AI couldn't check", async () => {
  await showCard(share({ held: "The second AI couldn't check this, so it asks you.", stoppedBy: "unchecked" }));
  expect(text()).toContain("The second AI couldn't check this, so it asks you.");
  expect(answers()).toEqual(["Deny", "Allow"]);
  expect(labelled("More ways to allow")).toBeUndefined();
});

it("says until when a card waits in work nobody started in person", async () => {
  await showCard(share({ ...stopped().card, waitsUntil: new Date(2026, 11, 27, 18, 30).getTime() }));
  expect(text()).toMatch(/Waits until 6:30\sPM|Waits until 18:30/u);
});

describe("the bar a card leaves", () => {
  const bar = (more: Partial<OptionCardData>) => show(createElement(ApprovalCard, { message: share({ ...stopped().card, ...more }), bot: { name: "Nova" }, threadId: "t1" }));

  it("names the saved rule with Undo, and opens to the rule with Edit rule", async () => {
    await bar({ answered: "allow", ruleSaved: { rule: RULE } });
    expect(text()).toContain("Added to your Never ask rules");
    expect(text()).toContain(RULE);
    expect(labelled("Undo rule")).toBeDefined();
    await press("Added to your Never ask rules");
    await press("Edit rule");
    expect(sent).toEqual([expect.objectContaining({ type: "toggleAppSettings", open: true, section: "permissions" })]);
  });

  it("drops the rule from the line once it was taken back", async () => {
    await bar({ answered: "allow", ruleSaved: { rule: RULE, undone: true } });
    expect(text()).not.toContain("Added to your Never ask rules");
    expect(labelled("Undo rule")).toBeUndefined();
    expect(text()).toContain("Rule removed");
  });

  it("shows the rule of a card that ran out in a routine before Always allow saves it", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).endsWith("/api/devices")) return Response.json({ devices: [] });
      asked.push(`${String(input)} ${String(init?.body)}`);
      return Response.json({ ok: true });
    }));
    await bar({ answered: "deny", expired: true });
    expect(text()).not.toContain(RULE);
    await press("Always allow next time");
    expect(text()).toContain("Adding to your Never ask rules");
    expect(text()).toContain(RULE);
    expect(asked).toEqual([]);
    await press("Cancel");
    expect(text()).not.toContain(RULE);
    await press("Always allow next time");
    await press("Always allow");
    expect(asked).toEqual([`/api/threads/t1/card-rule ${JSON.stringify({ requestId: "r1", save: true })}`]);
  });

  it("has no Undo for a rule that was in the list before the card", async () => {
    await bar({ answered: "allow", ruleSaved: { rule: RULE, wasThere: true } });
    expect(text()).toContain("Added to your Never ask rules");
    expect(labelled("Undo rule")).toBeUndefined();
  });

  it("offers nothing on a plain yes or no", async () => {
    await bar({ answered: "allow" });
    expect(labelled("Undo rule")).toBeUndefined();
    expect(labelled("Always allow next time")).toBeUndefined();
  });
});
