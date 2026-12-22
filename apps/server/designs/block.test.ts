import { describe, expect, it } from "vite-plus/test";

import type { Design } from "../../../packages/shared/design/design.ts";
import { runBlock } from "./block.ts";

const EMPTY: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Shop", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
const NO_FILES = { folder: "", copies: {} };

async function drawn(...blocks: string[]): Promise<{ design: Design; said: string; touched: string[] }> {
  let design = EMPTY, said = "", touched: string[] = [];
  for (const code of blocks) {
    const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2, ...NO_FILES });
    if (!result.ok) throw new Error(result.error);
    if (result.change) design = JSON.parse(Buffer.from(result.change.design).toString()) as Design;
    said = result.said;
    touched = result.change?.touched ?? [];
  }
  return { design, said, touched };
}

async function refused(code: string): Promise<string> {
  const result = await runBlock({ design: Buffer.from(JSON.stringify(EMPTY)), code, now: 2, ...NO_FILES });
  expect(result.ok, JSON.stringify(result)).toBe(false);
  return result.ok ? "" : result.error;
}

const TWO_SCREENS = `
  Insert("canvas", { type: "frame", name: "Home", children: [
    { type: "frame", name: "Header", children: [{ type: "text", name: "Title", text: "Shop" }] },
    { type: "text", name: "Footer", text: "Open until nine" },
  ] });
  Insert("canvas", { type: "frame", name: "Cart", left: 400, top: 0 });`;
const FIND = `const [home, cart] = Get(); const [header, footer] = home.children; const [title] = header.children;`;

describe("commands", () => {
  it("keeps what a node says about itself, with lengths in pixels and colours as hex", async () => {
    const { design } = await drawn(`Insert("canvas", { type: "frame", name: "Home", left: -20, width: "390px", height: "auto", gap: "12", padding: "8px 16", background: "rgb(31 41 55 / 50%)", children: [
      { type: "text", text: 42, color: "white", fontWeight: "600", width: "50%", fontFamily: "Inter", textAlign: null },
    ] });`);
    const [home, label] = Object.values(design.nodes);
    expect(design.screens).toEqual([home!.id]);
    expect(home).toEqual({ id: home!.id, type: "frame", name: "Home", left: -20, width: 390, height: "auto", gap: 12, padding: "8px 16px", background: "#1f293780", children: [label!.id] });
    expect(label).toEqual({ id: label!.id, type: "text", text: "42", color: "#ffffff", fontWeight: 600, width: "50%", fontFamily: "Inter" });
    expect(design).toMatchObject({ revision: 1, updatedAt: 2, createdAt: 1 });
  });

  it("reads back nested nodes to the depth asked for", async () => {
    const { said } = await drawn(TWO_SCREENS, `${FIND} return { screens: Get().map((screen) => screen.name), title: title.text, shallow: Get(home.id, 0).children.length === 2 && typeof Get(home.id, 0).children[0] };`);
    expect(said).toBe('Returned: {"screens":["Home","Cart"],"title":"Shop","shallow":"string"}');
  });

  it("moves, changes and deletes nodes with everything in them, and says which Screens that touched", async () => {
    const { design, touched } = await drawn(TWO_SCREENS, `${FIND}
      Move(header.id, cart.id);
      Update(title.id, { text: "Basket", fontSize: 30, name: null });
      Delete(footer.id);
      Delete(Insert(home.id, { type: "frame", children: [{ type: "text", text: "Soon" }] }));`);
    const [home, cart] = design.screens.map((id) => design.nodes[id]!);
    expect(home!.children).toEqual([]);
    const header = design.nodes[cart!.children![0]!]!;
    expect(design.nodes[header.children![0]!]).toEqual({ id: header.children![0], type: "text", text: "Basket", fontSize: 30 });
    expect(Object.keys(design.nodes)).toHaveLength(4);
    expect(touched.sort()).toEqual([...design.screens].sort());
    expect((await drawn(TWO_SCREENS, `${FIND} Update(title.id, { text: "Basket" });`)).touched).toHaveLength(1);
  });

  it("puts nodes at the index given, among the others", async () => {
    const { said } = await drawn(TWO_SCREENS, `${FIND}
      Insert(home.id, { type: "text", text: "First" }, 0);
      Move(footer.id, home.id, 1);
      Move(cart.id, "canvas", 0);
      return [Get().map((screen) => screen.name), Get(home.id).children.map((node) => node.text ?? node.name)];`);
    expect(said).toBe('Returned: [["Cart","Home"],["First","Open until nine","Header"]]');
  });

  it("drops a Screen's place on the Canvas when it goes into a frame", async () => {
    const { design } = await drawn(TWO_SCREENS, `${FIND} Move(cart.id, home.id);`);
    expect(Object.values(design.nodes).find((node) => node.name === "Cart")).not.toHaveProperty("left");
    expect(design.screens).toHaveLength(1);
  });

  it("never gives an id twice, not even after its node is gone", async () => {
    const first = await drawn(`Insert("canvas", { type: "frame", name: "One" });`);
    const again = await drawn(`Insert("canvas", { type: "frame", name: "One" });`, `Delete(Get()[0].id); Insert("canvas", { type: "frame", name: "Two" });`);
    expect(again.design.screens).toHaveLength(1);
    expect(again.design.screens).not.toEqual(first.design.screens);
  });

  it("copies a node read with Get, under new ids", async () => {
    const { design } = await drawn(TWO_SCREENS, `${FIND} Insert(cart.id, header);`);
    expect(Object.values(design.nodes).filter((node) => node.name === "Title")).toHaveLength(2);
  });

  it("leaves the Design alone when a block only reads or sets what is there already", async () => {
    const { design } = await drawn(TWO_SCREENS, `${FIND} Update(title.id, { text: "Shop" });`);
    expect(design.revision).toBe(1);
  });
});

it("keeps an icon under its set's name, whichever way it was asked for", async () => {
  const icons = ["lucide:arrow-right", "ArrowRight", "ph:house_bold", "github-logo"].map((icon) => `{ type: "icon", icon: "${icon}" }`);
  const { said } = await drawn(`const id = Insert("canvas", { type: "frame", children: [${icons.join()}] }); return Get(id).children.map(({ id, ...icon }) => icon);`);
  expect(JSON.parse(said.replace("Returned: ", ""))).toEqual(["lucide:arrow-right", "lucide:arrow-right", "phosphor:house-bold", "phosphor:github-logo"].map((icon) => ({ type: "icon", icon })));
});

it("keeps a path with its numbers written apart, also those that SVG lets run together", async () => {
  const { said } = await drawn(`const id = Insert("canvas", { type: "frame", children: [{ type: "path", d: "M5.5.5a1 1 0 011-1zm-1e1 2", viewBox: "0,0 10,10" }] }); return Get(id).children[0].d;`);
  expect(said).toBe("Returned: M 5.5 0.5 a 1 1 0 0 1 1 -1 z m -10 2");
});

describe("refusals", () => {
  it.each([
    ["a misspelled property", `{ type: "text", text: "Hi", fontWieght: 700 }`, `text "Hi" (children[0] of frame "Home") has "fontWieght", which isn't supported. Did you mean "fontWeight"?\nA text takes width, height, flexGrow, color, fontFamily, fontSize, fontWeight, lineHeight, textAlign.`],
    ["a word that isn't one of the values", `{ type: "frame", name: "Row", alignItems: "centre" }`, `frame "Row" (children[0] of frame "Home") has alignItems: "centre". It takes "stretch", "flex-start", "center" or "flex-end". Did you mean "center"?`],
    ["a negative size", `{ type: "frame", width: -4 }`, `has width: -4. It takes a number of pixels, a percentage such as "50%", or "auto".`],
    ["a number that isn't one", `{ type: "frame", gap: 0 / 0 }`, `has gap: "NaN". It takes a number of pixels, 0 or more.`],
    ["five lengths", `{ type: "frame", padding: "1 2 3 4 5" }`, `It takes a number of pixels, or two to four such as "12px 24px".`],
    ["an unknown colour", `{ type: "frame", background: "brand" }`, `It takes a CSS colour such as "#1f2937".`],
    ["a font there isn't", `{ type: "text", text: "Hi", fontFamily: "Popins" }`, `It takes the name of a web font, such as "Playfair Display". Close to it: "Poppins".`],
    ["a font that isn't open", `{ type: "text", text: "Hi", fontFamily: "Helvetica Neue, sans-serif" }`, `Close to it: "Arimo".`],
    ["a book in one text", `{ type: "text", text: "word ".repeat(3000) }`, `has a text of 15000 characters. It takes at most 10000: split it into several texts.`],
    ["a style object", `{ type: "frame", style: { gap: 4 } }`, `There is no style object: each property goes on the node itself.`],
    ["text looks on a frame", `{ type: "frame", color: "red" }`, `has "color", which only a text or an icon takes.`],
    ["a place inside a frame", `{ type: "frame", left: 4 }`, `has "left", which only a Screen takes.`],
    ["a frame's text", `{ type: "frame", text: "Buy" }`, `Put it in a text node among its children.`],
    ["a text without words", `{ type: "text" }`, `has no text.`],
    ["a text with children", `{ type: "text", text: "Hi", children: [] }`, `Only a frame holds other nodes.`],
    ["a child that is no node", `"Buy"`, `children[0] of frame "Home" is "Buy", not a node`],
    ["an unknown type", `{ type: "button" }`, `has type: "button". It takes "frame", "text", "image", "icon" or "path".`],
    ["an icon there isn't", `{ type: "icon", icon: "lucide:shoping-bag" }`, `Close to it: "lucide:shopping-bag"`],
    ["an icon without a name", `{ type: "icon" }`, `an icon without a name (children[0] of frame "Home") has no icon. It needs one.`],
    ["a path that breaks off", `{ type: "path", d: "M0 0 L", viewBox: "0 0 1 1" }`, `has d: "M0 0 L". It takes an SVG path`],
    ["an image in background", `{ type: "frame", background: "url(sky.jpg)" }`, `An image goes in backgroundImage.`],
    ["an image the server never had", `{ type: "image", src: "img_0123456789abcdef_8x8.png" }`, `The server has no image with that name.`],
    ["an id of its own", `{ type: "frame", id: "header" }`, `The server gives each node its id`],
  ])("%s", async (_what, node, error) => {
    const said = await refused(`Insert("canvas", { type: "frame", name: "Before" });\nInsert("canvas", { type: "frame", name: "Home", children: [\n  ${node}] });`);
    expect(said).toContain(error);
    expect(said).toMatch(/^Line 2: Insert: /);
  });

  it.each([
    ["a text on the Canvas", `Insert("canvas", { type: "text", text: "Hi" });`, `can't lie on the Canvas`],
    ["a parent that can't hold nodes", `const id = Insert("canvas", { type: "frame", children: [{ type: "text", text: "Hi" }] }); Insert(Get(id).children[0].id, { type: "frame" });`, `can't hold other nodes`],
    ["a frame inside itself", `const id = Insert("canvas", { type: "frame", children: [{ type: "frame" }] }); Move(id, Get(id).children[0].id);`, `can't go inside itself`],
    ["frames inside frames without end", `let node = { type: "frame", name: "Innermost" }; for (let n = 0; n < 50; n++) node = { type: "frame", children: [node] }; Insert("canvas", node);`, `frame "Innermost" (children[0] of a frame without a name) is more than 50 levels deep. Use fewer frames inside frames.`],
    ["a move that ends up too deep", `const chain = (n) => (n ? { type: "frame", children: [chain(n - 1)] } : { type: "frame", name: "End" }); let last = Get(Insert("canvas", chain(29))); while (last.children.length) last = last.children[0]; Move(Insert("canvas", chain(20)), last.id);`, `is more than 50 levels deep.`],
    ["a name for an id", `Insert("canvas", { type: "frame", name: "Home" }); Delete("Home");`, `there is no node with the id "Home". The frame with that name has the id "a1".`],
    ["an index past the end", `Insert("canvas", { type: "frame" }, 3);`, `the index is 3. It takes 0; without it the node goes last.`],
    ["children in Update", `const id = Insert("canvas", { type: "frame" }); Update(id, { children: [] });`, `gets and loses children with Insert, Move and Delete`],
    ["await", `const id = await Insert("canvas", { type: "frame" });`, `Write the block without await`],
    ["work left for later", `(async () => { await 1; Insert("canvas", { type: "frame" }); })();`, `Write the block without await`],
  ])("%s", async (_what, code, error) => {
    expect(await refused(code)).toContain(error);
  });

  it("names the line of the block's own mistakes", async () => {
    expect(await refused(`const home = undefined;\n\nhome.id;\n\nreturn home;`)).toBe("Line 3: TypeError: cannot read property 'id' of undefined");
    expect(await refused(`const a = 1;\nconst b = ;\nreturn a;`)).toMatch(/^Line 2: SyntaxError: /);
    expect(await refused(`throw { why: "tired" };`)).toBe('the block threw {"why":"tired"}');
  });
});

describe("the sandbox", () => {
  it("finds nothing of the server, the network, files or timers", async () => {
    const names = ["process", "require", "module", "fetch", "XMLHttpRequest", "WebSocket", "setTimeout", "setInterval", "setImmediate", "queueMicrotask", "Buffer", "navigator", "WebAssembly", "Worker", "std", "os"];
    const { said } = await drawn(`return ${JSON.stringify(names)}.filter((name) => name in globalThis || Insert.constructor("return typeof " + name)() !== "undefined");`);
    expect(said).toBe("Returned: []");
    expect(await refused(`return import("node:fs");`)).toContain("without await, async and promises");
  });

  it("stops an endless block, one stuck inside a single call and one that eats memory, while others go on", async () => {
    let over = false;
    const endless = refused(`let n = 0;\nfor (;;) { try { for (;;) n++; } catch {} }`).finally(() => { over = true; });
    const greedy = refused(`const kept = [];\nfor (;;) kept.push({ n: kept.length });`);
    const stuck = refused(`[].indexOf.call({ length: 2 ** 53 - 1 }, 1);`);
    await drawn(TWO_SCREENS);
    expect(over).toBe(false);
    expect(await endless).toMatch(/^The block ran for more than 3 seconds and was stopped, at line \d or after it\.$/);
    expect(await greedy).toBe("The block used more than 64 MB of memory and was stopped, at line 2 or after it.");
    expect(await stuck).toBe("The block ran for more than 3 seconds and was stopped.");
  }, 30_000);

  it("stops a Design from growing without end", async () => {
    expect(await refused(`for (;;) Insert("canvas", { type: "frame", name: "x".repeat(10000) });`)).toBe("Line 1: Insert: the Design gets too big. It holds at most 4 MB.");
  });

  it("gives back what the block logged and returned, up to a limit, and a failure the block caught", async () => {
    expect((await drawn(`console.log("width", { a: 1 }); return "done";`)).said).toBe('width {"a":1}\nReturned: done');
    const { said } = await drawn(`console.log("x".repeat(30000)); for (let n = 0; n < 5000; n++) console.log("line " + n);`);
    expect(said.length).toBeLessThan(20_100);
    expect(said).toMatch(/\(cut off after 20000 characters\)$/);
    expect((await drawn(`try { Delete("nope"); } catch {}`)).said).toMatch(/^A command failed and the block went on: Delete: there is no node/);
  });
});
