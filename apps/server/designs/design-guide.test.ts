import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import type { Design } from "../../../packages/shared/design/design.ts";
import { plainDesign } from "../../../packages/shared/design/plain.ts";
import { DESIGN_PROPERTIES, DESIGN_PROPERTY_PLACES, DESIGN_VALUE_KINDS, isProperty, type DesignProperty, type DesignValueKind } from "../../../packages/shared/design/properties.ts";
import { runBlock } from "./block.ts";
import { SHORTHANDS } from "./shorthands.ts";
import { createViews } from "./views.ts";

const page = (name: string) => readFileSync(join(import.meta.dirname, "..", "..", "..", "skills", "design", name), "utf8");
const guide = page("commands.md"), mediaGuide = page("images-and-fonts.md"), both = `${guide}\n${mediaGuide}`;
const NO_FILES = { folder: "", copies: {}, seed: 1 };
const views = createViews({ dir: "", fileUnlessSeen: () => null });
const ON = new Map([
  ["screen frame text image icon path", "all"], ["frame text image icon path", "all but Screens"], ["screen frame", "frames"], ["frame", "frames but Screens"],
  ["screen frame image", "frames, images"], ["frame image", "frames but Screens, images"], ["text", "texts"], ["text innerText", "texts, inner texts"],
  ["text innerText icon", "texts, inner texts, icons"], ["image", "images"], ["icon", "icons"], ["path", "paths"], ["icon path", "icons, paths"],
]);

it("the command guide's examples run, one after another, on one Design", async () => {
  let design: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Example", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  const examples = [...guide.slice(guide.indexOf("## Examples")).matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(examples).toHaveLength(3);
  for (const code of examples) {
    const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2, ...NO_FILES });
    if (!result.ok) throw new Error(`${result.error}\n${code}`);
    design = JSON.parse(Buffer.from(result.change!.design).toString()) as Design;
  }
  expect(design.screens.map((id) => design.nodes[id]!.name)).toEqual(["First", "Second", "Third"]);
  const shownOn = (screen: string) => design.nodes[screen]!.children!.map((id) => design.nodes[id]!.text ?? design.nodes[id]!.name);
  expect(shownOn(design.screens[0]!)).toEqual(["New title", "Row three", "Row one"]);
  const copying = /`(Insert\("canvas", \{ \.\.\.Get\(id\).+?)`/.exec(guide)![1]!;
  const copied = await runBlock({ design: Buffer.from(JSON.stringify(design)), code: `const id = Get()[0].id;\n${copying};`, now: 3, ...NO_FILES });
  if (!copied.ok) throw new Error(copied.error);
  design = JSON.parse(Buffer.from(copied.change!.design).toString()) as Design;
  expect(new Set(design.screens).size).toBe(4);
  expect(shownOn(design.screens[3]!)).toEqual(shownOn(design.screens[0]!));
  for (const [, node] of guide.slice(0, guide.indexOf("## Examples")).matchAll(/```js\n([\s\S]*?)```/g)) {
    expect(await runBlock({ design: Buffer.from(JSON.stringify(design)), code: `Insert(Get()[0].id, ${node!.trim()});`, now: 3, ...NO_FILES }), node).toMatchObject({ ok: true });
  }
});

it("the icon and the path in the guide to images and fonts can be drawn", async () => {
  const nodes = [...mediaGuide.matchAll(/```js\n\((\{ type: "(?:icon|path)"[\s\S]*?\})\)\n```/g)].map((match) => match[1]!);
  expect(nodes).toHaveLength(2);
  const design: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Shapes", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  expect(await runBlock({ design: Buffer.from(JSON.stringify(design)), code: `Insert("canvas", { type: "frame", children: [${nodes.join()}] });`, now: 2, ...NO_FILES })).toMatchObject({ ok: true });
});

it("the guides have the check's own list: every property, what it accepts and which nodes take it", () => {
  const documented = [...both.matchAll(/^\| `(\w+)` \| (.+?) \| ([\w, ]+) \|/gm)].map((row) => row.slice(1));
  const accepts = (kind: DesignValueKind) => (typeof kind === "string" ? kind : kind.map((word) => `\`${word}\``).join(", "));
  const taken = (property: DesignProperty) => ON.get(DESIGN_PROPERTY_PLACES[property].join(" "));
  expect(documented).toEqual((Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).map((property) => [property, accepts(DESIGN_PROPERTIES[property]), taken(property)]));
  const kinds = [...both.matchAll(/^- \*\*(\w+)\*\*: (.+)$/gm)].map((row) => row.slice(1));
  expect(Object.fromEntries(kinds)).toEqual(DESIGN_VALUE_KINDS);
});

it("the command guide names every other CSS name that is taken", () => {
  const others = /These CSS names work as well, and `Get` returns them under the names above: ([\s\S]*?)\./.exec(guide)![1]!;
  const named = [...others.matchAll(/`(\w+)`/g)].map(([, name]) => name!);
  expect(named.sort()).toEqual([...SHORTHANDS.keys()].filter((name) => !isProperty(name)).sort());
});

it("the examples for Shared parts and named values run, one after another, on one Design", async () => {
  let design: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Shop", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  const examples = [...page("shared-parts.md").matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(examples).toHaveLength(4);
  for (const code of examples) {
    const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2, ...NO_FILES });
    if (!result.ok) throw new Error(`${result.error}\n${code}`);
    design = JSON.parse(Buffer.from(result.change!.design).toString()) as Design;
  }
  const { screens, nodes } = plainDesign(design);
  const buttons = nodes[screens[0]!]!.children!.map((id) => nodes[id]!);
  expect(buttons.map(({ background, borderRadius }) => [background, borderRadius])).toEqual([["#008000", 16], ["#008000", 16], ["#ffffff", 16]]);
  expect(buttons.map(({ children }) => children!.map((id) => nodes[id]!.text ?? nodes[id]!.icon))).toEqual([["lucide:square", "Label"], ["lucide:square", "New words"], ["No icon"]]);
});

it.each(["app-screens.md", "websites.md", "slides.md", "posters-and-banners.md"])("the example in %s draws one Screen with content and no warnings", async (name) => {
  const examples = [...page(name).matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(examples).toHaveLength(1);
  const empty: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Example", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
  const result = await runBlock({ design: Buffer.from(JSON.stringify(empty)), code: examples[0]!, now: 2, ...NO_FILES });
  if (!result.ok) throw new Error(result.error);
  const stored = Buffer.from(result.change!.design), design = JSON.parse(stored.toString()) as Design;
  expect(design.screens).toHaveLength(1);
  expect(design.nodes[design.screens[0]!]!.children).not.toEqual([]);
  expect(await views.afterBlock({ botId: "ada", threadId: "t1" }, { stored, touched: design.screens, pictures: [] })).toEqual({ text: "", images: [] });
});
