import { describe, expect, it } from "vite-plus/test";

import { draftWith, placeAt, wordsAfter } from "./take-text";

describe("where a take's words go in the draft", () => {
  it("puts them at the cursor with a space where one is needed, and says where the part that may still change sits", () => {
    const draft = "Before after";
    const place = placeAt(draft, 6, 6);
    expect(draftWith(place, "these words", "are new")).toEqual({ text: "Before these wordsare new after", loose: { start: 18, end: 25 }, caret: 25 });
    const said = wordsAfter(0, "these words", "are new");
    expect(draftWith(place, said.settled, said.loose)).toEqual({ text: "Before these words are new after", loose: { start: 19, end: 26 }, caret: 26 });
  });

  it("takes the place of what was selected", () => {
    expect(draftWith(placeAt("keep this, drop this, keep that", 11, 20), "say this", "").text).toBe("keep this, say this, keep that");
  });

  it("adds nothing to an empty draft and nothing while no word has come", () => {
    expect(draftWith(placeAt("", 0, 0), "hello", "")).toEqual({ text: "hello", loose: null, caret: 5 });
    expect(draftWith(placeAt("typed", 5, 5), "", "")).toEqual({ text: "typed", loose: null, caret: 5 });
    expect(draftWith(placeAt("typed", 2, 2), "", "")).toEqual({ text: "typed", loose: null, caret: 2 });
  });

  it("leaves out the words that were already in the draft when the person edited it", () => {
    const first = wordsAfter(0, "one two", "three");
    expect(first.length).toBe(13);
    expect(wordsAfter(first.length, "one two three four", "five")).toEqual({ settled: " four ", loose: "five", length: 23 });
    expect(wordsAfter(first.length, "one two", "three")).toEqual({ settled: "", loose: "", length: 13 });
  });
});
