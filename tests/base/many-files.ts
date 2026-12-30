import { once } from "node:events";
import { readdirSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withinTimeLeft } from "./time-left.ts";

const HOW_MANY = 4_000, BETWEEN_THE_BOTS_AND_THE_CHATS = "c-";
const isOneOfThem = (name: string | null) => name?.startsWith(BETWEEN_THE_BOTS_AND_THE_CHATS) === true;

export class ManyFiles {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
    for (let number = 0; number < HOW_MANY; number++) writeFileSync(join(folder, `${BETWEEN_THE_BOTS_AND_THE_CHATS}${number}`), "");
  }

  async beginToMove(): Promise<void> {
    const watcher = watch(this.#folder);
    try {
      await withinTimeLeft("the files in the data folder begin to move", (async () => {
        for (;;) {
          const [, name] = await once(watcher, "change") as [string, string | null];
          if (isOneOfThem(name)) return;
        }
      })());
    } finally {
      watcher.close();
    }
  }

  areHalfMoved(): boolean {
    const left = readdirSync(this.#folder).filter(isOneOfThem).length;
    return left > 0 && left < HOW_MANY;
  }
}
