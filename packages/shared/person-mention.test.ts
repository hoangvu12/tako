import { describe, expect, it } from "vite-plus/test";

import { personNameClash, personTagNames, withoutPersonTags } from "./person-mention.ts";

it("keeps @everyone and @all from becoming a person's own tag", () => {
  expect(personTagNames("everyone")).toEqual(["you"]);
  expect(personTagNames("You")).toEqual(["you"]);
});

describe("which tags are left for bots", () => {
  const people = ["Bob", "Ada Lovelace", "Ada"];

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
