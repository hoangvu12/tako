import { describe, expect, it } from "vite-plus/test";

import { switchedText } from "@/lib/model-for-all";

describe("a pick for every bot", () => {
  const bot = (name: string, busy = false) => ({ name, busy });

  it("names the bots it switched, and which switch once their reply ends instead of holding the rest back", () => {
    expect(switchedText([bot("Mia")], "MiniMax M3.1 Flash", true)).toBe("Your bot now uses MiniMax M3.1 Flash");
    expect(switchedText([bot("Mia"), bot("Leo", true)], "MiniMax M3.1 Flash", true))
      .toBe("All 2 bots now use MiniMax M3.1 Flash: Mia, Leo. One of them switches once its current reply ends.");
    expect(switchedText(["A", "B", "C", "D", "E", "F"].map((name) => bot(name, name < "C")), "M", true))
      .toBe("All 6 bots now use M: A, B, C, D and 2 more. 2 of them switch once their current reply ends.");
  });
});
