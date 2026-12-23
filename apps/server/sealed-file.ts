import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "./browser-sites.ts";

export class SealedFile<T> {
  private readonly file: string;
  private readonly keyFile: string;
  private readonly schema: z.ZodType<T>;
  private readonly empty: T;
  private readonly warningWithoutContents: string;
  private cache: T | null = null;

  constructor(options: { dataDir: string; file: string; keyFile: string; schema: z.ZodType<T>; empty: T; warningWithoutContents: string }) {
    this.file = join(options.dataDir, options.file);
    this.keyFile = join(options.dataDir, options.keyFile);
    this.schema = options.schema;
    this.empty = options.empty;
    this.warningWithoutContents = options.warningWithoutContents;
  }

  private savedKey(): string | null {
    try {
      const key = readFileSync(this.keyFile, "utf8").trim();
      return /^[0-9a-f]{64}$/u.test(key) ? key : null;
    } catch {
      return null;
    }
  }

  private newKey(): string {
    const key = randomBytes(32).toString("hex");
    writeFileAtomic(this.keyFile, `${key}\n`, { mode: 0o600 });
    return key;
  }

  exists(): boolean {
    return existsSync(this.file);
  }

  read(): T {
    if (this.cache) return this.cache;
    let data = this.empty;
    if (this.exists()) {
      try {
        const key = this.savedKey();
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
    writeFileAtomic(this.file, encryptBrowserState(JSON.stringify(parsed), this.savedKey() ?? this.newKey()), { mode: 0o600 });
    this.cache = parsed;
  }

  remove(): void {
    rmSync(this.file, { force: true });
    this.cache = this.empty;
  }
}
