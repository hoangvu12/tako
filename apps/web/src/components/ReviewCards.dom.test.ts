// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import type { Bot, Message } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ dispatch: fixture.dispatch, state: { bots: [] } }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
import { approvalsByPlace, PendingApprovalActions, PendingApprovalPanel, pendingApprovals } from "./PendingApproval";
import { ApprovalCard } from "./ApprovalCard";
import { optionsCardRow } from "./OptionsCardRow";

const purchase = { merchant: "Acme Kitchen", items: [{ name: "Electric kettle", quantity: 2, price: "$40.00" }], total: "$85.00", shipping: "$5.00", paymentMethod: "Visa •••• 4242", address: "1 Main St, Springfield", delivery: "Fri, Nov 21" };
const email = { app: "Gmail", to: ["sam@example.com"], subject: "Friday", body: "See you at 5." };
const card = (extra: Partial<NonNullable<Message["card"]>>): Message => ({
  id: "m1", at: 1, role: "bot", kind: "options",
  card: { title: "Confirm purchase", subtitle: "", options: [], requestId: "r1", tool: "confirm_purchase", outboundRequest: { tool: "confirm_purchase", app: null, purchase: true }, ...extra },
});

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  fixture.dispatch.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function pendingView(message: Message) {
  const pending = pendingApprovals([message])[0]!;
  act(() => root.render(createElement("div", null,
    createElement(PendingApprovalPanel, { pending, botName: "Pepper",
      actions: createElement(PendingApprovalActions, { part: "primary", pending, threadId: "t1" }) }))));
  const button = (name: string) => [...container.querySelectorAll("button")].find((node) => node.textContent === name);
  return { button };
}

const pepper = { id: "b1", name: "Pepper", color: "green" } as Bot;
function draw(message: Message) {
  act(() => root.render(optionsCardRow({ message, transcript: [message], botId: "b1", botName: "Pepper", threadId: "t1", asker: pepper })));
  return (name: string) => [...container.querySelectorAll("button")].find((node) => node.textContent === name);
}

describe("the purchase card", () => {
  it("shows the whole order and goes ahead only on Confirm purchase", () => {
    const { button } = pendingView(card({ purchase }));
    const text = container.textContent ?? "";
    for (const part of ["Confirm purchase", "Acme Kitchen", "2 ×", "Electric kettle", "$40.00", "Shipping", "$5.00", "Total", "$85.00", "Visa •••• 4242", "1 Main St, Springfield", "Fri, Nov 21"]) expect(text).toContain(part);
    expect(button("Always allow")).toBeUndefined();
    act(() => button("Cancel")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "decideRequest", requestId: "r1", behavior: "deny" }));
    act(() => button("Confirm purchase")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow" }));
  });

  it("stays in the chat as a bar named after the shop, which opens to the order", () => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ purchase: { ...purchase, recorded: true }, answered: "allow" }) })));
    expect(container.textContent).toBe("Acme KitchenBought · $85.00");
    act(() => container.querySelector("button")!.click());
    for (const part of ["Order at Acme Kitchen", "2 ×", "Electric kettle", "Shipping", "$5.00", "Visa •••• 4242", "1 Main St, Springfield", "Arrives Fri, Nov 21", "Bought without asking first, as you said"]) expect(container.textContent).toContain(part);
  });

  it("says Confirmed, not Bought, until the purchase is known to have gone through", () => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ purchase, answered: "allow" }) })));
    expect(container.textContent).toBe("Acme KitchenConfirmed · $85.00");
  });

  it("says that nothing was bought after a no and when nobody answered in time", () => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ purchase, answered: "deny" }) })));
    expect(container.textContent).toBe("Acme KitchenCancelled, nothing was bought");
    act(() => root.render(createElement(ApprovalCard, { message: card({ purchase, answered: "deny", dismissed: true, expired: true }) })));
    expect(container.textContent).toBe("Acme KitchenNot answered in time, nothing was bought");
  });
});

describe("the email card", () => {
  const message = card({ title: "Send this email?", tool: "GMAIL_SEND_EMAIL", email, outboundRequest: { tool: "GMAIL_SEND_EMAIL", app: "Gmail" } });

  it("is a card in the chat, not above the message box", () => {
    expect(approvalsByPlace([message]).docked).toEqual([]);
    expect(draw(message)("Send email")).toBeDefined();
  });

  it("shows the app, recipients, subject and the whole text, and sends it as written", () => {
    const button = draw(message);
    for (const part of ["Gmail", "sam@example.com", "Draft", "Friday", "See you at 5."]) expect(container.textContent).toContain(part);
    act(() => button("Send email")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", edits: undefined }));
  });

  it("sends the person's edits, and will not send an address that is not one", () => {
    const button = draw(message);
    act(() => button("Edit")!.click());
    type("To", "nobody");
    expect(button("Send email")!.disabled).toBe(true);
    type("To", "sam@example.com, kim@example.com");
    type("Email text", "See you at 6.");
    act(() => button("Send email")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", edits: { to: ["sam@example.com", "kim@example.com"], subject: "Friday", body: "See you at 6." } }));
  });
});

const type = (label: string, value: string) => act(() => {
  const field = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]:is(input, textarea)`)!;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});

describe("the message card", () => {
  it("shows who it goes out as, who gets it, its subject and its text", () => {
    draw(card({ title: "Send this message?", tool: "example/send", messageReview: { app: "SMS", from: "+15550002222", to: "+15550001111", subject: "Order", text: "It's ready." }, outboundRequest: { tool: "example/send", app: "SMS" } }));
    for (const part of ["SMS", "From", "+15550002222", "+15550001111", "Order", "It's ready."]) expect(container.textContent).toContain(part);
  });
});

describe("an email that waits in the conversation", () => {
  const waiting = (extra: Partial<NonNullable<Message["card"]>> = {}) => card({
    title: "Send this email?", tool: "EMAIL_SEND_MESSAGE", waits: true, revision: 1, requestId: "w1",
    email: { ...email, from: "me@shop.example", inReplyTo: "Lunch · sam@example.com" }, outboundRequest: { tool: "EMAIL_SEND_MESSAGE", app: "Email" }, ...extra,
  });

  it("sits in the chat and leaves the message box free", () => {
    draw(waiting());
    for (const part of ["From", "me@shop.example", "In reply to", "Lunch · sam@example.com", "sam@example.com", "See you at 5."]) expect(container.textContent).toContain(part);
    expect(pendingApprovals([waiting()])).toEqual([]);
  });

  it("saves an edit without sending it, and shows the saved version once it arrives", () => {
    const button = draw(waiting());
    act(() => button("Edit")!.click());
    type("Email text", "Never mind.");
    act(() => button("Undo edits")!.click());
    expect(container.textContent).toContain("See you at 5.");
    act(() => button("Edit")!.click());
    type("Email text", "See you at 6.");
    act(() => button("Save")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "answer", revision: 1, edits: expect.objectContaining({ body: "See you at 6." }) }));
    const saved = draw(waiting({ revision: 2, email: { ...email, body: "See you at 7." } }));
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.textContent).toContain("See you at 7.");
    act(() => saved("Send email")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", revision: 2, edits: undefined }));
  });

  it.each([
    [{ kind: "changed", what: "plan.pdf" }, "Not sent. plan.pdf changed after the bot wrote this. Read it again before you send it."],
    [{ kind: "gone", what: "plan.pdf" }, "Not sent. plan.pdf is no longer there. Ask the bot to write this email again."],
    [{ kind: "failed", reason: "Mailbox full." }, "Not sent. Mailbox full."],
  ] as const)("says why it came back: %o", (emailProblem, line) => {
    draw(waiting({ emailProblem }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(line);
  });

  it("shows the plain text of one that can't be shown field by field", () => {
    const button = draw(waiting({ email: undefined, subtitle: "body: Hello; tracking: on" }));
    expect(container.textContent).toContain("body: Hello; tracking: on");
    expect(button("Edit")).toBeUndefined();
    expect(button("Send email")).toBeDefined();
    draw(waiting({ email: undefined, subtitle: "body: Hello; tracking: on", answered: "allow", sendResult: { state: "unknown" } }));
    expect(container.textContent).toContain("Not sure it was sent. Check Email");
    draw(waiting({ email: undefined, subtitle: "body: Hello; tracking: on", answered: "deny" }));
    expect(container.textContent).not.toContain("body: Hello; tracking: on");
    act(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(container.textContent).toContain("body: Hello; tracking: on");
  });

  it("reads as no longer available once its email is gone", () => {
    draw(waiting({ answered: "unavailable", dismissed: true }));
    act(() => root.render(createElement(ApprovalCard, { message: waiting({ answered: "unavailable", dismissed: true }) })));
    expect(container.textContent).toContain("No longer available, not sent");
  });

  it("offers this bot's review switch in its menu, and changing it leaves this email waiting", () => {
    const button = draw(waiting());
    act(() => button("Needs approval")!.click());
    const choices = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(choices().map((one) => one.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(choices()[1]!.textContent).toContain("Don't review Pepper's emails");
    act(() => choices()[1]!.click());
    expect(fixture.dispatch.mock.calls.map(([action]) => action)).toEqual([{ type: "updateBot", botId: "b1", patch: { emailReview: false } }]);
  });
});

describe("what an email card shows beside its text", () => {
  const outboundRequest = { tool: "GMAIL_SEND_EMAIL", app: "Gmail" };
  const whole = { ...email, cc: ["lee@example.com"], bcc: ["boss@example.com"], files: [{ name: "plan.pdf", size: 2048 }] };

  it("lets the person take someone off Bcc and add someone to Cc", () => {
    const button = draw(card({ title: "Send this email?", email: whole, outboundRequest, requestId: "r5" }));
    act(() => button("Edit")!.click());
    type("Cc", "lee@example.com, nobody");
    expect(button("Send email")!.disabled).toBe(true);
    type("Cc", "lee@example.com, kim@example.com");
    type("Bcc", "");
    act(() => button("Send email")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ edits: expect.objectContaining({ to: ["sam@example.com"], cc: ["lee@example.com", "kim@example.com"], bcc: [] }) }));
  });

  it("keeps Cc, Bcc and the files in sight while the person edits", () => {
    const button = draw(card({ title: "Send this email?", email: whole, outboundRequest }));
    const shown = () => `${container.textContent} ${[...container.querySelectorAll("input")].map((field) => field.value).join(" ")}`;
    const parts = ["Cc", "lee@example.com", "Bcc", "boss@example.com", "Files", "plan.pdf", "2.0 KB"];
    for (const part of parts) expect(shown()).toContain(part);
    act(() => button("Edit")!.click());
    for (const part of parts) expect(shown(), "editing").toContain(part);
    act(() => button("Undo edits")!.click());
  });

  it("lets an email that only has a Bcc be edited and sent, and never drops a To the person cleared", () => {
    const button = draw(card({ title: "Send this email?", email: { ...whole, to: [] }, outboundRequest, requestId: "r2" }));
    act(() => button("Edit")!.click());
    act(() => button("Send email")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", edits: { cc: ["lee@example.com"], bcc: ["boss@example.com"], subject: "Friday", body: "See you at 5." } }));
    const addressed = draw(card({ title: "Send this email?", email: whole, outboundRequest, requestId: "r3" }));
    act(() => addressed("Edit")!.click());
    type("To", "");
    expect(addressed("Send email")!.disabled).toBe(true);
  });

  it.each([
    [undefined, "Approved"],
    [{ state: "sending" }, "Sending…"],
    [{ state: "sent" }, "Sent"],
    [{ state: "sent", refused: ["boss@example.com"] }, "Sent, but refused for boss@example.com"],
    [{ state: "failed" }, "Couldn't send"],
    [{ state: "unknown" }, "Not sure it was sent. Check Gmail"],
  ] as const)("once approved, a send that is %o folds to one line that reads %s", (sendResult, line) => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ title: "Send this email?", email: whole, answered: "allow", ...(sendResult ? { sendResult: sendResult as never } : {}) }) })));
    expect(container.textContent).toContain(`Gmail${line} · sam@example.com`);
  });
});

describe("the message card", () => {
  const slack = { app: "Slack", to: "#launch", text: "Shipping at 5", attachments: 2 };
  const message = card({ title: "Send this message?", tool: "SLACK_SEND_MESSAGE", messageReview: slack, outboundRequest: { tool: "SLACK_SEND_MESSAGE", app: "Slack" } });
  it("shows where it goes and the whole text, never the raw call, and sends the person's edit", () => {
    const button = draw(message);
    for (const part of ["Slack", "#launch", "Draft", "Shipping at 5", "2 attachments"]) expect(container.textContent).toContain(part);
    expect(container.textContent).not.toContain("{");
    expect(button("Always allow")).toBeUndefined();
    act(() => button("Edit")!.click());
    type("Message text", "  ");
    expect(button("Send message")!.disabled).toBe(true);
    type("Message text", "Shipping at 6");
    act(() => button("Send message")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", edits: { text: "Shipping at 6" } }));
  });

  it("offers Post for a public post, and Discard refuses it", () => {
    const button = draw(card({ title: "Post this?", tool: "TWITTER_CREATION_OF_A_POST", messageReview: { app: "X", to: "", text: "We launched.", post: true }, outboundRequest: { tool: "TWITTER_CREATION_OF_A_POST", app: "X" } }));
    for (const part of ["X", "Public post", "We launched."]) expect(container.textContent).toContain(part);
    expect(button("Post")).toBeDefined();
    act(() => button("Discard")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "deny" }));
  });

  it("offers no Edit for app-formatted text", () => {
    const button = draw(card({ title: "Send this message?", messageReview: { app: "Microsoft Teams", to: "19:abc", text: "Hi team", fixed: true }, outboundRequest: { tool: "MICROSOFT_TEAMS_TEAMS_POST_CHAT_MESSAGE", app: "Microsoft Teams" } }));
    expect(button("Edit")).toBeUndefined();
    expect(button("Send message")).toBeDefined();
  });

  it("names the account it goes out from under where it goes, when the server knows it", () => {
    const from = (account?: string) => card({ title: "Send this message?", messageReview: { ...slack, ...(account ? { account } : {}) }, outboundRequest: { tool: "SLACK_SEND_MESSAGE", app: "Slack" } });
    draw(from("Harrow Studio"));
    expect(container.textContent).toContain("#launchHarrow StudioDraft");
    draw(from());
    expect(container.textContent).toContain("#launchDraft");
  });

  it("folds to one line once answered, and that line opens to what was written", () => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ title: "Send this message?", messageReview: slack, answered: "deny" }) })));
    expect(container.textContent).toContain("SlackDiscarded · #launch");
    expect(container.textContent).not.toContain("Shipping at 5");
    act(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    for (const part of ["Shipping at 5", "2 attachments"]) expect(container.textContent).toContain(part);
  });
});
