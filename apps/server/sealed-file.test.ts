import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { SealedFile } from "./sealed-file.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tako-sealed-"));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

const open = () => new SealedFile<string[]>({ dataDir: dir, file: "notes.enc", key: "notes-key", schema: z.array(z.string()), empty: [], warningWithoutContents: "could not be opened" });

it.each([
  ["saving", (file: SealedFile<string[]>) => file.write(["new"])],
  ["removing", (file: SealedFile<string[]>) => file.remove()],
])("keeps a file it could not open, and its key, when %s", (_name, change) => {
  open().write(["old"]);
  const [sealed, key] = ["notes.enc", "notes-key"].map((name) => readFileSync(join(dir, name)));
  writeFileSync(join(dir, "notes-key"), "damaged");
  const file = open();
  expect(file.read()).toEqual([]);
  change(file);
  const aside = readdirSync(dir).find((name) => name.startsWith("notes.enc.unreadable-"))!;
  expect(readFileSync(join(dir, aside)).equals(sealed!)).toBe(true);
  expect(readdirSync(dir).some((name) => name.startsWith("notes-key.unreadable-"))).toBe(true);
  writeFileSync(join(dir, "notes-key"), key!);
  renameSync(join(dir, aside), join(dir, "notes.enc"));
  expect(open().read()).toEqual(["old"]);
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("keeps a file it was not allowed to read, and its key, when it saves after access is back", () => {
  open().write(["old"]);
  const [sealed, key] = ["notes.enc", "notes-key"].map((name) => readFileSync(join(dir, name)));
  const file = open();
  chmodSync(dir, 0);
  try { expect(file.read()).toEqual([]); } finally { chmodSync(dir, 0o700); }
  file.write(["new"]);
  const aside = readdirSync(dir).filter((name) => name.includes(".unreadable-")).sort();
  expect(aside).toEqual([expect.stringMatching(/^notes-key\./), expect.stringMatching(/^notes\.enc\./)]);
  expect(aside.map((name) => readFileSync(join(dir, name)))).toEqual([key, sealed]);
});

it("reads the file again once what stopped it has passed", () => {
  open().write(["old"]);
  renameSync(join(dir, "notes-key"), join(dir, "elsewhere"));
  const file = open();
  expect(file.read()).toEqual([]);
  renameSync(join(dir, "elsewhere"), join(dir, "notes-key"));
  expect(file.read()).toEqual(["old"]);
});

it("saves nothing over a file it can neither read nor copy", () => {
  mkdirSync(join(dir, "notes.enc"));
  const file = open();
  expect(file.read()).toEqual([]);
  expect(() => file.write(["new"])).toThrow(/nothing was saved over it/);
});
