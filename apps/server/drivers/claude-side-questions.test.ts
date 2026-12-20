import { describe, expect, it } from "vite-plus/test";

import { claudeSideQuestions } from "./claude-side-questions.ts";

function engine() {
  const written: any[] = [];
  const side = claudeSideQuestions(async (frame) => { written.push(frame); return true; });
  return { side, written };
}

const answer = (requestId: string, response: unknown) => ({ type: "control_response", response: { subtype: "success", request_id: requestId, response } });

describe("a side question to the running Claude Code", () => {
  it("answers with what the engine wrote", async () => {
    const { side, written } = engine();
    const asked = side.ask("what time is the call?", [{ question: "who wrote?", response: "Linh." }], new AbortController().signal);
    expect(written[0]).toMatchObject({ type: "control_request", request: { subtype: "side_question", question: "what time is the call?", history: [{ question: "who wrote?", response: "Linh." }] } });
    expect(side.consumes(answer(written[0].request_id, { response: "8 AM Paris time.", synthetic: false }))).toBe(true);
    await expect(asked).resolves.toBe("8 AM Paris time.");
  });

  it("fails on a stock answer the model did not write, so the reply falls back", async () => {
    const { side, written } = engine();
    const asked = side.ask("what time is the call?", [], new AbortController().signal);
    side.consumes(answer(written[0].request_id, { response: "No answer available for this side question.", synthetic: true }));
    await expect(asked).rejects.toThrow("stock answer");
  });

  it("withdraws the question from the engine when aborted, and swallows its late answer", async () => {
    const { side, written } = engine();
    const abort = new AbortController();
    const asked = side.ask("what time is the call?", [], abort.signal);
    abort.abort();
    await expect(asked).rejects.toThrow("aborted");
    expect(written[1]).toEqual({ type: "control_cancel_request", request_id: written[0].request_id });
    expect(side.consumes(answer(written[0].request_id, { response: "late", synthetic: false }))).toBe(true);
  });
});
