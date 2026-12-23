import { describe, expect, it } from "vite-plus/test";

import { OUTPUT_READ_CHARS, safeOutput } from "./command-text.ts";

const keyFile = (body: string) => `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;

const whole = (text: string) => safeOutput({ text, startCut: false });

describe("safeOutput", () => {
  it("keeps the last 200 lines, indented as printed", () => {
    const { text, truncated } = whole(Array.from({ length: 300 }, (_, line) => `  line ${line}`).join("\n"));
    expect(truncated).toBe(true);
    expect(text.split("\n")).toHaveLength(200);
    expect(text.endsWith("  line 299")).toBe(true);
  });

  it("drops what the reading limit left of a key whose start it cut off", () => {
    const key = ["sk", "ant", "z9".repeat(40)].join("-");
    const printed = `${key}\n${"\u001b[32mok\u001b[0m ".repeat(OUTPUT_READ_CHARS / 10)}`;
    const cut = printed.slice(20, 20 + OUTPUT_READ_CHARS);
    expect(cut).toContain("z9z9");
    const { text } = safeOutput({ text: cut, startCut: true });
    expect(text).toMatch(/^ok ok /);
    expect(text).not.toContain("z9");
  });

  it("hides a private key that is only partly in view", () => {
    const key = keyFile("MIIEsecretbody");
    expect(whole(key.slice(35)).text).not.toContain("body");
    for (const missing of [1, 12, 20, 26, 30]) expect(whole(key.slice(0, -missing)).text, `last ${missing} characters not printed yet`).not.toContain("MIIE");
    expect(whole(`before\n${key}\nafter`).text).toMatch(/^before\n[\s\S]*\nafter$/);
  });
});
