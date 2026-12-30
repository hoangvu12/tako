import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { removeTempDir } from "../testing/cleanup.ts";
import { bytesOf, finishFolder, isExactly, missingFiles, namesThere, placeFiles, removeExtras, wholeFolder } from "./whole-folder.ts";

const WINDOWS = { windows: true, foldsCase: true };
const scratch: string[] = [];
afterEach(async () => { for (const dir of scratch.splice(0)) await removeTempDir(dir); });
const temp = () => { const dir = mkdtempSync(join(tmpdir(), "tako-folder-")); scratch.push(dir); return dir; };

describe("names a device can hold", () => {
  it("keeps every name on a system that takes them all", () => {
    const names = ["report:2025", "_report-2025_", "Notes.md", "notes.md", "a ", "con.txt"];
    expect([...namesThere(names, { windows: false, foldsCase: false })].filter(([real, there]) => real !== there)).toEqual([]);
  });

  it("gives each name Windows refuses, and each that differs only in case, one of its own", () => {
    const names = ["report:2025.md", "report-2025.md", "what?", "dir. /inside.txt", "aux.md", "Notes.md", "notes.md", "caf\u00e9", "cafe\u0301", "Case/one.txt", "case/one.txt", "plain/one.txt"];
    const there = namesThere(names, WINDOWS);
    expect(there.size).toBe(names.length);
    expect(new Set([...there.values()].map((name) => name.normalize("NFC").toLowerCase())).size).toBe(names.length);
    for (const name of [...there.values()].flatMap((path) => path.split("/"))) expect(name).toMatch(/^(?!aux\.)[^<>:"|?*\\]*[^. ]$/u);
    expect(there.get("report:2025.md")).toMatch(/^report-2025 [0-9a-f]{12}\.md$/u);
    expect(there.get("plain/one.txt")).toBe("plain/one.txt");
  });

  it("shortens a name longer than a folder can hold, whatever it is written in", () => {
    for (const name of [`${"\u{1f331}".repeat(80)}.md`, `${"n".repeat(260)}.${"x".repeat(40)}`]) {
      const there = namesThere([name], { windows: false, foldsCase: false }).get(name)!;
      expect(Buffer.byteLength(there)).toBeLessThanOrEqual(255);
    }
  });
});

it.skipIf(process.platform === "win32")("sends only what is missing, says so while a byte is wrong, and never writes through a link", async () => {
  const [from, to] = [temp(), temp()];
  const put = (path: string, text: string) => { mkdirSync(join(from, path, ".."), { recursive: true }); writeFileSync(join(from, path), text); };
  put("workspaces/old/a.txt", "one");
  put("workspaces/old/empty", "");
  put("workspaces/old/deep/b.txt", "two");
  put("workspaces/old/.tako-secrets/key", "fake-secret");
  symlinkSync("deep", join(from, "workspaces/old/again"));
  symlinkSync(from, join(from, "workspaces/old/outside"));
  const folder = await wholeFolder(from, ["workspaces/old"]);
  expect(folder.files.map(({ path }) => path)).toEqual(["workspaces/old/a.txt", "workspaces/old/deep/b.txt", "workspaces/old/empty"]);
  expect(folder.links).toEqual([{ path: "workspaces/old/again", to: "workspaces/old/deep" }]);

  const there = { dataDir: to, arriving: join(to, "placing"), folders: new Map([["workspaces/old", "workspaces/new/From laptop/Files"]]), files: [], sharedFolder: "app-docs", realNamesIn: "workspaces/new/From laptop" };
  mkdirSync(join(to, "workspaces/new/From laptop/Files"), { recursive: true });
  writeFileSync(join(to, "workspaces/new/From laptop/Files/a.txt"), "one");
  const missing = await missingFiles(there, folder);
  expect(missing.map((index) => folder.files[index]!.path)).toEqual(["workspaces/old/deep/b.txt", "workspaces/old/empty"]);
  const send = async (text?: string) => {
    const parts: Buffer[] = [];
    for await (const part of bytesOf(from, missing.map((index) => folder.files[index]!), 2)) parts.push(part);
    writeFileSync(join(to, "bundle"), text ?? Buffer.concat(parts));
    await placeFiles(there, folder, missing, join(to, "bundle"));
  };
  await send("tw0");
  expect((await missingFiles(there, folder)).map((index) => folder.files[index]!.path)).toEqual(["workspaces/old/deep/b.txt"]);
  await send();
  expect(await missingFiles(there, folder)).toEqual([]);
  await finishFolder(there, folder);
  expect(readFileSync(join(to, "workspaces/new/From laptop/Files/again/b.txt"), "utf8")).toBe("two");

  const through = { files: [{ ...folder.files[0]!, path: "workspaces/old/again/a.txt" }], links: [] };
  await expect(placeFiles(there, through, [0], join(to, "bundle"))).rejects.toThrow("is not a folder");
});

it.skipIf(process.platform === "win32")("leaves exactly the listed files in the arriving copy, and nothing beside it touched", async () => {
  const [from, to] = [temp(), temp()];
  const put = (root: string, path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); };
  put(from, "workspaces/old/kept.txt", "kept");
  put(from, "workspaces/old/was-a-folder", "a file now");
  put(from, "workspaces/old/was-a-file/inside.txt", "a folder now");
  const folder = await wholeFolder(from, ["workspaces/old"]);
  const there = { dataDir: to, arriving: join(to, "placing"), folders: new Map([["workspaces/old", "staged/Files"]]), files: [], sharedFolder: "app-docs", realNamesIn: "staged" };
  put(to, "staged/Files/kept.txt", "kept");
  put(to, "staged/Files/deleted/later.txt", "gone since");
  put(to, "staged/Files/was-a-folder/inside.txt", "old");
  put(to, "staged/Files/was-a-file", "old");
  put(to, "workspaces/main/own.txt", "the other bot's");

  await removeExtras(there, folder);
  const missing = await missingFiles(there, folder);
  const parts: Buffer[] = [];
  for await (const part of bytesOf(from, missing.map((index) => folder.files[index]!), 2)) parts.push(part);
  writeFileSync(join(to, "bundle"), Buffer.concat(parts));
  expect(await isExactly(there, folder)).toBe(false);
  await placeFiles(there, folder, missing, join(to, "bundle"));
  expect(await isExactly(there, folder)).toBe(true);
  expect(readFileSync(join(to, "staged/Files/was-a-folder"), "utf8")).toBe("a file now");
  expect(readFileSync(join(to, "workspaces/main/own.txt"), "utf8")).toBe("the other bot's");

  put(to, "staged/Files/extra.txt", "not listed");
  expect(await isExactly(there, folder)).toBe(false);
});

it("never calls both sides the same while what arrived cannot be read as a folder", async () => {
  const [from, to] = [temp(), temp()];
  mkdirSync(join(from, "workspaces/old"), { recursive: true });
  const folder = await wholeFolder(from, ["workspaces/old"]);
  const there = { dataDir: to, arriving: join(to, "placing"), folders: new Map([["workspaces/old", "staged/Files"]]), files: [], sharedFolder: "app-docs", realNamesIn: "staged" };
  expect(await isExactly(there, folder)).toBe(true);
  mkdirSync(join(to, "staged"));
  writeFileSync(join(to, "staged/Files"), "in the way");
  await expect(isExactly(there, folder)).rejects.toThrow();
});
