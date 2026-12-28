import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vite-plus/test";
import { parseGitHubReleases } from "../packages/shared/release-notes.ts";
import { releaseText } from "./release-text.mjs";

function repositoryWith(files) {
  const root = mkdtempSync(join(tmpdir(), "tako-release-text-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".github/release/notes"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, ".github/release/notes", name), text);
  return root;
}

const numbered = (count) => Array.from({ length: count }, (_, index) => `- Change ${index + 1}.\n`).join("");

describe("the text of a release", () => {
  it("shows in the app line by line as the version's file has it", () => {
    const root = repositoryWith({ "1.2.3.md": numbered(20), "1.2.2.md": "- An older change.\n" });
    const [release] = parseGitHubReleases([{ tag_name: "v1.2.3", body: releaseText(root, "1.2.3") }]);
    expect(release.items.map(({ text }) => text)).toEqual(Array.from({ length: 20 }, (_, index) => `Change ${index + 1}.`));
  });

  it("is refused when the version has no file", () => {
    const root = repositoryWith({ "1.2.2.md": "- An older change.\n" });
    expect(() => releaseText(root, "1.2.3")).toThrow(".github/release/notes/1.2.3.md is missing. Write what is new in 1.2.3 there");
  });

  it("is refused when it has more than 20 lines", () => {
    const root = repositoryWith({ "1.2.3.md": numbered(21) });
    expect(() => releaseText(root, "1.2.3")).toThrow(".github/release/notes/1.2.3.md has 21 lines. Keep the 20 that matter most");
  });

  it.each(["- **Voice** is faster.", "- Run `tako update`."])("is refused with the line that has Markdown in it: %s", (line) => {
    const root = repositoryWith({ "1.2.3.md": `- Calls are clearer.\n${line}\n` });
    expect(() => releaseText(root, "1.2.3")).toThrow(`Use plain words in this line: ${line}`);
  });
});
