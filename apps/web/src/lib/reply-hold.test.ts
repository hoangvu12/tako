// @vitest-environment happy-dom
import { describe, expect, it } from "vite-plus/test";
import { noteReplyMissed } from "@/state/live-reply";
import { landingReply, READING_PEEK_PX, replyHoldTop } from "./reply-hold";

describe("replyHoldTop", () => {
  it("stops a reply taller than the view just under the header, with the row above's end in view", () => {
    expect(replyHoldTop({ replyTop: 900, inset: 56, end: 1300, current: 400 })).toBe(900 - 56 - READING_PEEK_PX);
  });

  it("follows to the end when that keeps the reply's top in view", () => {
    expect(replyHoldTop({ replyTop: 900, inset: 56, end: 700, current: 400 })).toBeNull();
  });

  it("never holds a view already past the reply's top: a reader back at the end keeps following", () => {
    expect(replyHoldTop({ replyTop: 900, inset: 0, end: 1600, current: 1200 })).toBeNull();
  });
});

describe("landingReply", () => {
  const row = (arrival: "start" | "end") => { const el = document.createElement("div"); el.setAttribute("data-arrival", arrival); return el; };

  it("is the first of the bot's rows landing after the person's last one", () => {
    const [mine, first, second] = [row("end"), row("start"), row("start")];
    expect(landingReply([mine, first, second], 500)).toBe(first);
    expect(landingReply([first, row("end")], 500)).toBeNull();
  });

  const at = (top: number, missedId?: string) => {
    const el = row("start");
    el.getBoundingClientRect = () => ({ top }) as DOMRect;
    if (missedId) { el.dataset.mid = missedId; noteReplyMissed(missedId); }
    return el;
  };

  it("is the first of two live replies, however short they are", () => {
    const [first, second] = [at(0), at(100)];
    expect(landingReply([first, second], 500)).toBe(first);
  });

  it("moves on from a live reply to the missed one under it, unless the live one fills the view", () => {
    const [short, missed] = [at(0), at(100, "missed-under-live")];
    expect(landingReply([short, missed], 500)).toBe(missed);
    const [long, below] = [at(0), at(600, "missed-under-long-live")];
    expect(landingReply([long, below], 500)).toBe(long);
  });
});
