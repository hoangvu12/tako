import { describe, expect, it } from "vite-plus/test";

import { failedTurnTool } from "../../../packages/shared/failed-turn.ts";
import type { Message } from "../store.ts";
import { lastOutcome } from "./remote-threads.ts";

let ids = 0;
const row = (fields: Partial<Message>) => ({ id: `m${++ids}`, at: ids, ...fields }) as Message;
const asked = row({ role: "user", kind: "text", text: "Count the stock." });
const reply = row({ role: "bot", kind: "text", text: "Stock counted: 40.", turnTerminal: true });
const failedStep = row({ role: "bot", kind: "activity", tool: { name: "Bash", ok: false } });
const failedTurn = row({ role: "bot", kind: "activity", tool: failedTurnTool("The engine returned 529 overloaded.") });

describe("the outcome a thread hands back", () => {
  it("is the later turn's reply when a line first saved as steered started that turn", () => {
    const correction = row({ role: "user", kind: "text", text: "Count the returns too.", steered: true, requestPending: false });
    const second = row({ role: "bot", kind: "text", text: "Stock and returns: 52.", turnTerminal: true });
    expect(lastOutcome([asked, reply, correction, second])).toMatchObject({ ok: true, result: "Stock and returns: 52." });
  });

  it("is its reply when a tool step failed after it", () => {
    expect(lastOutcome([asked, reply, failedStep])).toMatchObject({ ok: true, result: "Stock counted: 40." });
  });

  it("is a host error, not a failed step's name, when the thread ended without a reply", () => {
    expect(lastOutcome([asked, failedStep])).toMatchObject({ ok: false, result: "The thread ended without a reply.", hostError: true });
  });

  it("is the turn's failure, not a host error, when the engine failed the turn", () => {
    const outcome = lastOutcome([asked, failedTurn]);
    expect(outcome).toMatchObject({ ok: false, result: failedTurn.tool!.name });
    expect(outcome?.hostError).toBeUndefined();
  });
});
