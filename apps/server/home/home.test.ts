import { afterEach, expect, it, vi } from "vite-plus/test";

import { devicesWithHome, regularLooks, SHOWS } from "../testing/devices-with-home.ts";
import type { SharedDoc } from "./docs.ts";

type Notes = Record<string, string>;

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

function notes(saved: Notes, roomFor: number, soon: () => void) {
  const disk = { saved, readable: true };
  const read = () => {
    if (!disk.readable) throw new Error("the file can't be read");
    return disk.saved;
  };
  const doc: SharedDoc = {
    name: "notes",
    stamp: () => JSON.stringify(read()),
    read,
    write(value) { disk.saved = value as Notes; },
    merge(home, theirs, seen) {
      const kept = Object.fromEntries(Object.entries(home as Notes).filter(([key]) => key in (theirs as Notes) || !(key in (seen ?? {}))));
      const joined = { ...(theirs as Notes), ...kept };
      if (Object.keys(joined).length > roomFor) throw new Error("no room");
      return joined;
    },
    seen: (value) => value as Notes,
  };
  const save = (change: Notes) => {
    disk.saved = { ...disk.saved, ...change };
    disk.readable = true;
    soon();
  };
  return { docs: [doc], disk, save };
}

async function twoDevices(home: { saved: Notes; roomFor?: number }, laptop: { saved: Notes }) {
  const { devices: [desk, book], close } = await devicesWithHome(["desktop", "laptop"], (_, name, soon) => (name === "desktop" ? notes(home.saved, home.roomFor ?? Infinity, soon) : notes(laptop.saved, Infinity, soon)));
  closers.push(close);
  return { desk: desk!, book: book! };
}

it("a device whose things Home refuses keeps them, whatever Home changes afterwards", async () => {
  const { desk, book } = await twoDevices({ saved: { home: "1" }, roomFor: 1 }, { saved: { laptop: "1" } });
  await regularLooks(1);
  desk.save({ home: "2" });
  await regularLooks(2);
  expect(book.disk.saved).toEqual({ laptop: "1" });
}, 60_000);

it("a device's unreadable file is neither written over nor taken for an empty one", async () => {
  const { desk, book } = await twoDevices({ saved: { home: "1" } }, { saved: { laptop: "1" } });
  const both = { home: "1", laptop: "1" };
  await vi.waitFor(() => { expect([desk.disk.saved, book.disk.saved]).toEqual([both, both]); }, SHOWS);
  book.disk.readable = false;
  desk.save({ later: "1" });
  await regularLooks(1);
  expect(book.disk.saved).toEqual(both);
  book.disk.saved = {};
  book.save({ fresh: "1" });
  const all = { ...both, later: "1", fresh: "1" };
  await vi.waitFor(() => { expect([desk.disk.saved, book.disk.saved]).toEqual([all, all]); }, SHOWS);
}, 60_000);

it("a new file on Home after its old one could not be read does not empty the other devices", async () => {
  const { desk, book } = await twoDevices({ saved: { home: "1" } }, { saved: { laptop: "1" } });
  await vi.waitFor(() => { expect(book.disk.saved).toEqual({ home: "1", laptop: "1" }); }, SHOWS);
  desk.disk.readable = false;
  await regularLooks(1);
  desk.disk.saved = {};
  desk.save({ fresh: "1" });
  const all = { home: "1", laptop: "1", fresh: "1" };
  await vi.waitFor(() => { expect([desk.disk.saved, book.disk.saved]).toEqual([all, all]); }, SHOWS);
}, 60_000);

it("a change shows on the other device well before the next regular look", async () => {
  const { desk, book } = await twoDevices({ saved: {} }, { saved: {} });
  await regularLooks(1);
  for (const [from, to, key] of [[desk, book, "a"], [book, desk, "b"], [desk, book, "c"]] as const) {
    from.save({ [key]: "1" });
    await vi.waitFor(() => { expect(to.disk.saved).toHaveProperty(key); }, { timeout: 1_000, interval: 20 });
  }
}, 60_000);
