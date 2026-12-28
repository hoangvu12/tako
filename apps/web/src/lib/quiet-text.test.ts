import { describe, expect, it } from "vite-plus/test";

import { quietText } from "./quiet-text";

describe("a long step's sign of life", () => {
  it("counts the time since its last output, and says what its processes show while it has printed nothing", () => {
    const at = 1_000_000;
    expect(quietText({ kind: "output", at }, at + 20_000)).toBe("Last output just now");
    expect(quietText({ kind: "output", at }, at + 2 * 60_000 + 5_000)).toBe("Last output 2 min ago");
    expect(quietText({ kind: "output", at }, at + 3 * 60 * 60_000)).toBe("Last output 3 h ago");
    expect(quietText({ kind: "network" }, at)).toBe("Waiting on the network");
    expect(quietText({ kind: "busy" }, at)).toBe("Busy, no output yet");
    expect(quietText({ kind: "idle" }, at)).toBe("Idle, no output yet");
  });
});
