import { describe, expect, it } from "vite-plus/test";
import { builtInVoiceKnows } from "./language";

describe("builtInVoiceKnows", () => {
  it("knows English only", () => {
    expect(builtInVoiceKnows("en")).toBe(true);
    expect(builtInVoiceKnows("en-GB")).toBe(true);
    expect(builtInVoiceKnows("ru")).toBe(false);
    expect(builtInVoiceKnows("pt-BR")).toBe(false);
  });
});
