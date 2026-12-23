import { expect, it } from "vite-plus/test";
import { carried, carriedExport } from "./for-bots.ts";

const MB = 1024 * 1024;
const exportOf = (...files: Array<{ name: string; bytes: Uint8Array }>) => ({ folder: "shop", about: "", files });

it("carries an export to another device up to 50 MB, and says what to do about a larger one", async () => {
  const half = { name: "home.png", bytes: new Uint8Array(25 * MB) };
  expect((await carried(exportOf(half, half))).files).toHaveLength(2);
  await expect(carried(exportOf(half, half, { name: "cart.png", bytes: new Uint8Array(1) }))).rejects.toThrow("over 50 MB, the most that goes from one device to another at once. Export one Screen at a time");
});

it("takes no name from another device that leads out of the folder of the export", async () => {
  const isTaken = async (name: string) => carriedExport.safeParse(await carried(exportOf({ name, bytes: new Uint8Array(1) }))).success;
  for (const name of ["home@2x.png", "files/mark.svg", "ホーム.html"]) expect(await isTaken(name), name).toBe(true);
  for (const name of ["../home.png", "files/../../home.png", "/etc/home.png", "..\\home.png", "..", "files/..", "a/b.png"]) expect(await isTaken(name), name).toBe(false);
});
