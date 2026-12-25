import { describe, expect, it } from "vite-plus/test";

import { phoneActionFrom } from "./phone-actions";

const tako = { tako: { id: "n1", kind: "approval", botId: "b1", threadId: "t1", requestId: "req-1" }, aps: { category: "tako.approval" } };

describe("phone actions", () => {
  it("approves or denies the exact ask from the bot host's block", () => {
    expect(phoneActionFrom({ actionId: "tako.approve", data: tako })).toEqual({ kind: "decide", target: { botId: "b1", threadId: "t1" }, requestId: "req-1", behavior: "allow" });
    expect(phoneActionFrom({ actionId: "tako.deny", data: tako })).toMatchObject({ kind: "decide", behavior: "deny" });
  });

  it("takes a Live Activity's ids at the top level", () => {
    expect(phoneActionFrom({ actionId: "tako.approve", data: { botId: "b1", threadId: "t1", requestId: "r2" } })).toMatchObject({ kind: "decide", requestId: "r2" });
  });

  it("keeps the source place from Android and iPhone taps", () => {
    const placed = { ...tako.tako, environmentId: "env-cloud" };
    expect(phoneActionFrom({ actionId: "tap", data: placed })).toMatchObject({ target: { environmentId: "env-cloud" } });
    expect(phoneActionFrom({ actionId: "tap", data: { tako: placed } })).toMatchObject({ target: { environmentId: "env-cloud" } });
  });

  it("opens the chat when the ask id is missing, for Answer, and for a plain tap", () => {
    expect(phoneActionFrom({ actionId: "tako.approve", data: { tako: { botId: "b1", threadId: "t1" } } })).toEqual({ kind: "open", target: { botId: "b1", threadId: "t1" } });
    expect(phoneActionFrom({ actionId: "tako.answer", data: tako })?.kind).toBe("open");
    expect(phoneActionFrom({ actionId: "tap", data: { tako: { botId: "b1", threadId: "t2" } } })).toEqual({ kind: "open", target: { botId: "b1", threadId: "t2" } });
  });

  it("replies with the typed text in the bot's chat", () => {
    expect(phoneActionFrom({ actionId: "tako.reply", inputValue: "  thanks  ", data: tako })).toEqual({ kind: "reply", target: { botId: "b1", threadId: "t1" }, text: "thanks" });
    expect(phoneActionFrom({ actionId: "tako.reply", inputValue: "   ", data: tako })?.kind).toBe("open");
  });

  it("ignores data it cannot route", () => {
    expect(phoneActionFrom({ actionId: "tako.approve", data: {} })).toBeNull();
    expect(phoneActionFrom({ actionId: "tako.approve", data: { tako: { botId: "b/1", threadId: "t1" } } })).toBeNull();
  });
});
