import { describe, expect, it } from "vite-plus/test";

import { mentionablePeople, personNameClash, personTagNames, teammateMentions, withoutPersonTags } from "./person-mention.ts";

it("keeps @everyone and @all from becoming a person's own tag", () => {
  expect(personTagNames("everyone")).toEqual(["you"]);
  expect(personTagNames("You")).toEqual(["you"]);
});

describe("a teammate's tag on a Team Cloud", () => {
  const people = mentionablePeople([
    { key: "ada", name: "Ada Lovelace" }, { key: "bob", name: "Bob" }, { key: "bo", name: "Bo Diddley" },
    { key: "sam1", name: "Sam Hill" }, { key: "sam2", name: "Sam Wise" }, { key: "you", name: "You" },
  ]);
  const tagged = (text: string, bots: string[] = []) => teammateMentions(text, people, bots).map((hit) => hit.key);

  it("takes a whole name, and a first name nobody else shares", () => {
    expect(people.find((person) => person.key === "ada")!.names).toEqual(["Ada Lovelace", "Ada"]);
    expect(people.find((person) => person.key === "sam1")!.names).toEqual(["Sam Hill"]);
    expect(people.some((person) => person.key === "you")).toBe(false);
    expect(tagged("@Ada can you and @Ada Lovelace and @bob look? @Sam Wise too, not @Sam")).toEqual(["ada", "bob", "sam2"]);
  });

  it("picks the longest name, wins a tie with a bot of the same name, and skips code, emails and longer words", () => {
    expect(tagged("@Bo Diddley and @Bob")).toEqual(["bo", "bob"]);
    expect(tagged("@Bob", ["Bob"])).toEqual(["bob"]);
    expect(tagged("@ada, ask the bot", ["Ada"])).toEqual(["ada"]);
    expect(tagged("@Bob Builder", ["Bob Builder"])).toEqual([]);
    expect(tagged("mail bob@acme.test, `@Bob`, @Bobby\n```\n@Ada\n```")).toEqual([]);
  });

  it("quotes the line that tags each person, once", () => {
    expect(teammateMentions("Draft is up.\n@Bob the numbers in section two need a second look.\n@Bob again", people))
      .toEqual([{ key: "bob", excerpt: "@Bob the numbers in section two need a second look." }]);
  });
});

describe("which tags are left for bots", () => {
  const people = mentionablePeople([{ key: "bob", name: "Bob" }, { key: "ada", name: "Ada Lovelace" }]).flatMap((person) => person.names);

  it("blanks each tag a person takes, a tie with a bot's name included, and keeps the offsets", () => {
    const text = "@Bob and @Ada, please loop in @Scout and @Bob Builder";
    const left = withoutPersonTags(text, people, ["Bob", "Scout", "Bob Builder", "Ada"]);
    expect(left).toHaveLength(text.length);
    expect(left).toBe("     and     , please loop in @Scout and @Bob Builder");
    expect(withoutPersonTags("@you check this", ["you"], ["you"])).toBe("     check this");
    expect(withoutPersonTags("mail bob@acme.test or `@Bob`", people, ["Bob"]), "no tag at all").toBe("mail bob@acme.test or `@Bob`");
  });

  it("names the person a bot's name would collide with, in any case and spacing", () => {
    const list = [{ name: "Bob", tags: ["Bob"] }, { name: "Ada Lovelace", tags: ["Ada Lovelace", "Ada"] }];
    expect(personNameClash("bob", list)).toBe("Bob");
    expect(personNameClash("  @Ada  ", list)).toBe("Ada Lovelace");
    expect(personNameClash("Ada  Lovelace", list)).toBe("Ada Lovelace");
    expect(personNameClash("Bob's helper", list)).toBeNull();
    expect(personNameClash("", list)).toBeNull();
  });
});
