import { describe, expect, it } from "vite-plus/test";
import type { Message } from "@/state/store";
import { stepsSinceAsk, turnExtras } from "./advanced-turns";

let n = 0;
const step = (turnId: string, tool: NonNullable<Message["tool"]>): Message => ({ id: `s${++n}`, role: "bot", kind: "activity", at: n, turnId, tool });

describe("turnExtras", () => {
  it("gives a turn's trace by turn and its digest by the reply it lands after", () => {
    const messages: Message[] = [
      { id: "ask", role: "user", kind: "text", text: "go", at: 0 },
      step("t", { name: "Read", ok: true }),
      { id: "reply", role: "bot", kind: "text", text: "done", at: 9, turnId: "t", turnTerminal: true },
      { id: "digest", role: "bot", kind: "digest", at: 10, digest: { turnId: "t", threadId: "th", at: 10 } as NonNullable<Message["digest"]> },
    ];
    const { traces, details } = turnExtras(messages);
    expect(traces.get("t")?.at).toBe(10);
    expect(details.get("reply")?.at, "the digest that lands after the reply is the reply's details").toBe(10);
    expect(details.has("ask")).toBe(false);
    expect(stepsSinceAsk(messages.slice(0, 1))).toBe(false);
    expect(stepsSinceAsk(messages.slice(0, 2))).toBe(true);
  });
});
