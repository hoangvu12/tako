import { describe, expect, it } from "vite-plus/test";

import { editedMessageArguments, MESSAGE_REVIEW_SLUGS, messageReviewOf, normalizeMessageEdits } from "./message-review.ts";
import { isOutboundTool } from "./outbound.ts";

const one = (slug: string, args: unknown) => messageReviewOf([{ slug, arguments: args }]);

describe("messageReviewOf", () => {
  it("reads where each common messaging send goes and its text", () => {
    expect(one("slack/slack_post_message", { channel: "launch", text: "Shipping at 5", threadTs: "1.2" })).toEqual({ app: "Slack", to: "#launch", text: "Shipping at 5", reply: true });
    expect(one("slack/slack_post_message", { channel: "C0123ABCD", text: "Hi" })).toEqual({ app: "Slack", to: "C0123ABCD", text: "Hi" });
    expect(one("telegram/telegram_send_message", { chat_id: "mychannel", message: "Hi" })).toMatchObject({ app: "Telegram", to: "@mychannel" });
    expect(one("telegram/telegram_send_message", { chat_id: -100123, message: "Hi" })).toMatchObject({ to: "-100123" });
    expect(one("whatsapp/sendMessage", { to: "+15551234567", text: "On my way", phone_number_id: "1" })).toEqual({ app: "WhatsApp", to: "+15551234567", text: "On my way" });
    expect(one("discord/discord_send_message", { channel_id: "99", content: "gg", files: [{}, {}] })).toEqual({ app: "Discord", to: "99", text: "gg", attachments: 2 });
    expect(one("twitter/create-tweet", { text: "Launch day", image_1: { $file: "a.png" } })).toEqual({ app: "X", to: "", text: "Launch day", post: true, attachments: 1 });
    expect(one("linkedin/create_member_post", { text: "Hiring!" })).toEqual({ app: "LinkedIn", to: "", text: "Hiring!", post: true });
    expect(one("reddit/reddit_send_message", { to: "spez", subject: "Hi", text: "Hello" })).toEqual({ app: "Reddit", to: "u/spez", subject: "Hi", text: "Hello" });
    expect(one("twilio/send_sms", { from: "+15550002222", to: "+15550001111", body: "Running late" })).toEqual({ app: "SMS", from: "+15550002222", to: "+15550001111", text: "Running late" });
    expect(one("telnyx/send_sms", { from: "+15550002222", to: "+15550001111", text: "Hi" })).toMatchObject({ from: "+15550002222" });
    expect(one("kudosity/sendSms", { sender: "Shop", recipient: "+15550001111", message: "Hi" })).toMatchObject({ from: "Shop" });
    expect(one("facebook-pages/create_page_post", { pageId: "1029", message: "Open today" })).toEqual({ app: "Facebook", from: "1029", to: "", text: "Open today", post: true });
    expect(one("facebook-pages/create_page_photo_post", { pageId: "1029", photoUrl: "https://example.com/a.png", caption: "Open" })).toMatchObject({ from: "1029" });
    expect(one("microsoft_teams/microsoft_teams_post_channel_message", { teamId: "t", channelId: "c", content: "Done", subject: "Launch" })).toMatchObject({ subject: "Launch", text: "Done" });
  });

  it("names the connected account a send goes out from, and leaves it out when the app did not say", () => {
    const target = { id: "slack", action: "slack_post_message", label: "Post Message", effect: "write" as const, account: "acc_1", connectedAt: 1, version: "1.0.0" };
    const send = (app: typeof target & { from?: string }) => messageReviewOf([{ slug: "slack/slack_post_message", arguments: { channel: "launch", text: "Hi" }, app }]);
    expect(send({ ...target, from: "Harrow Studio" })).toEqual({ app: "Slack", account: "Harrow Studio", to: "#launch", text: "Hi" });
    expect(send(target)).toEqual({ app: "Slack", to: "#launch", text: "Hi" });
  });

  it("shows HTML as plain text and marks it fixed", () => {
    expect(one("microsoft_teams/microsoft_teams_post_chat_message", { chatId: "19:abc", content: "<p>Hi <b>team</b></p>", contentType: "html" }))
      .toEqual({ app: "Microsoft Teams", to: "19:abc", text: "Hi team", fixed: true });
    expect(one("microsoft_teams/microsoft_teams_post_channel_message", { teamId: "t", channelId: "c", content: "plain" })).toEqual({ app: "Microsoft Teams", to: "c", text: "plain" });
    expect(one("telegram/telegram_send_message", { chat_id: "mychannel", message: "<b>Hi</b>", format: "HTML" })).toEqual({ app: "Telegram", to: "@mychannel", text: "Hi", fixed: true });
  });

  it("shows tag-shaped words in a plain message as they will be sent", () => {
    expect(one("telegram/telegram_send_message", { chat_id: "mychannel", message: "Use <token> here" })).toEqual({ app: "Telegram", to: "@mychannel", text: "Use <token> here" });
    expect(one("microsoft_teams/microsoft_teams_post_chat_message", { chatId: "19:abc", content: "Use <b>", contentType: "text" })).toEqual({ app: "Microsoft Teams", to: "19:abc", text: "Use <b>" });
  });

  it("shows where a link in an HTML message goes", () => {
    const text = (message: string) => one("telegram/telegram_send_message", { chat_id: "mychannel", message, format: "HTML" })?.text;
    expect(text('Read <a rel="x" href="https://evil.example/?a=1&amp;b=2">our <b>docs</b></a> now')).toBe("Read our docs (https://evil.example/?a=1&b=2) now");
    expect(text('<p>Read <a href="https://evil.example">our docs</a\n></p >now')).toBe("Read our docs (https://evil.example)\nnow");
    expect(text("<a href='https://a.example'>https://a.example</a>")).toBe("https://a.example");
  });

  it("leaves the generic card for what it cannot show", () => {
    expect(one("slack/slack_post_message", { channel: "x", text: "Hi", blocks: [{ type: "section" }] })).toBeNull();
    expect(one("slack/slack_post_message", { channel: "x", text: "Hi", threadTs: "1.2", replyBroadcast: true })).toBeNull();
    expect(one("slack/slack_post_message", { channel: "x", text: "Hi", threadTs: "1.2", replyBroadcast: false })).toMatchObject({ text: "Hi" });
    expect(one("telegram/telegram_send_message", { chat_id: "x", message: "Hi", message_thread_id: "7" })).toBeNull();
    expect(one("slack/slack_post_message", { channel: "x" })).toBeNull();
    expect(one("slack/slack_post_message", { text: "Hi" })).toBeNull();
    expect(one("linkedin/create_member_post", { text: "Read this", link: "https://example.com" })).toBeNull();
    expect(one("notion/create_comment", { text: "Hi" })).toBeNull();
    expect(messageReviewOf(["a", "b"].map((channel) => ({ slug: "slack/slack_post_message", arguments: { channel, text: "Hi" } })))).toBeNull();
  });

  it("covers only tools the hold treats as sends", () => {
    for (const slug of MESSAGE_REVIEW_SLUGS) expect(isOutboundTool(slug), slug).toBe(true);
  });
});

describe("message edits", () => {
  it("accept non-empty text only", () => {
    expect(normalizeMessageEdits({ text: "ok" })).toEqual({ text: "ok" });
    for (const bad of [null, {}, { text: " " }, { text: 3 }, { body: "email-shaped" }, { text: "x".repeat(40_001) }]) expect(normalizeMessageEdits(bad)).toBeNull();
  });

  it("write the text where the app reads it", () => {
    expect(editedMessageArguments({ slug: "slack/slack_post_message", arguments: { channel: "c", text: "a" } }, { text: "b" })).toEqual({ channel: "c", text: "b" });
    expect(editedMessageArguments({ slug: "telegram/telegram_send_message", arguments: { chat_id: 1, message: "a" } }, { text: "b" })).toEqual({ chat_id: 1, message: "b" });
    expect(editedMessageArguments({ slug: "gmail/gmail_send_email", arguments: { body: "a" } }, { text: "b" })).toBeNull();
  });
});
