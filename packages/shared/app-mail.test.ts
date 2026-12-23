import { describe, expect, it } from "vite-plus/test";

import { appMailOf, editedAppMail } from "./app-mail.ts";
import type { ConnectorCall } from "./outbound.ts";

const call = (slug: string, input: Record<string, unknown> = {}, effect: "read" | "write" | "delete" = "write"): ConnectorCall => {
  const [id, action] = slug.split("/") as [string, string];
  return { slug, arguments: input, app: { id, action, label: action, effect, account: "a1", connectedAt: 1, version: "1.0.0", ...(action === "custom_api_call" ? { raw: true } : {}) } };
};
const mail = (slug: string, input?: Record<string, unknown>, effect?: "read" | "write" | "delete") => appMailOf(call(slug, input, effect));

const GMAIL = { receiver: ["ann@example.com"], subject: "Lunch", body: "At noon?" };

describe("appMailOf", () => {
  it("shows everything a new mail would send", () => {
    expect(mail("gmail/gmail_send_email", { ...GMAIL, cc: ["bo@example.com"], bcc: ["cy@example.com"], body_type: "plain_text", sender_name: "Dana", from: "dana@example.com", attachments: [{ file: { $file: "/work/menu.pdf" } }, { file: { $file: "b" }, name: "map.png" }] })).toEqual({
      how: "new", certain: true,
      review: { app: "Gmail", to: ["ann@example.com"], cc: ["bo@example.com"], bcc: ["cy@example.com"], subject: "Lunch", body: "At noon?", files: [{ name: "menu.pdf" }, { name: "map.png" }], from: "Dana <dana@example.com>" },
    });
    expect(mail("mailgun/send_email", { domain: "example.com", from: "me@example.com", to: "ann@example.com, bo@example.com", subject: "Hi", text: "Hello" })?.review).toEqual({ app: "Mailgun", to: ["ann@example.com", "bo@example.com"], subject: "Hi", body: "Hello", from: "me@example.com" });
    expect(mail("bird/email_send", { from: "me@example.com", to: [{ email: "ann@example.com", name: "Ann" }], subject: "Hi", text: "Hello" })?.review?.to).toEqual(["ann@example.com"]);
  });

  it("tells a reply, and a reply to everyone", () => {
    expect(mail("gmail/gmail_reply_to_thread", { message_id: "m1", reply_type: "reply", body: "Yes", attachment: { $file: "x/plan.pdf" }, attachment_name: "Plan.pdf" })).toEqual({ how: "reply", certain: true, review: { app: "Gmail", to: [], subject: "", body: "Yes", reply: true, files: [{ name: "Plan.pdf" }] } });
    expect(mail("gmail/gmail_reply_to_thread", { message_id: "m1", reply_type: "reply_all", body: "Yes" })?.review).toMatchObject({ toEveryone: true });
    expect(mail("outlook/outlook_reply_all_to_message", { messageId: "m1", comment: "Yes" })?.review).toMatchObject({ reply: true, toEveryone: true });
    expect(mail("gmail/gmail_send_email", { ...GMAIL, in_reply_to: "<1@example.com>" })).toMatchObject({ how: "reply", review: { to: ["ann@example.com"], reply: true } });
  });

  it("gives no review when the call would send something the card can't show", () => {
    for (const more of [{ reply_to: ["other@example.com"] }, { attachments: [{ name: "a.pdf" }] }, { a_field_of_a_later_version: true }, { receiver: [{ address: "ann@example.com" }] }, { subject: { text: "Hi" } }, { body: "" }]) {
      expect(mail("gmail/gmail_send_email", { ...GMAIL, ...more }), JSON.stringify(more)).toMatchObject({ how: "new", review: null });
    }
    expect(mail("postmark/send_email", { from: "me@example.com", to: ["ann@example.com"], subject: "Hi", textBody: "One", htmlBody: "Another" })).toMatchObject({ review: null });
    expect(mail("gmail/gmail_forward_message", { message_id: "m1", receiver: ["ann@example.com"] })).toEqual({ how: "forward", review: null, certain: true });
    expect(mail("outlook/outlook_send_draft", { messageId: "m1" })).toEqual({ how: "draft", review: null, certain: true, draftId: "m1" });
  });

  it("lets a saved draft and work inside the mailbox pass", () => {
    expect(mail("gmail/gmail_send_email", { ...GMAIL, draft: true })).toBeNull();
    expect(mail("gmail/gmail_send_email", { ...GMAIL, draft: "true" })).not.toBeNull();
    expect(mail("gmail/gmail_archive_message", { message_id: "m1" })).toBeNull();
    expect(mail("outlook/outlook_delete_message", { messageId: "m1" }, "delete")).toBeNull();
    expect(mail("gmail/gmail_search_email", {}, "read")).toBeNull();
  });

  it("holds what it doesn't know in a mailbox, and anything elsewhere that says it sends mail", () => {
    expect(mail("gmail/gmail_new_in_a_later_version")).toEqual({ how: "new", review: null });
    expect(mail("someapp/scheduleCampaign")).toEqual({ how: "new", review: null });
    expect(mail("someapp/forward_email")).toEqual({ how: "forward", review: null });
    expect(mail("someapp/create_contact")).toBeNull();
    expect(mail("googlecalendar/google_calendar_create_event")).toBeNull();
  });

  it("holds a raw call that may send mail", () => {
    expect(mail("gmail/custom_api_call", { method: "GET", path: "/messages" })).toBeNull();
    expect(mail("gmail/custom_api_call", { method: "POST", path: "/messages/batchModify" })).toEqual({ how: "new", review: null });
    expect(mail("sendgrid/custom_api_call", { method: "POST", path: "/anything" })).toEqual({ how: "new", review: null });
    expect(mail("microsoft_teams/custom_api_call", { method: "POST", path: "/me/sendMail" })).toEqual({ how: "new", review: null });
    expect(mail("notion/custom_api_call", { method: "POST", path: "/pages" })).toBeNull();
  });

  it("marks a send only where a refusal proves that nothing went out", () => {
    expect(mail("azure-communication-services/send_email", { from: "a@example.com", to: ["b@example.com"], subject: "Hi", content: "Hello" })).not.toHaveProperty("certain");
    expect(mail("mailjet/mailjet_send_campaign_draft", { draftId: "1" })).not.toHaveProperty("certain");
  });

  it("has nothing to say about a call that isn't an app action", () => {
    expect(appMailOf({ slug: "GMAIL_SEND_EMAIL", arguments: GMAIL })).toBeNull();
  });
});

describe("editedAppMail", () => {
  it("writes the edits where the app reads them", () => {
    expect(editedAppMail(call("gmail/gmail_send_email", { ...GMAIL, cc: ["bo@example.com"] }), { to: ["eve@example.com"], subject: "Dinner", body: "At six?" }))
      .toEqual({ receiver: ["eve@example.com"], cc: ["bo@example.com"], subject: "Dinner", body: "At six?" });
    expect(editedAppMail(call("gmail/gmail_send_email", { ...GMAIL, cc: ["bo@example.com"], bcc: ["cy@example.com"] }), { cc: [], bcc: ["dee@example.com"] })).toEqual({ ...GMAIL, cc: [], bcc: ["dee@example.com"] });
    expect(editedAppMail(call("mailgun/send_email", { to: "a@example.com", text: "Hi" }), { to: ["b@example.com", "c@example.com"], body: "Hello" })).toEqual({ to: "b@example.com, c@example.com", text: "Hello" });
    expect(editedAppMail(call("bird/email_send", { to: [{ email: "a@example.com", name: "Ann" }], html: "Hi" }), { to: ["a@example.com", "b@example.com"] })).toEqual({ to: [{ email: "a@example.com", name: "Ann" }, { email: "b@example.com" }], html: "Hi" });
    expect(editedAppMail(call("outlook/outlook_reply_to_message", { messageId: "m1", comment: "Yes" }), { body: "No" })).toEqual({ messageId: "m1", comment: "No" });
    expect(editedAppMail(call("gmail/gmail_forward_message", { message_id: "m1" }), { body: "x" })).toBeNull();
  });

  it.each([{ subject: "New" }, { to: ["eve@example.com"] }, { bcc: ["eve@example.com"] }])("refuses an edit to a line the action doesn't have: %o", (edit) => {
    expect(editedAppMail(call("outlook/outlook_reply_to_message", { messageId: "m1", comment: "Yes" }), { ...edit, body: "No" })).toBeNull();
  });
});
