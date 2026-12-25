// the `tako` package is not on the npm registry (scripts/build-npm-package.mjs marks it private), so any doc, page or
// message that says `npx tako`, `npm install -g tako` or `tako@latest` sends people to a 404. installs go
// through the release tarball (tako.tgz on GitHub releases) and updates through `tako update`. if the package is
// ever published to npm, drop `private: true` there and this check stops applying.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const ROOT = join(import.meta.dirname, "..");
export const BY_NAME = /\bnpx\s+(?:--yes\s+|-y\s+)?tako(?:@[\w.]+)?(?=[\s`'")\]]|$)|\bnpm\s+(?:i|install|add)\s+(?:-g|--global)\s+(?:--prefix\s+\S+\s+)?tako(?:@[\w.]+)?(?=[\s`'")\]]|$)|\btako@(?:latest|next|\d+\.\d+\.\d+|X\.Y\.Z)\b/;

describe("install instructions", () => {
  it("never send people to npx or npm install tako while the package is not on npm", () => {
    const builder = readFileSync(join(ROOT, "scripts", "build-npm-package.mjs"), "utf8");
    if (!/^\s*private: true,/m.test(builder)) return;
    const files = execFileSync("git", ["ls-files", "-z", "--", "*.md", "*.html", "*.ts", "*.tsx", "*.mjs", "*.js", "*.sh", "*.yml", "*.json"], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 << 20 })
      .split("\0").filter(Boolean)
      .filter(f => !/(^|\/)node_modules\/|\.test\.|\.node-test\.|^pnpm-lock|^apps\/site\/public\/landing\/releases\/|^third_party\//.test(f));
    const hits: string[] = [];
    for (const file of files) {
      let text: string;
      try { text = readFileSync(join(ROOT, file), "utf8"); } catch { continue; }
      if (!/tako/.test(text)) continue;
      text.split("\n").forEach((line, i) => { if (BY_NAME.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`); });
    }
    expect(hits, "install from https://github.com/hoangvu12/tako/releases/latest/download/tako.tgz and update with `tako update` instead").toEqual([]);
  });

  it("documents the install that works", () => {
    const tarball = "https://github.com/hoangvu12/tako/releases/latest/download/tako.tgz";
    expect(readFileSync(join(ROOT, "docs/self-hosting.md"), "utf8")).toContain(tarball);
    expect(readFileSync(join(ROOT, "docs/cli-onboarding.md"), "utf8")).toContain(tarball);
  });

  it("knows the forms that 404 and the ones that work", () => {
    for (const bad of ["npx tako", "npx tako start", "run `npx -y tako serve`", "npm install -g tako", "npm i --global tako@0.2.31", "npx tako@latest", "npm install --global --prefix /home/x/.local tako@X.Y.Z"]) expect(BY_NAME.test(bad), bad).toBe(true);
    for (const good of ["npm install --global --prefix \"$HOME/.local\" https://github.com/hoangvu12/tako/releases/latest/download/tako.tgz", "tako serve", "npm install -g ./tako-0.2.31.tgz", "npx tako-helper", "@tako/mobile"]) expect(BY_NAME.test(good), good).toBe(false);
  });
});
