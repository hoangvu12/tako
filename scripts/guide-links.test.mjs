import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vite-plus/test";
import { deadLinks } from "./guide-links.mjs";

const RELEASES = "https://github.com/hoangvu12/tako/releases";
const uploads = ["Tako-1.2.3-amd64.deb", "tako-1.2.3.tgz", "tako.tgz", "SHA256SUMS"];

describe("download links in the guides", () => {
  it("are dead when the release has the file only under another name", () => {
    const text = [
      "Choose one package:",
      `- [Debian package (\`Tako-amd64.deb\`)](${RELEASES}/latest/download/Tako-amd64.deb) — recommended`,
      `- [SHA-256 checksums](${RELEASES}/latest/download/SHA256SUMS-ubuntu-x64.txt)`,
      `npm install -g ${RELEASES}/download/v<version>/tako-server-<version>.tgz`,
    ].join("\n");
    expect(deadLinks([{ name: "docs/linux-desktop.md", text }], uploads, "1.2.3")).toEqual([
      { place: "docs/linux-desktop.md:2", link: `${RELEASES}/latest/download/Tako-amd64.deb` },
      { place: "docs/linux-desktop.md:3", link: `${RELEASES}/latest/download/SHA256SUMS-ubuntu-x64.txt` },
      { place: "docs/linux-desktop.md:4", link: `${RELEASES}/download/v<version>/tako-server-<version>.tgz` },
    ]);
  });

  it("are fine when they name an uploaded file, with or without a version placeholder", () => {
    const text = [
      `npm install -g ${RELEASES}/latest/download/tako.tgz @anthropic-ai/claude-code`,
      `The newest is ${RELEASES}/latest/download/tako.tgz.`,
      `${RELEASES}/download/v<version>/tako-<version>.tgz`,
      `${RELEASES}/download/vX.Y.Z/tako-X.Y.Z.tgz`,
      `\`tako-X.Y.Z.tgz\` at \`${RELEASES}/download/vX.Y.Z/\``,
    ].join("\n");
    expect(deadLinks([{ name: "docs/self-hosting.md", text }], uploads, "1.2.3")).toEqual([]);
  });
});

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
