import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import type { Design } from "../../../packages/shared/design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../../packages/shared/design/properties.ts";
import { runBlock } from "./block.ts";
import { fits } from "./check.ts";

const page = (name: string) => readFileSync(join(import.meta.dirname, "..", "..", "..", "skills", "design", name), "utf8");
const guide = page("commands.md"), mediaGuide = page("images-and-fonts.md");
const NO_FILES = { folder: "", copies: {} };

it("the command guide's examples run, one after another, on one Design", async () => {
  let design: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Habits", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  const examples = [...guide.slice(guide.indexOf("## Examples")).matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(examples).toHaveLength(3);
  for (const code of examples) {
    const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2, ...NO_FILES });
    if (!result.ok) throw new Error(`${result.error}\n${code}`);
    design = JSON.parse(Buffer.from(result.change!.design).toString()) as Design;
  }
  expect(design.screens.map((id) => design.nodes[id]!.name)).toEqual(["Today", "Habit", "Progress"]);
  expect(design.nodes[design.screens[0]!]!.children!.map((id) => design.nodes[id]!.text ?? design.nodes[id]!.name)).toEqual(["Good morning", "Piano", "Read 20 pages"]);
  const node = /## A node\n\n```js\n([\s\S]*?)```/.exec(guide)![1];
  expect(await runBlock({ design: Buffer.from(JSON.stringify(design)), code: `Insert("canvas", ${node!.trim()});`, now: 3, ...NO_FILES })).toMatchObject({ ok: true });
});

it("the icon and the path in the guide to images and fonts can be drawn", async () => {
  const nodes = [...mediaGuide.matchAll(/```js\n\((\{ type: "(?:icon|path)"[\s\S]*?\})\)\n```/g)].map((match) => match[1]!);
  expect(nodes).toHaveLength(2);
  const design: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Shapes", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  expect(await runBlock({ design: Buffer.from(JSON.stringify(design)), code: `Insert("canvas", { type: "frame", children: [${nodes.join()}] });`, now: 2, ...NO_FILES })).toMatchObject({ ok: true });
});

it("the guides say which nodes take each property", () => {
  const documented = Object.fromEntries([...`${guide}\n${mediaGuide}`.matchAll(/^\| `(\w+)` \| .+? \| ([\w, ]+) \|/gm)].map((row) => [row[1], row[2]]));
  const NODES = { frame: "frames", text: "texts", image: "images", icon: "icons", path: "paths" } as const;
  function taken(property: DesignProperty): string {
    const on = Object.entries(NODES).filter(([type]) => fits(property, type as keyof typeof NODES)).map(([, nodes]) => nodes);
    return on.length === Object.keys(NODES).length ? "all" : on.join(", ") || "Screens";
  }
  expect(documented).toEqual(Object.fromEntries((Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).map((property) => [property, taken(property)])));
});
