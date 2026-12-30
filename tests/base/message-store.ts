import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const PAGE_SIZE_AT = 16;

export class MessageStore {
  readonly #folder: string;
  readonly #file: string;

  constructor(dataDir: string) {
    this.#folder = dataDir;
    this.#file = join(dataDir, "messages.db");
  }

  filesKeptAside(): string[] {
    return readdirSync(this.#folder).filter((name) => /^messages\.db\.damaged-\d+$/.test(name));
  }

  isDamagedWhereItSays(words: string): void {
    const bytes = readFileSync(this.#file);
    const pageSize = bytes.readUInt16BE(PAGE_SIZE_AT);
    const at = bytes.indexOf(words);
    if (at < 0) throw new Error(`the store does not say "${words}"`);
    const start = at - (at % pageSize);
    writeFileSync(this.#file, bytes.fill("damaged ", start, start + pageSize));
  }

  async whileTheDiskIsFull(happens: () => Promise<void>): Promise<void> {
    const store = new DatabaseSync(this.#file);
    try {
      store.exec("CREATE TRIGGER the_disk_is_full BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END");
      await happens();
    } finally {
      store.exec("DROP TRIGGER IF EXISTS the_disk_is_full");
      store.close();
    }
  }
}
