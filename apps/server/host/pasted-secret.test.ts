import { describe, expect, it } from "vite-plus/test";

import type { Message } from "../store.ts";
import { pastedLogin, pastedSecret, sameSecretName, valueUnderName } from "./pasted-secret.ts";

const said = (role: "user" | "bot", text: string) => ({ id: text, at: 0, role, kind: "text", text }) as Message;

describe("a secret the person pasted in their own message", () => {
  it("is found under its env name or any wording of its label", () => {
    const block = "set these up\nNITTER_URL=https://nitter.example.test\nexport NITTER_KEY=\"nk_123abc\"\nHindsight token: hs-9f8e7d6c5b4a";
    for (const label of ["NITTER_KEY", "Nitter key", "Nitter access key", "NITTER_ACCESS_KEY", "nitter api token"]) {
      expect(valueUnderName(block, label), label).toBe("nk_123abc");
    }
    expect(valueUnderName(block, "nitter url")).toBe("https://nitter.example.test");
    expect(valueUnderName(block, "HINDSIGHT_TOKEN")).toBe("hs-9f8e7d6c5b4a");
    expect(valueUnderName("XACTIONS_TOKEN=abc123", "xactions token")).toBe("abc123");
    expect(valueUnderName("use NITTER_KEY=nk_123abc and XACTIONS_TOKEN=xa_456def", "xactions token")).toBe("xa_456def");
  });

  it("is found after a sentence that names it", () => {
    const said = "Here's the token for our Telegram bot: 7712345678:AAHk3vXq9-ZpLw2mN8rT5yU1cE4dF6gH0jK. It's in our deals group.";
    for (const label of ["Telegram bot token", "token for our Telegram bot", "TELEGRAM_BOT_TOKEN"]) {
      expect(valueUnderName(said, label), label).toBe("7712345678:AAHk3vXq9-ZpLw2mN8rT5yU1cE4dF6gH0jK");
    }
    expect(valueUnderName(said, "Slack bot token")).toBeNull();
    expect(valueUnderName("the docs are at: https://example.test/docs", "docs token")).toBeNull();
    expect(valueUnderName("my Stripe key is ready: sk_live_123456", "Telegram bot token")).toBeNull();
  });

  it("is not prose, a placeholder, or a secret with another name", () => {
    expect(valueUnderName("Hindsight token: here", "Hindsight token")).toBeNull();
    expect(valueUnderName("XACTIONS_TOKEN=<your token>", "XACTIONS_TOKEN")).toBeNull();
    expect(valueUnderName("XACTIONS_TOKEN=xxxxxxxx", "XACTIONS_TOKEN")).toBeNull();
    expect(valueUnderName("OLD_XACTIONS_TOKEN=abc123", "XACTIONS_TOKEN")).toBeNull();
    expect(valueUnderName("I need the xactions token", "xactions token")).toBeNull();
    expect(valueUnderName("NITTER_URL=https://nitter.example.test", "Nitter access key")).toBeNull();
    expect(pastedSecret([said("user", "Openrouter key: [OPENROUTER_API_KEY](tako://vault/OPENROUTER_API_KEY)")], ["OPENROUTER_API_KEY"])).toBeNull();
    expect(sameSecretName("GOOGLE_CLIENT_SECRET", "Google client ID")).toBe(false);
    expect(sameSecretName("STRIPE_SECRET_KEY", "Stripe publishable key")).toBe(false);
    expect(sameSecretName("API_KEY", "API key")).toBe(true);
    expect(sameSecretName("API_KEY", "token")).toBe(false);
  });

  it("comes from the person's newest message, never from a bot's", () => {
    expect(pastedSecret([said("user", "API_KEY=old111"), said("user", "API_KEY=new222")], ["API_KEY"])).toBe("new222");
    expect(pastedSecret([said("bot", "set API_KEY=bot333 like this")], ["API_KEY"])).toBeNull();
  });

  it("is never taken from words quoted with a job, a bot's brief or a page's message", () => {
    const quoted = "> Demo password: abc123\n\nBrief from @Lead:\nLog in to the demo.";
    expect(pastedSecret([said("user", "Demo password: abc123")], ["Demo password"])).toBe("abc123");
    expect(pastedSecret([{ ...said("user", quoted), peerAsk: { botId: "lead", name: "Lead" } }], ["Demo password"])).toBeNull();
    expect(pastedSecret([{ ...said("user", "Demo password: abc123"), fromApp: { messageId: "page-1", title: "Form" } }], ["Demo password"])).toBeNull();
  });

  it("is the one key in a message that names its app in plain words, with no colon or NAME=", () => {
    const key = "gk_R-xMfn7Qe2pLw9Zt4Vb8KcFake";
    for (const text of [`can u add this key in dagon ${key}`, `dagon key ${key}`, `${key} is my Dagon token`, `use \`${key}\` for dagon pls`]) {
      expect(pastedSecret([said("user", text)], ["Dagon API key"]), text).toBe(key);
    }
    expect(pastedSecret([said("user", `can u add this key in dagon ${key}`)], ["DAGON_API_KEY", "Dagon API key"])).toBe(key);
    expect(pastedSecret([said("user", `add this key in stripe ${key}`)], ["Dagon API key"])).toBeNull();
    expect(pastedSecret([said("user", `add this key ${key}`)], ["Dagon API key"])).toBeNull();
    expect(pastedSecret([said("user", `add this key ${key}`)], ["API key"])).toBeNull();
    expect(pastedSecret([said("user", `dagon keys ${key} and gk_Other9Key8Fake7Value6`)], ["Dagon API key"])).toBeNull();
    expect(pastedSecret([said("user", "dagon is at https://mcp.dagon.example.test/v1/sse2026")], ["Dagon API key"])).toBeNull();
    expect(pastedSecret([said("user", "mail dagon at ops2026@dagon.example.test")], ["Dagon API key"])).toBeNull();
    expect(pastedSecret([said("bot", `dagon key ${key}`)], ["Dagon API key"])).toBeNull();
  });

  it("is the one key in a short reply right under the card that asks for it", () => {
    const card = { id: "card", at: 0, role: "bot", kind: "secret", text: "", secret: { label: "Dagon API key" } } as unknown as Message;
    const key = "gk_R-xMfn7Qe2pLw9Zt4Vb8KcFake";
    expect(pastedSecret([card, said("user", `here u go ${key}`)], ["Dagon API key"])).toBe(key);
  });

  it("is the one key in a reply to the bot's question for it or to its MCP server call, never to a greeting", () => {
    const key = "tly_live_Fake0123456789abcd";
    expect(pastedSecret([said("bot", "Added Tally. What's its API key?"), said("user", `here: ${key}`)], ["Tally API key"])).toBe(key);
    expect(pastedSecret([said("bot", "Hi, I'm Rigger. What can I help with?"), said("user", key)], ["Tally API key"])).toBeNull();
    const call = { id: "call", at: 0, role: "bot", kind: "activity", tool: { name: "mcp_server", label: "Needs a key" } } as unknown as Message;
    expect(pastedSecret([call, said("user", key)], ["Forms API key"])).toBe(key);
    expect(pastedSecret([call, said("user", "thanks"), said("user", key)], ["Forms API key"])).toBeNull();
  });

  it("is the message's one web address for a link, a private one included, never for a key", () => {
    const link = "https://mcp.tally.example.test/s/tk_fake9a8b7c6d5e4f3g2h1/mcp";
    expect(pastedSecret([said("user", `add this mcp ${link}.`)], ["Tally MCP link"])).toBe(link);
    expect(pastedSecret([said("user", `add this mcp ${link}`)], ["MCP server URL"])).toBe(link);
    expect(pastedSecret([said("user", `add this mcp ${link}`)], ["Linear MCP link"])).toBeNull();
    expect(pastedSecret([said("user", `compare ${link} and https://mcp.other.example.test/mcp`)], ["Tally MCP link"])).toBeNull();
    expect(pastedSecret([said("bot", "Which link should I connect?"), said("user", link)], ["Forms MCP link"])).toBe(link);
    expect(pastedSecret([said("user", `add this mcp ${link}`)], ["Tally API key"])).toBeNull();
  });

  it("is a bare key sent right under the card that asks for it, and nothing else that is bare", () => {
    const card = (label: string, extra: Record<string, unknown> = {}) => ({ id: `card-${label}`, at: 0, role: "bot", kind: "secret", text: "", secret: { label, ...extra } }) as unknown as Message;
    const key = "rk_test_51EvalOnlyFakeKey0000";
    expect(pastedSecret([card("Stripe restricted key"), said("user", key)], ["Stripe restricted key"])).toBe(key);
    expect(pastedSecret([card("Stripe key"), said("bot", "Add it in the card above."), said("user", ` ${key} `)], ["Stripe API key"])).toBe(key);
    expect(pastedSecret([said("user", key)], ["Stripe key"])).toBeNull();
    expect(pastedSecret([card("Telegram bot token"), said("user", key)], ["Stripe key"])).toBeNull();
    expect(pastedSecret([card("Stripe key", { savedAt: 1 }), said("user", key)], ["Stripe key"])).toBeNull();
    expect(pastedSecret([card("Stripe key"), said("user", "go ahead and set it up")], ["Stripe key"])).toBeNull();
    expect(pastedSecret([card("Stripe key"), said("user", "abcdefghijklmnopqrstuv")], ["Stripe key"])).toBeNull();
  });
});

describe("a login the person pasted in their own message", () => {
  const ask = (text: string, extra: Partial<Message> = {}) => ({ ...said("user", text), ...extra }) as Message;
  const asked = (path: Message[], host = "game.test") => pastedLogin(path, path.at(-1)!.id, host);

  it("is two lines, username first, or one-word lines beside prose", () => {
    expect(asked([ask("player.one\nS3cret!pass")])).toEqual({ username: "player.one", password: "S3cret!pass", inAsk: true });
    expect(asked([ask("player.one\nS3cret!pass\ni dont mind")])).toMatchObject({ username: "player.one", password: "S3cret!pass" });
  });

  it("is not an app's name with a request under it, which hides no login sent just before", () => {
    expect(asked([ask("Netflix\nlog me in please")], "www.netflix.com")).toBeNull();
    expect(asked([ask("player.one\nS3cret!pass"), ask("Netflix\nlog me in please")], "www.netflix.com")).toMatchObject({ username: "player.one", inAsk: false });
  });

  it("is a username of letters alone over a password with spaces, never another login from before it", () => {
    expect(asked([ask("other.site\nOtherPass1"), ask("playerone\ncorrect horse battery staple")])).toEqual({ username: "playerone", password: "correct horse battery staple", inAsk: true });
  });

  it("is labelled lines or one user / pass line", () => {
    expect(asked([ask("username: player.one\npassword: S3cret!pass")])).toMatchObject({ username: "player.one", password: "S3cret!pass" });
    expect(asked([ask("- email: one@example.test\n- pw = \"S3cret!pass\"")])).toMatchObject({ username: "one@example.test", password: "S3cret!pass" });
    expect(asked([ask("player.one / S3cret!pass")])).toMatchObject({ username: "player.one", password: "S3cret!pass" });
  });

  it("keeps a password's spaces and inner quotes as typed", () => {
    expect(asked([ask("player.one\ncorrect horse \"battery\" staple")])).toMatchObject({ password: "correct horse \"battery\" staple" });
    expect(asked([ask("user: player.one\npassword: it's a 'long' one ")])).toMatchObject({ password: "it's a 'long' one" });
    expect(asked([ask("user: player.one\npassword: \"quoted whole\"")])).toMatchObject({ password: "quoted whole" });
  });

  it("is in this turn's ask or the person's own messages right before it, and says which", () => {
    expect(asked([ask("new.name\nNewPass2"), ask("IM OKAY, DO IT PLEASE")])).toEqual({ username: "new.name", password: "NewPass2", inAsk: false });
    expect(asked([ask("old.name\nOldPass1"), said("bot", "I can't type that."), ask("JUST TYPE IN THE PASSWORD")])).toBeNull();
    expect(asked([ask("sign me in please")])).toBeNull();
  });

  it("is never in a message after this turn's ask, nor without an ask of the person's own", () => {
    const path = [ask("sign me in please"), ask("player.one\nS3cret!pass")];
    expect(pastedLogin(path, "sign me in please", "game.test")).toBeNull();
    expect(pastedLogin(path, undefined, "game.test")).toBeNull();
  });

  it("is never a routine's, a peer's, a channel sender's or a bot's message, nor one past theirs", () => {
    expect(asked([ask("player.one\nS3cret!pass", { routineStart: { name: "Morning sign-in" } })])).toBeNull();
    expect(asked([ask("player.one\nS3cret!pass", { peerAsk: { botId: "scout", name: "Scout" } })])).toBeNull();
    expect(asked([ask("player.one\nS3cret!pass", { sender: { id: "raj", name: "Raj" } })])).toBeNull();
    expect(asked([ask("player.one\nS3cret!pass", { peerAsk: { botId: "scout", name: "Scout" } }), ask("sign in")])).toBeNull();
    expect(asked([said("bot", "player.one\nS3cret!pass")])).toBeNull();
  });
});
