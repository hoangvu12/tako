import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "./browser-sites.ts";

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
    let data = this.empty;
    if (this.exists()) {
      const key = this.keyFor("reading");
      try {
        if (!key) throw new Error("missing key");
        data = this.schema.parse(JSON.parse(decryptBrowserState(readFileSync(this.file), key)));
      } catch {
        console.warn(this.warningWithoutContents);
      }
    }
    this.cache = data;
    return data;
  }

  write(value: T): void {
    const parsed = this.schema.parse(value);
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, encryptBrowserState(JSON.stringify(parsed), this.keyFor("writing")!), { mode: 0o600 });
    this.cache = parsed;
  }

  remove(): void {
    rmSync(this.file, { force: true });
    this.cache = this.empty;
  }
}
