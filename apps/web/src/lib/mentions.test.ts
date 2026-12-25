import { describe, expect, it } from "vite-plus/test";
import { mentionChoicesForQuery, mentionRanges } from "./mentions";

const peers = [{ name: "Atlas" }, { name: "New Bot" }, { name: "New Bot 2" }, { name: "調査担当" }, { name: "Hidden", hidden: true }];
const matches = (text: string) => mentionRanges(text, peers).map(({ start, end }) => text.slice(start, end));

describe("mention display ranges", () => {
  it("keeps original casing, duplicate occurrences and longest names", () => {
    expect(matches("@ATLAS, ask @New Bot 2 and @Atlas.")).toEqual(["@ATLAS", "@New Bot 2", "@Atlas"]);
  });
  it("supports multiline Unicode text without changing original offsets", () => {
    expect(matches("İ 😀 message\n@調査担当 確認して\n@Atlas")).toEqual(["@調査担当", "@Atlas"]);
  });
  it("ignores emails, unknown/hidden bots, partial names and longer words", () => {
    expect(matches("mail me@Atlas.test @Ghost @Hidden @Atl @Atlas2 @New Bottle https://host/@Atlas")).toEqual([]);
  });
  it("accepts Markdown and opening punctuation boundaries", () => {
    expect(matches("**@Atlas** (@New Bot 2) 【@調査担当】")).toEqual(["@Atlas", "@New Bot 2", "@調査担当"]);
    expect(matches("user@Atlas /@Atlas")).toEqual([]);
  });
  it("rejects Unicode letters, numbers, combining marks and underscores after names", () => {
    expect(matches("@調査担当者 @Atlasé @Atlas２ @Atlas𐐀 @Atlas𝟙 @Atlas\u0301 @Atlas_else")).toEqual([]);
    expect(matches("@調査担当、 @Atlas! @Atlas😀")).toEqual(["@調査担当", "@Atlas", "@Atlas"]);
    const text = "@調査担当者 @everyone調査";
    expect(mentionRanges(text, [{ name: "調査担当" }, { name: "調査担当者" }, { name: "everyone調査" }]))
      .toEqual([{ start: 0, end: 6 }, { start: 7, end: 18 }]);
  });
  it("does not interpret names as regular expressions or HTML", () => {
    const text = "@A+B and @<img>";
    expect(mentionRanges(text, [{ name: "A+B" }, { name: "<img>" }])).toEqual([{ start: 0, end: 4 }, { start: 9, end: 15 }]);
  });
});

describe("the person's tag in display ranges", () => {
  const person = { profileName: "Sam" };
  const ranges = (text: string, roster = peers) => mentionRanges(text, roster, person)
    .map(({ start, end, you }) => [text.slice(start, end), you ?? false]);

  it("marks @you and the profile name as the person's, beside bot tags", () => {
    expect(ranges("@Atlas asks @you and @SAM; mail sam@you.com")).toEqual([
      ["@Atlas", false], ["@you", true], ["@SAM", true],
    ]);
  });
  it("is off unless a caller asks for it, as in the composer", () => {
    expect(matches("@you @Sam")).toEqual([]);
  });
  it("keeps a tie with a bot of the same name, as the server reads it; a longer bot name wins", () => {
    expect(ranges("@you @Sam", [{ name: "You" }, { name: "Sam" }])).toEqual([["@you", true], ["@Sam", true]]);
    expect(ranges("@you", [{ name: "You", hidden: true }])).toEqual([["@you", true]]);
    expect(ranges("@Sam Bot", [{ name: "Sam Bot" }])).toEqual([["@Sam Bot", false]]);
  });
});

describe("mention picker choices", () => {
  const choices = ["Zero", "One", "Two", "Three", "Four", "Five", "Six"]
    .map((name, index) => ({ id: String(index), name }));

  it("keeps every bot instead of stopping after the first few", () => {
    expect(mentionChoicesForQuery(choices, "")).toEqual(choices);
  });

  it("filters before display and closes after a completed exact tag", () => {
    expect(mentionChoicesForQuery(choices, "si").map((choice) => choice.name)).toEqual(["Six"]);
    expect(mentionChoicesForQuery(choices, "Six ")).toEqual([]);
  });

  it("filters by name only, so a title never opens a row the insert would not match", () => {
    const titled = [{ name: "Atlas", title: "Research lead" }];
    expect(mentionChoicesForQuery(titled, "research")).toEqual([]);
    expect(mentionChoicesForQuery(titled, "atl")).toEqual(titled);
  });
});
