import { appendFileSync, createReadStream, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { expect, it, vi } from "vite-plus/test";

import { ledgerRows } from "./ledger.ts";

vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  return { ...real, createReadStream: vi.fn(real.createReadStream) };
});

it("counts each turn once after the disk failed halfway through a read", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "tako-ledger-"));
  try {
    mkdirSync(join(dataDir, "usage"));
    const ledger = join(dataDir, "usage", "2026-10.jsonl");
    const book = (...threads: string[]) => {
      for (const threadId of threads) appendFileSync(ledger, `${JSON.stringify({ at: "2026-10-22T09:00:00.000Z", botId: "b", botName: "B", threadId, instanceId: "claude", driverKind: "claude", model: "m", input: 1, output: 1, cachedInput: 0, costUsd: null, trigger: { kind: "owner" } })}\n`);
    };
    const read = async () => (await ledgerRows(dataDir, Date.UTC(2026, 9, 22), Date.UTC(2026, 9, 23))).map((row) => row.threadId);
    book("one");
    expect(await read()).toEqual(["one"]);
    const known = readFileSync(ledger).length;
    book("two", "three");
    vi.mocked(createReadStream).mockImplementationOnce(() => Readable.from((async function* () {
      yield readFileSync(ledger).subarray(known).toString();
      throw new Error("EIO: i/o error, read");
    })()) as ReturnType<typeof createReadStream>);
    await expect(read()).rejects.toThrow("EIO");
    expect(await read()).toEqual(["one", "two", "three"]);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
