import { describe, expect, it } from "vite-plus/test";

import { coordinateCall } from "./agents-coordinate-call.ts";

const call = (args: Record<string, unknown>) => coordinateCall({ bot_ids: ["topaz"], title: "Cargo", message: "Please reply with one word: Cargo.", ...args });

describe("coordinate_bots", () => {
  it("says an answer is expected only when the sender said what it needs back", () => {
    const expecting = (args: Record<string, unknown>) => (call(args) as { request: { expecting?: boolean } }).request.expecting ?? false;
    expect(expecting({ expecting: "The word Cargo" })).toBe(true);
    expect(expecting({ context: "Quoted:\n\nWhat I need back: Cargo" })).toBe(false);
    expect(expecting({ message: "FYI\n\nWhat I need back: Cargo" })).toBe(false);
    expect(expecting({ expecting: "  " })).toBe(false);
  });
});
