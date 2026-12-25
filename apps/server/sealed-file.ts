import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "./browser-sites.ts";
import { setAsideOrRefuse } from "./registry-file.ts";

function keyIn(file: string): string | null {
  try {
    const key = readFileSync(file, "utf8").trim();
    return /^[0-9a-f]{64}$/u.test(key) ? key : null;
  } catch {
    return null;
  }
}

function newKeyIn(file: string): string {
  const key = randomBytes(32).toString("hex");
  writeFileAtomic(file, `${key}\n`, { mode: 0o600 });
  return key;
}

export class SealedFile<T> {
  private readonly file: string;
  private readonly key: string | (() => string);
  private readonly schema: z.ZodType<T>;
  private readonly empty: T;
  private readonly warningWithoutContents: string;
  private cache: T | null = null;
  private unreadable = false;

  constructor(options: { dataDir: string; file: string; key: string | (() => string); schema: z.ZodType<T>; empty: T; warningWithoutContents: string }) {
    this.file = join(options.dataDir, options.file);
    this.key = typeof options.key === "string" ? join(options.dataDir, options.key) : options.key;
    this.schema = options.schema;
    this.empty = options.empty;
    this.warningWithoutContents = options.warningWithoutContents;
  }

  private keyFor(use: "reading" | "writing"): string | null {
    if (typeof this.key === "function") return this.key();
    return keyIn(this.key) ?? (use === "writing" ? newKeyIn(this.key) : null);
  }

  exists(): boolean {
    return existsSync(this.file);
  }

  read(): T {
    if (this.cache) return this.cache;
    if (!this.exists()) return (this.cache = this.empty);
    const key = this.keyFor("reading");
    try {
      if (!key) throw new Error("missing key");
      this.cache = this.schema.parse(JSON.parse(decryptBrowserState(readFileSync(this.file), key)));
      this.unreadable = false;
      return this.cache;
    } catch {
      if (!this.unreadable) console.warn(this.warningWithoutContents);
      this.unreadable = true;
      return this.empty;
    }
  }

  private setAsideWhatCouldNotBeRead(): void {
    if (!this.cache && !this.unreadable) this.read();
    if (!this.unreadable) return;
    if (this.exists()) setAsideOrRefuse(this.file);
    if (typeof this.key === "string" && existsSync(this.key)) setAsideOrRefuse(this.key);
    this.unreadable = false;
  }

  write(value: T): void {
    const parsed = this.schema.parse(value);
    this.setAsideWhatCouldNotBeRead();
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, encryptBrowserState(JSON.stringify(parsed), this.keyFor("writing")!), { mode: 0o600 });
    this.cache = parsed;
  }

  remove(): void {
    this.setAsideWhatCouldNotBeRead();
    rmSync(this.file, { force: true });
    this.cache = this.empty;
  }
}
