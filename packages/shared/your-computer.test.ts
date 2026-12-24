import { describe, expect, it } from "vite-plus/test";

import en from "../../apps/web/src/locales/en.json";
import { computerQuestionText } from "./your-computer.ts";

describe("the question before a bot uses the person's own computer", () => {
  it("asks for a computer by its name, in the app's own words", () => {
    const { title, subtitle } = computerQuestionText("Nova", "Workshop $& PC");
    expect(title).toBe(en["approval.computer.line"].replace("{name}", "Nova").replace("{computer}", () => "Workshop $& PC"));
    expect(subtitle).toBe(en["approval.computer.detail"]);
  });
});
