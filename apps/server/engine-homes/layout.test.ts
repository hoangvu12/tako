import { expect, it } from "vite-plus/test";

import { audienceHomeKey } from "./layout.ts";

it("keys an engine home by its audience: the team's or a person's, never another's", () => {
  expect(audienceHomeKey("team")).toBe("team");
  expect(audienceHomeKey("member:p_bob")).toMatch(/^member-[0-9a-f]{16}$/);
  expect(audienceHomeKey("member:p_bob")).not.toBe(audienceHomeKey("member:p_olive"));
});
