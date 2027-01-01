import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const GIT_KNOWS_NOBODY = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" };
const AS_ADA = ["-c", "user.name=Ada", "-c", "user.email=ada@example.com"];

export function whereIs(program: "git" | "ps" | "ssh" | "ssh-keygen"): string {
  return execFileSync("/bin/sh", ["-c", `command -v ${program}`], { encoding: "utf8" }).trim();
}

export class GitFolder {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  static withAReadme(path: string): GitFolder {
    const folder = new GitFolder(path);
    mkdirSync(path);
    folder.git("init", "-q", "-b", "main");
    folder.writes("readme.txt", "The old garden.");
    folder.commits();
    return folder;
  }

  git(...words: string[]): string {
    return execFileSync("git", ["-C", this.path, ...words], { encoding: "utf8", env: { PATH: process.env.PATH, ...GIT_KNOWS_NOBODY } }).trim();
  }

  commits(): void {
    this.git("add", "-A");
    this.git(...AS_ADA, "commit", "-qm", "What was done");
  }

  merges(branch: string): void {
    this.git(...AS_ADA, "merge", "-q", "--no-ff", "-m", `Take in ${branch}`, branch);
  }

  get isThere(): boolean {
    return existsSync(this.path);
  }

  writes(file: string, words: string): void {
    writeFileSync(join(this.path, file), `${words}\n`);
  }

  reads(file: string): string | undefined {
    const path = join(this.path, file);
    return existsSync(path) ? readFileSync(path, "utf8").trim() : undefined;
  }
}
