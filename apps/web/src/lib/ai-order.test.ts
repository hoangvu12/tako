import { describe, expect, it } from "vite-plus/test";
import { dropAi, inAiOrder, stepAi } from "./ai-order";

const ai = (instanceId: string) => ({ instanceId });

describe("the order of a person's AIs", () => {
  it("puts placed AIs first in the person's order and the rest after, as they were", () => {
    const list = [ai("claude"), ai("codex"), ai("groq"), ai("ollama")];
    expect(inAiOrder(list, []).map((one) => one.instanceId)).toEqual(["claude", "codex", "groq", "ollama"]);
    expect(inAiOrder(list, ["groq", "gone", "codex"]).map((one) => one.instanceId)).toEqual(["groq", "codex", "claude", "ollama"]);
  });

  it("steps an AI up or down, and stays put at either end", () => {
    expect(stepAi(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(stepAi(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(stepAi(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(stepAi(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
  });

  it("drops an AI before or after another", () => {
    expect(dropAi(["a", "b", "c"], "c", "a", "before")).toEqual(["c", "a", "b"]);
    expect(dropAi(["a", "b", "c"], "a", "c", "after")).toEqual(["b", "c", "a"]);
    expect(dropAi(["a", "b", "c"], "a", "a", "after")).toEqual(["a", "b", "c"]);
    expect(dropAi(["a", "b"], "x", "a", "before")).toEqual(["a", "b"]);
  });
});
