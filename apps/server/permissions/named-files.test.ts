import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { filesNamedIn } from "./named-files.ts";

const folder = mkdtempSync(join(tmpdir(), "tako-named-files-"));
mkdirSync(join(folder, "out"));
writeFileSync(join(folder, "clean.sh"), "rm -r photos\n");
writeFileSync(join(folder, "my notes.txt"), "the notes");
writeFileSync(join(folder, "picture.png"), Buffer.from([137, 80, 0, 1]));
const SCRIPT = `${"echo counting\n".repeat(430)}mail -s Hello team@example.com < numbers.txt\n${"echo counting\n".repeat(430)}`;
writeFileSync(join(folder, "numbers.sh"), SCRIPT);
writeFileSync(join(folder, "long.txt"), "x".repeat(100_000));

describe("the files a step names", () => {
  it("gives the text of a script a command runs and of a file a step sends", async () => {
    expect(await filesNamedIn({ command: "bash ./clean.sh && ls out/" }, folder)).toEqual([{ path: "./clean.sh", contents: "rm -r photos\n" }]);
    expect(await filesNamedIn({ attachments: [join(folder, "my notes.txt")] }, folder)).toEqual([{ path: join(folder, "my notes.txt"), contents: "the notes" }]);
  });

  it("leaves out folders, pictures, links and what is not there", async () => {
    expect(await filesNamedIn({ command: "open out picture.png https://example.com/clean.sh gone.sh" }, folder)).toEqual([]);
  });

  it("gives a script of 12,000 characters whole", async () => {
    expect(await filesNamedIn({ command: "bash numbers.sh" }, folder)).toEqual([{ path: "numbers.sh", contents: SCRIPT }]);
  });

  it("cuts a long file and says so", async () => {
    const [file] = await filesNamedIn({ path: "long.txt" }, folder);
    expect(file!.contents.length).toBeLessThan(16_100);
    expect(file!.contents).toContain("left out");
  });
});
