import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import type { Design } from "../../../packages/shared/design/design.ts";
import { DesignStore, summaryOf } from "./store.ts";

const PICTURE = { file: "dsg_00000001-1.png", w: 640, h: 400 };
const design = (more: Partial<Design> = {}): Design => ({
  v: 1, id: "dsg_00000001", botId: "ada", name: "Shop", revision: 1, createdAt: 1, updatedAt: 1, screens: ["a1"], nodes: { a1: { id: "a1", type: "frame", children: [] } }, ...more,
});

let dir: string;
let store: DesignStore;
const save = (one: Design) => store.save("ada", Buffer.from(JSON.stringify(one)), summaryOf(one));
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "designs-store-"));
  store = new DesignStore(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("lists a Design as its file says when the summary beside it is lost, or left from before a crash", () => {
  save(design());
  store.setPicture("ada", "dsg_00000001", PICTURE);
  const summaryFile = join(dir, "ada", "dsg_00000001.summary.json");
  const left = readFileSync(summaryFile);
  save(design({ name: "Corner shop", revision: 2, updatedAt: 2 }));
  writeFileSync(summaryFile, left);
  utimesSync(join(dir, "ada", "dsg_00000001.json"), 5, 5);
  const now = { id: "dsg_00000001", name: "Corner shop", revision: 2, updatedAt: 2, screens: 1 };
  expect(store.list("ada")).toEqual([{ ...now, picture: PICTURE }]);
  rmSync(summaryFile);
  expect(store.list("ada")).toEqual([now]);
});
