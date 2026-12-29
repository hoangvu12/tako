// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import type { Bot, Message } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ dispatch: fixture.dispatch, state: { bots: [] } }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
import { approvalsByPlace, inTheChat, openApproval, PendingApprovalActions, PendingApprovalPanel, pendingApprovals } from "./PendingApproval";
import { ApprovalCard } from "./ApprovalCard";
import { OpenApproval } from "./OpenApproval";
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
  act(() => root.render(openApproval(message) && !inTheChat(message)
    ? createElement(OpenApproval, { message, threadId: "t1", bot: pepper, name: "Pepper" })
    : optionsCardRow({ message, transcript: [message], botId: "b1", botName: "Pepper", threadId: "t1", asker: pepper })));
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
    act(() => root.render(createElement(ApprovalCard, { message: card({ purchase, answered: "allow", autoApplied: true, notAskedBecause: "second-ai" }) })));
    expect(container.textContent).toBe("Acme KitchenConfirmed · $85.00");
    act(() => container.querySelector("button")!.click());
    for (const part of ["Order at Acme Kitchen", "2 ×", "Electric kettle", "Shipping", "$5.00", "Visa •••• 4242", "1 Main St, Springfield", "Arrives Fri, Nov 21", "Confirmed without asking first: the second AI allowed it"]) expect(container.textContent).toContain(part);
  });

  it("shows the rule under Always allow, saves it and buys in one click, and keeps it with Undo and Edit rule", async () => {
    const RULE = "Ordering from Acme Kitchen up to $100";
    const press = (label: string) => act(async () => { [...document.querySelectorAll<HTMLElement>("button, [role^=menuitem]")].find((one) => one.textContent?.startsWith(label) || one.getAttribute("aria-label") === label)!.click(); });
    draw(card({ purchase, ruleOffer: RULE, stoppedBy: "second-ai", held: "The second AI stopped this: You did not name a price." }));
    expect(container.textContent).toContain("The second AI stopped this: You did not name a price.");
    await press("More ways to allow");
    expect(document.querySelector("[role^=menuitem]")?.textContent).toBe(`Always allow${RULE}`);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    await press("Always allow");
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: "decideRequest", behavior: "allow", saveRule: true }));
    const button = draw(card({ purchase, answered: "allow", ruleSaved: { rule: RULE } }));
    expect(container.textContent).toContain(`Added to your Never ask rules${RULE}`);
    for (const label of ["Undo rule", "Edit rule"]) expect(button(label)).toBeDefined();
  });

  it("names the rule a purchase went out under", () => {
    draw(card({ purchase, answered: "allow", autoApplied: true, underRule: "Ordering from Acme Kitchen up to $100" }));
    act(() => container.querySelector("button")!.click());
    expect(container.textContent).toContain("Auto-approved by your ruleOrdering from Acme Kitchen up to $100");
  });

  it("says Confirmed once the person said yes", () => {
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

  it("waits above the message box, with Edit, Don't send and Send email", () => {
    expect(approvalsByPlace([message]).docked.map(({ requestId }) => requestId)).toEqual(["r1"]);
    const button = draw(message);
    for (const name of ["Edit", "Don't send", "Send email"]) expect(button(name), name).toBeDefined();
  });

  it("says which account sends only when the person has several of that app", () => {
    const from = (extra: { appHasSeveralAccounts?: true }) => card({ title: "Send this email?", tool: "GMAIL_SEND_EMAIL", email: { ...email, from: "work@example.com", ...extra }, outboundRequest: { tool: "GMAIL_SEND_EMAIL", app: "Gmail" } });
    draw(from({}));
    expect(container.textContent).not.toContain("work@example.com");
    draw(from({ appHasSeveralAccounts: true }));
    expect(container.textContent).toContain("From work@example.com");
  });

  it("shows the app, recipients, subject and the whole text, and sends it as written", () => {
    const button = draw(message);
    for (const part of ["Gmail", "sam@example.com", "Friday", "See you at 5."]) expect(container.textContent).toContain(part);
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

describe("an email sent under the person's own rule", () => {
  it("opens to the email as written and the rule, with no field rows", () => {
    const button = draw(card({ title: "", tool: "gmail/gmail_send_email", subtitle: JSON.stringify({ receiver: ["sam@example.com"], subject: "Friday", body: "See you at 5.", body_type: "plain_text" }),
      email, appAction: { app: "Gmail", action: "Send Email", target: "Friday" }, answered: "allow", autoApplied: true, sendResult: { state: "sent" }, underRule: "Replying to Sam" }));
    expect(container.textContent).toBe("GmailSent email to sam@example.com");
    act(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    for (const part of ["sam@example.com", "Friday", "See you at 5.", "Auto-approved by your rule", "Replying to Sam"]) expect(container.textContent).toContain(part);
    for (const raw of ["plain_text", "Receiver", "Body type", "{"]) expect(container.textContent).not.toContain(raw);
    expect(button("Edit rule")).toBeDefined();
  });

  it.each([
    ["full-access", "Sent without asking first: Full access doesn't ask"],
    ["second-ai", "Sent without asking first: the second AI allowed it"],
    [undefined, "Sent without asking first, as your rules allow"],
  ] as const)("says why nobody was asked when that was %s", (notAskedBecause, words) => {
    draw(card({ title: "", tool: "gmail/gmail_send_email", email, answered: "allow", autoApplied: true, sendResult: { state: "sent" }, ...(notAskedBecause ? { notAskedBecause } : {}) }));
    act(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(container.textContent).toContain(words);
  });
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

  it("waits above the message box too, naming who gets it and what it answers", () => {
    draw(waiting());
    for (const part of ["In reply to", "Lunch · sam@example.com", "sam@example.com", "See you at 5."]) expect(container.textContent).toContain(part);
    expect(approvalsByPlace([waiting()]).docked.map(({ requestId }) => requestId)).toEqual(["w1"]);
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
    [undefined, "Approved · sam@example.com"],
    [{ state: "sending" }, "Sending… · sam@example.com"],
    [{ state: "sent" }, "Sent email to sam@example.com"],
    [{ state: "sent", refused: ["boss@example.com"] }, "Sent, but refused for boss@example.com · sam@example.com"],
    [{ state: "failed" }, "Couldn't send · sam@example.com"],
    [{ state: "unknown" }, "Not sure it was sent. Check Gmail · sam@example.com"],
  ] as const)("once approved, a send that is %o folds to one line that reads %s", (sendResult, line) => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ title: "Send this email?", email: whole, answered: "allow", ...(sendResult ? { sendResult: sendResult as never } : {}) }) })));
    expect(container.textContent).toContain(`Gmail${line}`);
  });
});

describe("the message card", () => {
  const slack = { app: "Slack", to: "#launch", text: "Shipping at 5", attachments: 2 };
  const message = card({ title: "Send this message?", tool: "SLACK_SEND_MESSAGE", messageReview: slack, outboundRequest: { tool: "SLACK_SEND_MESSAGE", app: "Slack" } });
  it("shows where it goes and the whole text, never the raw call, and sends the person's edit", () => {
    const button = draw(message);
    for (const part of ["Slack", "#launch", "Shipping at 5", "2 attachments"]) expect(container.textContent).toContain(part);
    expect(container.textContent).not.toContain("{");
    expect(button("Always allow")).toBeUndefined();
    act(() => button("Edit")!.click());
    type("Message text", "  ");
    expect(button("Send")!.disabled).toBe(true);
    type("Message text", "Shipping at 6");
    act(() => button("Send")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", edits: { text: "Shipping at 6" } }));
  });

  it("offers Post for a public post, and Don't send refuses it", () => {
    const button = draw(card({ title: "Post this?", tool: "TWITTER_CREATION_OF_A_POST", messageReview: { app: "X", to: "", text: "We launched.", post: true }, outboundRequest: { tool: "TWITTER_CREATION_OF_A_POST", app: "X" } }));
    for (const part of ["X", "Public post", "We launched."]) expect(container.textContent).toContain(part);
    expect(button("Post")).toBeDefined();
    act(() => button("Don't send")!.click());
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "deny" }));
  });

  it("offers no Edit for app-formatted text", () => {
    const button = draw(card({ title: "Send this message?", messageReview: { app: "Microsoft Teams", to: "19:abc", text: "Hi team", fixed: true }, outboundRequest: { tool: "MICROSOFT_TEAMS_TEAMS_POST_CHAT_MESSAGE", app: "Microsoft Teams" } }));
    expect(button("Edit")).toBeUndefined();
    expect(button("Send")).toBeDefined();
  });

  it("names the account it goes out from under where it goes, when the server knows it", () => {
    const from = (account?: string) => card({ title: "Send this message?", messageReview: { ...slack, ...(account ? { account } : {}) }, outboundRequest: { tool: "SLACK_SEND_MESSAGE", app: "Slack" } });
    draw(from("Harrow Studio"));
    expect(container.textContent).toContain("#launchHarrow StudioShipping at 5");
    draw(from());
    expect(container.textContent).toContain("#launchShipping at 5");
  });

  it("folds to one line once answered, and that line opens to what was written", () => {
    act(() => root.render(createElement(ApprovalCard, { message: card({ title: "Send this message?", messageReview: slack, answered: "deny" }) })));
    expect(container.textContent).toContain("SlackDiscarded · #launch");
    expect(container.textContent).not.toContain("Shipping at 5");
    act(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    for (const part of ["Shipping at 5", "2 attachments"]) expect(container.textContent).toContain(part);
  });
});

describe("Always allow on something a bot wants to send", () => {
  const RULE = "Sending the weekly report to Sam";
  const slack = { app: "Slack", to: "#team", text: "Report is up." };
  const waitingEmail = { title: "Send this email?", tool: "gmail/gmail_send_email", outboundRequest: { tool: "gmail/gmail_send_email", app: "Gmail" }, waits: true as const, revision: 1, ruleOffer: RULE };
  const named = (label: string) => [...document.querySelectorAll<HTMLElement>("button, [role^=menuitem]")].find((one) => one.textContent?.startsWith(label) || one.getAttribute("aria-label") === label);
  const press = (label: string) => act(async () => { named(label)!.click(); });

  it.each([
    ["an email", "Send email", { ...waitingEmail, email }],
    ["an email the card can't show whole", "Send email", waitingEmail],
    ["a message", "Send", { tool: "slack/slack_post_message", outboundRequest: { tool: "slack/slack_post_message", app: "Slack" }, messageReview: slack, ruleOffer: RULE }],
    ["a post", "Post", { tool: "twitter/create-tweet", outboundRequest: { tool: "twitter/create-tweet", app: "X" }, messageReview: { app: "X", to: "", text: "We launched.", post: true as const }, ruleOffer: RULE }],
  ])("shows the rule for %s under Always allow, and saves it and sends in one click", async (_what, send, sending) => {
    draw(card(sending));
    expect(container.textContent).not.toContain(RULE);
    expect(container.querySelector("[data-approval-allow]")?.textContent).toBe(send);
    await press("More ways to allow");
    expect([...document.querySelectorAll("[role^=menuitem]")].map((row) => row.textContent)).toEqual([`Always allow${RULE}`]);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    await press("Always allow");
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: "decideRequest", requestId: "r1", behavior: "allow", saveRule: true }));
  });

  const write = (text: string) => act(async () => {
    const words = container.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(words, text);
    words.dispatchEvent(new Event("input", { bubbles: true }));
  });

  it("sends the draft with the person's edits, and gives them back when the answer fails", async () => {
    draw(card({ ...waitingEmail, requestId: "edited", email }));
    await press("Edit");
    await write("See you at 6.");
    await press("More ways to allow");
    await press("Always allow");
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ behavior: "allow", saveRule: true, revision: 1, edits: expect.objectContaining({ body: "See you at 6." }) }));
    await act(async () => { fixture.dispatch.mock.calls[0]![0].onError(new Error("no disk space"), () => {}); });
    expect(container.querySelector("textarea")?.value).toBe("See you at 6.");
  });

  it("sends nothing while the person's edits can't be sent", async () => {
    draw(card({ ...waitingEmail, requestId: "emptied", email }));
    await press("Edit");
    await write("");
    await press("More ways to allow");
    await press("Always allow");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("offers the same on a change to a setting, and keeps the rule with Undo and Edit rule under the changed setting", async () => {
    const change = { title: "Change settings", tool: "tako_action_card", outboundRequest: undefined, settingsChange: { rows: [{ setting: "bot.composio", owner: { id: "b1", name: "Pepper" }, from: true, to: false }], byBotId: "b1" }, ruleOffer: RULE } as const;
    draw(card(change as never));
    await press("More ways to allow");
    expect(document.querySelector("[role^=menuitem]")?.textContent).toBe(`Always allow${RULE}`);
    await press("Always allow");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "allow", saveRule: true }));
    draw(card({ ...change, answered: "allow", ruleSaved: { rule: RULE } } as never));
    expect(container.textContent).toContain(`Added to your Never ask rules${RULE}`);
    for (const label of ["Undo rule", "Edit rule"]) expect(named(label)).toBeDefined();
  });

  it.each([
    ["an email that did not go out", { ...waitingEmail, email, answered: "allow", sendResult: { state: "failed" } }],
    ["a changed setting", { title: "Change settings", tool: "tako_action_card", outboundRequest: undefined, answered: "allow", settingsChange: { rows: [{ setting: "bot.composio", owner: { id: "b1", name: "Pepper" }, from: true, to: false }], byBotId: "b1" } }],
  ])("says under %s that the rule was removed, once it was", (_what, left) => {
    draw(card({ ...left, ruleSaved: { rule: RULE, undone: true } } as never));
    expect(container.textContent).toContain(`Rule removed${RULE}`);
    for (const label of ["Undo rule", "Edit rule"]) expect(named(label)).toBeUndefined();
  });

  it("saves no rule with a plain send", () => {
    const button = draw(card({ ...waitingEmail, requestId: "r2", email }));
    act(() => button("Send email")!.click());
    expect(fixture.dispatch.mock.calls.at(-1)![0]).not.toHaveProperty("saveRule");
  });

  it("keeps the saved rule and its Undo in sight when the email comes back unsent", () => {
    draw(card({ ...waitingEmail, email, ruleSaved: { rule: RULE }, emailProblem: { kind: "failed", reason: "The mailbox is full." } }));
    expect(container.textContent).toContain(RULE);
    expect(named("Undo rule")).toBeDefined();
    expect(named("More ways to allow")).toBeUndefined();
  });

  it("leaves the rule with Undo and Edit rule once the email went out", () => {
    draw(card({ ...waitingEmail, email, answered: "allow", sendResult: { state: "sent" }, ruleSaved: { rule: RULE } }));
    expect(container.textContent).toContain(`Added to your Never ask rules${RULE}`);
    for (const label of ["Undo rule", "Edit rule"]) expect(named(label)).toBeDefined();
  });

  it.each([
    [{ answered: "allow", sendResult: { state: "failed" } }, "GmailCouldn't send"],
    [{ answered: "allow", sendResult: { state: "unknown" } }, "GmailNot sure it was sent"],
    [{ answered: "deny" }, "GmailDiscarded"],
  ] as const)("says first that the email did not go out (%j), with the saved rule, Undo and Edit rule below", (state, said) => {
    draw(card({ ...waitingEmail, email, ...state, ruleSaved: { rule: RULE } }));
    expect(container.textContent!.startsWith(said)).toBe(true);
    expect(container.textContent).toContain(`Added to your Never ask rules${RULE}`);
    for (const label of ["Undo rule", "Edit rule"]) expect(named(label)).toBeDefined();
  });
});
