import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import { movedOutEntries } from "./moved-out.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

it("says no bot moved out while nothing did, whatever the bot's id, and keeps an entry under any id", () => {
  const dir = mkdtempSync(join(tmpdir(), "dusk-moved-out-"));
  dirs.push(dir);
  const entries = movedOutEntries(dir);
  for (const id of ["constructor", "toString", "hasOwnProperty"]) {
    expect(entries.get(id), id).toBeNull();
    expect(entries.bot(id), id).toBeNull();
  }
  for (const botId of ["constructor", "__proto__"]) {
    entries.add({ botId, name: "Builder", to: "device-b", at: 1, held: [] });
    expect(movedOutEntries(dir).get(botId), botId).toEqual({ botId, name: "Builder", to: "device-b", at: 1, held: [] });
  }
});
