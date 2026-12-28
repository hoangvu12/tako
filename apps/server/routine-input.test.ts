import { describe, expect, it } from "vite-plus/test";

import { sanitizeInput } from "./routine-input.ts";
import type { RoutineInput } from "./routines.ts";

const status = (input: unknown) => {
  try {
    sanitizeInput(input as RoutineInput, Date.now());
    return "accepted";
  } catch (error) {
    return { status: (error as { status?: number }).status, message: (error as Error).message };
  }
};

describe("sanitizeInput", () => {
  it("answers a routine it can't keep with 400 and the reason, whatever the body", () => {
    expect(status(null)).toEqual({ status: 400, message: "Give the routine a name" });
    expect(status([])).toEqual({ status: 400, message: "Give the routine a name" });
    expect(status({ name: "Morning" })).toEqual({ status: 400, message: "Tell the bot what to do" });
    expect(status({ name: "Morning", prompt: "Check mail", botId: "b1", overlap: "both" })).toMatchObject({ status: 400 });
  });

  describe("a script's post", () => {
    const base = { name: "Report", prompt: "Post it", botId: "b1", runOn: "here", schedule: { type: "interval", everyMinutes: 60 } };
    const kept = (probe: unknown) => sanitizeInput({ ...base, probe } as unknown as RoutineInput, Date.now()).probe;

    it("is kept", () => {
      expect(kept({ kind: "script", url: "", code: "return 1;", post: true })).toEqual({ kind: "script", url: "", code: "return 1;", post: true });
      expect(kept({ kind: "script", url: "", code: "return 1;" })).toEqual({ kind: "script", url: "", code: "return 1;" });
    });

    it("is refused on a page, feed or price check, and with any value but true", () => {
      for (const kind of ["page", "feed", "price"]) {
        expect(status({ ...base, probe: { kind, url: "https://example.com", post: true } })).toMatchObject({ status: 400, message: expect.stringMatching(/^A page, feed or price check cannot/) });
      }
      expect(status({ ...base, probe: { kind: "script", url: "", code: "return 1;", post: false } })).toMatchObject({ status: 400 });
    });
  });
});
