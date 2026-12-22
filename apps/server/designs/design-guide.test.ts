import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import type { Design } from "../../../packages/shared/design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../../packages/shared/design/properties.ts";
import { runBlock } from "./block.ts";
import { fits } from "./check.ts";

const guide = readFileSync(join(import.meta.dirname, "..", "..", "..", "skills", "design", "commands.md"), "utf8");

it("the command guide's examples run, one after another, on one Design", async () => {
  let design: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Habits", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  const examples = [...guide.slice(guide.indexOf("## Examples")).matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(examples).toHaveLength(3);
  for (const code of examples) {
    const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2 });
    if (!result.ok) throw new Error(`${result.error}\n${code}`);
    design = JSON.parse(Buffer.from(result.change!.design).toString()) as Design;
  }
  expect(design.screens.map((id) => design.nodes[id]!.name)).toEqual(["Today", "Habit", "Progress"]);
  expect(design.nodes[design.screens[0]!]!.children!.map((id) => design.nodes[id]!.text ?? design.nodes[id]!.name)).toEqual(["Good morning", "Piano", "Read 20 pages"]);
  const node = /## A node\n\n```js\n([\s\S]*?)```/.exec(guide)![1];
  expect(await runBlock({ design: Buffer.from(JSON.stringify(design)), code: `Insert("canvas", ${node!.trim()});`, now: 3 })).toMatchObject({ ok: true });
});

it("the command guide says which nodes take each property", () => {
  const documented = Object.fromEntries([...guide.matchAll(/^\| `(\w+)` \| .+? \| (\w+) \|/gm)].map((row) => [row[1], row[2]]));
  const taken = (property: DesignProperty) => fits(property, "text") ? (fits(property, "frame") ? "all" : "texts") : fits(property, "frame") ? "frames" : "Screens";
  expect(documented).toEqual(Object.fromEntries((Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).map((property) => [property, taken(property)])));
});
