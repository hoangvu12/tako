import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { sourceFiles } from "@/testing/source-files";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const FRACTIONAL_SIZE = /text-\[\d+\.\d+px\]|font-size:\s*\d+\.\d+px|fontSize:\s*\d+\.\d+(?![\d.])/g;
const CHOSEN_HALF_STEPS = new Set([`components/organisms/chat/TurnPresence.tsx: text-[${13.5}px]`]);

describe("type scale", () => {
  it("sizes text in whole pixels, so neighbouring steps stay distinct", () => {
    const offenders = sourceFiles(srcRoot, (name) => /\.(tsx?|css)$/.test(name)).flatMap((file) =>
      (readFileSync(file, "utf8").match(FRACTIONAL_SIZE) ?? []).map((size) => `${relative(srcRoot, file).replaceAll("\\", "/")}: ${size}`),
    ).filter((offender) => !CHOSEN_HALF_STEPS.has(offender));
    expect(offenders).toEqual([]);
  });
});
