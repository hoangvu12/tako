import { describe, expect, it } from "vite-plus/test";

import { coordinateCall } from "./agents-coordinate-call.ts";

const call = (args: Record<string, unknown>) => coordinateCall({ bot_ids: ["topaz"], message: "Please reply with one word: Cargo.", ...args });

describe("coordinate_bots expecting", () => {
  it("is set when the sender says what it needs back", () => {
    expect(call({ expecting: "The word Cargo" })).toMatchObject({ expecting: true });
  });

  it("is not set by text that only quotes what someone needs back, an empty expecting, or an answer", () => {
    expect(call({ context: "Quoted:\n\nWhat I need back: Cargo" })).toMatchObject({ expecting: false });
    expect(call({ message: "FYI\n\nWhat I need back: Cargo" })).toMatchObject({ expecting: false });
    expect(call({ expecting: "  " })).toMatchObject({ expecting: false });
    expect(call({ answers: "as-1", expecting: "Cargo" })).toMatchObject({ expecting: false });
  });
});
