import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vite-plus/test";


describe("the files a release uploads", () => {
  it("hold the server package under a name without a version too, listed in SHA256SUMS", () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-uploads-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "Tako-1.2.3-amd64.deb"), "deb");
    writeFileSync(join(dir, "tako-1.2.3.tgz"), "server package");
    const root = join(import.meta.dirname, "..");
    const listed = execFileSync("bash", [join(root, ".github/release/write-sums-list-uploads.sh"), dir, join(root, "LICENSE")], { encoding: "utf8" });
    expect(listed.trim().split("\n")).toContain(`${dir}/tako.tgz`);
    expect(readFileSync(join(dir, "tako.tgz"), "utf8")).toBe("server package");
    const sum = createHash("sha256").update("server package").digest("hex");
    expect(readFileSync(join(dir, "SHA256SUMS"), "utf8").split("\n")).toEqual(expect.arrayContaining([`${sum}  tako-1.2.3.tgz`, `${sum}  tako.tgz`]));
  });
});
