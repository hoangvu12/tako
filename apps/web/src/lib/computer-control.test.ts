import { expect, it } from "vite-plus/test";
import { parseComputerHelp } from "./computer-control";

it("keeps apart a bot asking for a human check and one asking for a sign-in", () => {
  const plea = { botId: "b1", threadId: "t1", messageId: "m1", site: "example.com", place: "browser" };
  expect(parseComputerHelp({ ...plea, check: true })).toEqual({ ...plea, check: true });
  expect(parseComputerHelp(plea)).toEqual(plea);
});
