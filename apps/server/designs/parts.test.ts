import { describe, expect, it } from "vite-plus/test";

import type { Design, DesignNode } from "../../../packages/shared/design/design.ts";
import { designAfter, type DesignChange } from "../../../packages/shared/design/live.ts";
import { plainDesign } from "../../../packages/shared/design/plain.ts";
import { runBlock } from "./block.ts";

const EMPTY: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Shop", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
const FILES = { folder: "", copies: { "sky.jpg": "img_0123456789abcdef_80x60.png" }, seed: 1 };

interface Drawn { design: Design; returned: unknown; touched: string[]; live: DesignChange | undefined }

const together = (blocks: readonly string[]) => blocks.map((block) => `{ ${block} }`).join("\n");

async function drawnOn(design: Design, code: string): Promise<Drawn> {
  const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2, ...FILES });
  if (!result.ok) throw new Error(`${result.error}\n${code}`);
  const { said, change } = result;
  return {
    design: change ? JSON.parse(Buffer.from(change.design).toString()) as Design : design,
    returned: said.startsWith("Returned: ") ? JSON.parse(said.slice("Returned: ".length)) : undefined,
    touched: change?.touched ?? [], live: change?.live,
  };
}

async function drawn(...blocks: string[]): Promise<Drawn> {
  const lastBlock = blocks.at(-1)!, setup = blocks.slice(0, -1);
  return drawnOn(setup.length ? (await drawnOn(EMPTY, together(setup))).design : EMPTY, lastBlock);
}

async function refused(...blocks: string[]): Promise<string> {
  const result = await runBlock({ design: Buffer.from(JSON.stringify(EMPTY)), code: together(blocks), now: 2, ...FILES });
  expect(result.ok, JSON.stringify(result)).toBe(false);
  return result.ok ? "" : result.error;
}

type Shown = Omit<Partial<DesignNode>, "children"> & { children?: Shown[] };

function shown(design: Design, id: string): Shown {
  const { nodes } = plainDesign(design);
  const read = (one: string): Shown => {
    const { id: _id, outline: _outline, children, ...node } = nodes[one]!;
    return { ...node, ...(children && { children: children.map(read) }) };
  };
  return read(id);
}

const placed = (design: Design, screen = 0): Shown[] => shown(design, design.screens[screen]!).children!;

const BUTTON = `Insert("parts", { type: "frame", name: "Button", padding: 12, background: "#111111", borderRadius: 8, children: [
  { type: "icon", name: "Icon", icon: "lucide:plus" }, { type: "text", name: "Label", text: "Add", color: "#ffffff" },
] });`;
const THREE_PLACES = `
  Insert("canvas", { type: "frame", name: "Home", children: [
    { type: "part", part: "Button" },
    { type: "part", part: "Button", name: "Pay", background: "#e4572e", changes: { Label: { text: "Pay", fontWeight: 700 }, Icon: { display: "none" } } },
  ] });
  Insert("canvas", { type: "frame", name: "Cart", left: 400, children: [{ type: "frame", children: [{ type: "part", part: "Button" }] }] });
  Insert("canvas", { type: "frame", name: "About", left: 800, children: [{ type: "text", text: "About us" }] });`;
const FIND = `const [button] = Get("parts"), [icon, label] = button.children; const [home, cart, about] = Get(); const [plain, pay] = home.children;`;

describe("a Shared part", () => {
  it("is shown wherever it is placed, with what each placement says itself", async () => {
    const { design } = await drawn(BUTTON, THREE_PLACES);
    expect(placed(design)).toEqual([
      { type: "frame", name: "Button", padding: 12, background: "#111111", borderRadius: 8, children: [{ type: "icon", name: "Icon", icon: "lucide:plus" }, { type: "text", name: "Label", text: "Add", color: "#ffffff" }] },
      { type: "frame", name: "Pay", padding: 12, background: "#e4572e", borderRadius: 8, children: [{ type: "text", name: "Label", text: "Pay", color: "#ffffff", fontWeight: 700 }] },
    ]);
    expect(plainDesign(design).screens).toEqual(design.screens);
  });

  it("changes every placement, which keep their own differences, and only the Screens that use it", async () => {
    const { design, touched } = await drawn(BUTTON, THREE_PLACES, `${FIND}
      Update(button.id, { background: "#0000ff", borderRadius: 20, name: "Action" });
      Update(label.id, { text: "Buy", color: "#eeeeee", name: "Words" });
      Insert(button.id, { type: "text", text: "now" });
      Move(icon.id, button.id, 2);`);
    const [plain, pay] = placed(design), [box] = placed(design, 1);
    expect(plain).toEqual({ type: "frame", name: "Action", padding: 12, background: "#0000ff", borderRadius: 20, children: [
      { type: "text", name: "Words", text: "Buy", color: "#eeeeee" }, { type: "text", text: "now" }, { type: "icon", name: "Icon", icon: "lucide:plus" },
    ] });
    expect(pay).toEqual({ type: "frame", name: "Pay", padding: 12, background: "#e4572e", borderRadius: 20, children: [
      { type: "text", name: "Words", text: "Pay", color: "#eeeeee", fontWeight: 700 }, { type: "text", text: "now" },
    ] });
    expect(box!.children).toEqual([plain]);
    expect(touched).toEqual(design.screens.slice(0, 2));
  });

  it("reads back as the name of its part and what differs, and as ordinary nodes inside", async () => {
    const { returned } = await drawn(BUTTON, THREE_PLACES, `${FIND} return [plain, pay, Get("a6-a3"), Get(pay.id + "-" + label.id).text, Get("parts").length];`);
    expect(returned).toEqual([
      { id: "a5", type: "part", part: "Button" },
      { id: "a6", type: "part", part: "Button", name: "Pay", background: "#e4572e", changes: { Label: { text: "Pay", fontWeight: 700 }, Icon: { display: "none" } } },
      { id: "a6-a3", type: "text", name: "Label", text: "Pay", color: "#ffffff", fontWeight: 700 },
      "Pay", 1,
    ]);
  });

  it("comes along, with its differences, in a copy of a Screen made from what Get returned", async () => {
    const { design } = await drawn(BUTTON, THREE_PLACES, `${FIND} Insert("canvas", { ...Get(home.id), name: "Second", left: 1200 });`);
    expect(placed(design, 3)).toEqual(placed(design));
    expect(design.nodes[design.screens[3]!]!.children).not.toEqual(design.nodes[design.screens[0]!]!.children);
  });

  it("takes a difference by name, by id or on the node inside, adds it to the ones before, and takes it back with null", async () => {
    const { design, returned } = await drawn(BUTTON, THREE_PLACES, `${FIND}
      Update(pay.id, { background: null, padding: "4px 8px", changes: { [label.id]: { color: "red", fontWeight: null }, Icon: null } });
      Update(plain.id + "-" + label.id, { text: "More" });
      return [Get(plain.id), Get(pay.id)];`);
    expect(returned).toEqual([
      { id: "a5", type: "part", part: "Button", changes: { Label: { text: "More" } } },
      { id: "a6", type: "part", part: "Button", name: "Pay", padding: "4px 8px", changes: { Label: { text: "Pay", color: "#ff0000" } } },
    ]);
    expect(placed(design)[1]).toMatchObject({ background: "#111111", padding: "4px 8px", children: [{ icon: "lucide:plus" }, { text: "Pay", color: "#ff0000" }] });
    expect((await drawnOn(design, `${FIND} Update(pay.id, { padding: null, changes: null, name: null }); return Get(pay.id);`)).returned).toEqual({ id: "a6", type: "part", part: "Button" });
  });

  it("can lose in one placement what it has: a side, a colour under a gradient, a border, a limit", async () => {
    const { design } = await drawn(`Insert("parts", { type: "frame", name: "Card", padding: 16, border: "1px solid black", maxWidth: 300, boxShadow: "0 1px 2px black", background: "linear-gradient(red, blue), white" });
      Insert("canvas", { type: "frame", children: [{ type: "part", part: "Card", paddingLeft: 0, border: "none", maxWidth: "none", boxShadow: "none", backgroundImage: "none", flex: 1 }] });`);
    expect(placed(design)).toEqual([{ type: "frame", name: "Card", padding: "16px 16px 16px 0px", background: "#ffffff", flexGrow: 1, flexShrink: 1, flexBasis: "0%", children: [] }]);
  });

  it("can be made of other parts, be one of them with differences, and differ all the way down", async () => {
    const { design, returned, touched } = await drawn(BUTTON, `
      Insert("parts", { type: "part", part: "Button", name: "Danger button", background: "#b91c1c", changes: { Label: { text: "Delete" } } });
      Insert("parts", { type: "frame", name: "Dialog", children: [{ type: "text", name: "Question", text: "Sure?" }, { type: "part", part: "Danger button", name: "Yes" }, { type: "part", part: "Button", name: "No", changes: { Label: { text: "Keep" } } }] });
      Insert("canvas", { type: "frame", children: [{ type: "part", part: "Dialog", changes: { Question: { text: "Delete it?" }, Yes: { padding: 20, changes: { Icon: { icon: "lucide:trash" } } } } }] });`, `
      const dialog = Get()[0].children[0]; Update(Get("parts")[0].children[1].id, { fontSize: 13 }); return dialog;`);
    const inside = placed(design)[0]!.children!;
    expect(inside.map(({ text, padding, background, children = [] }) => [text, padding, background, ...children.map((one) => [one.icon ?? one.text, one.fontSize])])).toEqual([
      ["Delete it?", undefined, undefined],
      [undefined, 20, "#b91c1c", ["lucide:trash", undefined], ["Delete", 13]],
      [undefined, 12, "#111111", ["lucide:plus", undefined], ["Keep", 13]],
    ]);
    expect(returned).toMatchObject({ part: "Dialog", changes: { Question: { text: "Delete it?" }, Yes: { padding: 20, changes: { Icon: { icon: "lucide:trash" } } } } });
    expect(touched).toEqual(design.screens);
  });

  it("gives a text in one line of words the letters of a part that is a text", async () => {
    const { design } = await drawn(`Insert("parts", { type: "text", name: "Price", text: "0 euros", fontWeight: 700 });
      Insert("canvas", { type: "frame", children: [{ type: "text", children: [{ type: "text", text: "Only " }, { type: "part", part: "Price", text: "9 euros" }] }] });`);
    expect(placed(design)[0]!.children).toEqual([{ type: "text", text: "Only " }, { type: "text", name: "Price", text: "9 euros", fontWeight: 700 }]);
  });

  it("looks up the letters of the words a placement shows, also when only the part or the placement needs another font", async () => {
    const { design } = await drawn(`Insert("parts", { type: "frame", name: "Tag", children: [{ type: "text", name: "Label", text: "New" }] });
      Insert("canvas", { type: "frame", children: [{ type: "part", part: "Tag" }, { type: "part", part: "Tag", changes: { Label: { text: "New 🎉" } } }] });`);
    const fonts = (one: Design) => placed(one).map(({ children }) => children![0]!.fonts);
    const [plain, party] = fonts(design);
    expect(plain).toBeUndefined();
    expect(party).toContain("emoji");
    const { design: changed, returned } = await drawnOn(design, `Update(Get("parts")[0].children[0].id, { text: "Wow 🎉" }); Update(Get()[0].children[1].id, { changes: { Label: { text: "New" } } }); return Get()[0].children[1];`);
    expect(fonts(changed)[0]).toContain("emoji");
    expect(fonts(changed)[1]).not.toContain("emoji");
    expect(returned).toMatchObject({ changes: { Label: { text: "New" } } });
  });

  it("forgets what placements said about a node that leaves the part", async () => {
    const { returned, design } = await drawn(BUTTON, THREE_PLACES, `${FIND} Delete(icon.id); Move(label.id, about.id); return Get(home.id).children;`);
    expect(returned).toEqual([{ id: "a5", type: "part", part: "Button" }, { id: "a6", type: "part", part: "Button", name: "Pay", background: "#e4572e" }]);
    expect(placed(design)[1]!.children).toEqual([]);
    expect(placed(design, 2)[1]).toMatchObject({ type: "text", text: "Add" });
  });

  it("can be deleted once nothing places it", async () => {
    const { design } = await drawn(BUTTON, THREE_PLACES, `${FIND} for (const id of [plain.id, pay.id, cart.id]) Delete(id); Delete(button.id);`);
    expect(design.parts).toEqual([]);
    expect(Object.values(design.nodes).map(({ name, text }) => name ?? text)).toEqual(["Home", "About", "About us"]);
  });

  it.each([
    ["a part there isn't", `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Buton" }] });`, `children[0] of a frame without a name has part: "Buton", and there is no Shared part with that name. Did you mean "Button"?`],
    ["a placement that names no part", `Insert("canvas", { type: "frame", children: [{ type: "part" }] });`, `has no part. It takes the name of a Shared part. There is "Button".`],
    ["the part's name as a type", `Insert("canvas", { type: "frame", children: [{ type: "Button" }] });`, `It takes type: "part" and part: "Button" for that Shared part.`],
    ["a name inside it there isn't", `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button", changes: { Labell: { text: "Go" } } }] });`, `part "Button" (children[0] of a frame without a name) changes "Labell", and nothing in "Button" has that name or id. It has icon "Icon" (a2) and text "Label" (a3).`],
    ["a name two nodes share", `const [button] = Get("parts"); Insert(button.id, { type: "text", name: "Label", text: "Now" }); Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button", changes: { Label: { text: "Go" } } }] });`, `2 nodes in "Button" have that name: a3 and a4. Go by the id.`],
    ["words on the placement of a frame", `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button", text: "Go" }] });`, `Change the text inside by its name or id: changes: { "Label": { text: "Go" } }.`],
    ["a value that isn't one, inside", `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button", changes: { Label: { fontSize: "big" } } }] });`, `text "Label" (a3) in part "Button" (children[0] of a frame without a name) has fontSize: "big".`],
    ["a property that isn't for that node", `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button", changes: { Label: { background: "red" } } }] });`, `has "background", which only a frame takes.`],
    ["children on a placement", `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button", children: [] }] });`, `has children. A placement shows what its part has`],
    ["a placement on the Canvas", `Insert("canvas", { type: "part", part: "Button" });`, `can't lie on the Canvas. Put it in a frame there, a Screen.`],
    ["a frame's part in a text", `Insert("canvas", { type: "frame", children: [{ type: "text", children: [{ type: "part", part: "Button" }] }] });`, `can't go in a text: only texts can.`],
    ["a part in itself", `const [button] = Get("parts"); Insert(button.id, { type: "frame", children: [{ type: "part", part: "Button" }] });`, `can't go in the Shared part "Button", which it shows itself: a part can't be inside itself.`],
    ["a part in itself through another", `Insert("parts", { type: "frame", name: "Bar", children: [{ type: "part", part: "Button" }] }); Insert(Get("parts")[0].id, { type: "part", part: "Bar" });`, `part "Bar" can't go in the Shared part "Button", which it shows itself`],
    ["a part that moves into itself", `const screen = Insert("canvas", { type: "frame", children: [{ type: "frame", name: "Row", children: [{ type: "part", part: "Button" }] }] }); Move(Get(screen).children[0].id, Get("parts")[0].id);`, `can't go in the Shared part "Button", which it shows itself`],
    ["a part without a name", `Insert("parts", { type: "frame" });`, `a Shared part needs a name, which its placements go by.`],
    ["a part that loses its name", `Update(Get("parts")[0].id, { name: null });`, `a Shared part needs a name`],
    ["two parts with one name", `Insert("parts", { type: "frame", name: "Button" });`, `there is a Shared part with the name "Button" already, a1.`],
    ["a part moved onto the Canvas", `Move(Get("parts")[0].id, "canvas");`, `frame "Button" (a1) is a Shared part, which lies nowhere on the Canvas. Insert placements of it: { type: "part", part: "Button" }.`],
    ["a picture of a part", `TakeScreenshot(Get("parts")[0].children[1].id);`, `text "Label" (a3) is in a Shared part, which lies nowhere on the Canvas. Take a picture of a placement of it.`],
  ])("refuses %s", async (_what, code, error) => {
    expect(await refused(BUTTON, code)).toContain(error);
  });

  it("refuses to go while it is still placed, and says where", async () => {
    expect(await refused(BUTTON, THREE_PLACES, `Delete(Get("parts")[0].id);`)).toMatch(/^Line \d+: Delete: frame "Button" \(a1\) is a Shared part that is still placed: a5 in "Home" \(a4\), a6 in "Home" \(a4\) and a9 in "Cart" \(a7\)\. Delete those first\.\n/);
  });

  it("refuses to lose a node in one placement with Delete, and says what does it", async () => {
    expect(await refused(BUTTON, THREE_PLACES, `Delete("a6-a2");`)).toContain(`Delete: a6-a2 is inside part "Pay" (a6), a placement. Insert, Move and Delete work on the Shared part, where it is a2. Update changes how it looks in this placement, and display: "none" leaves it out here.`);
  });

  it("refuses parts that multiply without end", async () => {
    const more = Array.from({ length: 6 }, (_, n) => `Insert("parts", { type: "frame", name: "P${n + 1}", children: Array.from({ length: 10 }, () => ({ type: "part", part: "P${n}" })) });`).join("\n");
    expect(await refused(`Insert("parts", { type: "frame", name: "P0" });`, more)).toMatch(/^With this block the Design has \d+ nodes, counting a Shared part each time it is placed\. It holds at most 100000\.$/);
  });
});

const VALUES = `SetVariables({ "--accent": "rgb(228 87 46)", "--space": 12, "--line": "1px solid var(--accent)", "--face": "'Inter Variable', sans-serif" });`;
const USES = `
  Insert("canvas", { type: "frame", name: "Home", padding: "var(--space) 24px", border: "var(--line)", children: [{ type: "text", text: "Hi", color: "var(--accent)", fontSize: "var(--space)", fontFamily: "var(--face), serif" }] });
  Insert("canvas", { type: "frame", name: "Cart", left: 400, background: "linear-gradient(red, var( --accent ))", boxShadow: null });
  Insert("canvas", { type: "frame", name: "About", left: 800, background: "white" });`;

describe("a named value", () => {
  it("is filled in wherever it is used, and stays a name in the Design", async () => {
    const { design, returned } = await drawn(VALUES, USES, `return [Get("variables"), Get()[0]];`);
    expect(shown(design, design.screens[0]!)).toEqual({ type: "frame", name: "Home", padding: "12px 24px", border: "1px solid #e4572e", children: [{ type: "text", text: "Hi", color: "#e4572e", fontSize: 12, fontFamily: "Inter" }] });
    expect(shown(design, design.screens[1]!)).toMatchObject({ background: "linear-gradient(180deg, #ff0000, #e4572e)" });
    expect(returned).toMatchObject([{ "--space": 12, "--line": "1px solid var(--accent)" }, { padding: "var(--space) 24px", border: "var(--line)", children: [{ color: "var(--accent)" }] }]);
  });

  it("changes every Screen that uses it in one block, also through another value or a part", async () => {
    const { design, touched } = await drawn(VALUES, USES, `
      Insert("parts", { type: "frame", name: "Dot", background: "var(--accent)" });
      Insert(Get()[2].id, { type: "part", part: "Dot" });
      Insert("canvas", { type: "frame", name: "Empty", left: 1200 });`, `SetVariables({ "--accent": "#15803d" });`);
    expect(touched).toEqual(design.screens.slice(0, 3));
    expect(shown(design, design.screens[0]!)).toMatchObject({ border: "1px solid #15803d", children: [{ color: "#15803d" }] });
    expect(placed(design, 2)).toMatchObject([{ background: "#15803d" }]);
    expect((await drawnOn(design, `SetVariables({ "--space": 16 });`)).touched).toEqual([design.screens[0]]);
    expect((await drawnOn(design, `SetVariables({ "--accent": "#15803d" });`)).live).toBeUndefined();
  });

  it("goes in one side of what is there", async () => {
    const { design } = await drawn(VALUES, `const id = Insert("canvas", { type: "frame", children: [{ type: "frame", padding: 8, paddingLeft: "var(--space)", borderBottom: "var(--line)", borderTopLeftRadius: "var(--space)" }] });`);
    expect(placed(design)[0]).toMatchObject({ padding: "8px 8px 8px 12px", borderBottom: "1px solid #e4572e", borderRadius: "12px 0px 0px" });
  });

  it("goes away once nothing uses it", async () => {
    const { returned } = await drawn(VALUES, `SetVariables({ "--line": null, "--face": null }); return Get("variables");`);
    expect(returned).toEqual({ "--accent": "rgb(228 87 46)", "--space": 12 });
  });

  it.each([
    ["a name there isn't", `Insert("canvas", { type: "frame", background: "var(--acent)" });`, `has background: "var(--acent)", and there is no --acent. Did you mean "--accent"?`],
    ["a value that doesn't fit", `Insert("canvas", { type: "frame", background: "var(--space)" });`, `has background: "var(--space)"`],
    ["a new value that doesn't fit where it is used", `SetVariables({ "--accent": 12 });`, `text "Hi" (a2) has color: "var(--accent)". It takes a CSS colour, such as "#1f2937". --accent is 12.`],
    ["a font there isn't", `SetVariables({ "--face": "Popins, sans-serif" });`, `--face is "Popins, sans-serif". Close to it: "Poppins"`],
    ["removing one still in use", `SetVariables({ "--accent": null });`, `--line is "1px solid var(--accent)", and there is no --accent.`],
    ["values that go round", `SetVariables({ "--accent": "var(--line)" });`, `would be made from itself: --accent uses --line uses --accent.`],
    ["values that double at every step", `SetVariables(Object.fromEntries(Array.from({ length: 60 }, (_, n) => ["--v" + n, n ? \`var(--v\${n - 1}) var(--v\${n - 1})\` : "0 0 1px red"])));`, `--v7 is longer than 2000 characters with the named values it uses filled in.`],
    ["a value with a long one in it many times", `Insert(Get()[0].id, { type: "frame", boxShadow: "var(--line) ".repeat(60) });`, `, which is longer than 2000 characters with the named values it uses filled in.`],
    ["a name without dashes", `SetVariables({ accent: "red" });`, `"accent" can't be a name. One starts with two dashes, such as "--accent".`],
    ["a value that is a list", `SetVariables({ "--accent": ["red"] });`, `--accent is ["red"]. It takes a number or a string.`],
    ["values that aren't an object", `SetVariables("--accent", "red");`, `the values are "--accent". Give an object`],
    ["a named value on a node", `Insert("canvas", { type: "frame", "--accent": "red" });`, `SetVariables`],
    ["the name of an image", `Insert(Get()[0].id, { type: "image", src: "var(--accent)" });`, `has src: "var(--accent)"`],
  ])("refuses %s", async (_what, code, error) => {
    expect(await refused(VALUES, USES, code)).toContain(error);
  });
});

describe("a change that reaches an open app", () => {
  it("makes the same Design as the server has, with the nodes of other Screens untouched", async () => {
    let { design } = await drawn(BUTTON, THREE_PLACES);
    const about = plainDesign(design).nodes[design.screens[2]!];
    for (const code of [`SetVariables({ "--accent": "red" });`, `Update(Get("parts")[0].id, { background: "var(--accent)" });`, `Insert("parts", { type: "text", name: "Price", text: "9 euros" });`, `Delete(Get("parts")[1].id);`, `SetVariables({ "--accent": "blue" });`]) {
      const { design: now, live } = await drawnOn(design, code);
      const after = designAfter(design, { kind: "design.changed", botId: "ada", design: { id: now.id, name: now.name, revision: now.revision, updatedAt: now.updatedAt, screens: now.screens.length }, change: live })!;
      expect(after).toEqual(now);
      expect(plainDesign(after)).toEqual(plainDesign(now));
      expect(Object.keys(live!.nodes).length).toBeLessThan(3);
      design = after;
    }
    expect(plainDesign(design).nodes[design.screens[2]!]).toBe(about);
    expect(placed(design)[0]).toMatchObject({ background: "#0000ff" });
  });

  it("keeps the nodes a Shared part's change leaves as they are", async () => {
    const { design } = await drawn(BUTTON, `Insert("parts", { type: "frame", name: "Dot" });`, `Insert("canvas", { type: "frame", children: [{ type: "part", part: "Button" }, { type: "part", part: "Dot" }] });`);
    const [button, dot] = design.parts!, before = plainDesign(design);
    const after = plainDesign({ ...design, nodes: { ...design.nodes, [dot!]: { ...design.nodes[dot!]!, background: "#ff0000" } } });
    const [first, second] = after.nodes[design.screens[0]!]!.children!;
    expect(after.nodes[first!]).toBe(before.nodes[first!]);
    expect(after.nodes[`${first}-${design.nodes[button!]!.children![0]}`]).toBe(before.nodes[`${first}-${design.nodes[button!]!.children![0]}`]);
    expect(after.nodes[second!]).toMatchObject({ background: "#ff0000" });
  });

  it("is the Design itself when it has no Shared parts and no named values", async () => {
    const { design } = await drawn(`Insert("canvas", { type: "frame", children: [{ type: "text", text: "Hi" }] });`);
    expect(design).not.toHaveProperty("parts");
    expect(design).not.toHaveProperty("variables");
    expect(plainDesign(design)).toBe(design);
  });
});
