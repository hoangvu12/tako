import { describe, expect, it } from "vite-plus/test";
import { cn } from "./cn";

describe("cn", () => {
  it.each(["note", "small", "label", "body", "lead", "title", "heading"])("keeps a text colour beside the %s size", (size) => {
    expect(cn(`text-${size}`, "text-ink")).toBe(`text-${size} text-ink`);
  });

  it.each([
    ["text-body", "text-label"],
    ["text-[13px]", "text-body"],
    ["rounded-field", "rounded-full"],
    ["z-window", "z-50"],
    ["duration-fast", "duration-200"],
    ["ease-enter", "ease-linear"],
  ])("lets the later of %s and %s win", (first, second) => {
    expect(cn(first, second)).toBe(second);
  });
});
