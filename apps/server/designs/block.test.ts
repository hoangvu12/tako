import { describe, expect, it } from "vite-plus/test";

import type { Design } from "../../../packages/shared/design/design.ts";
import { runBlock } from "./block.ts";

const EMPTY: Design = { v: 1, id: "dsg_00000001", botId: "ada", name: "Shop", revision: 0, createdAt: 1, updatedAt: 1, screens: [], nodes: {} };
const SKY = "img_0123456789abcdef_80x60.png";
const FILES = { folder: "", copies: { "sky.jpg": SKY }, seed: 1 };

async function drawn(...blocks: string[]): Promise<{ design: Design; said: string; touched: string[]; screens: string[] }> {
  let design = EMPTY, said = "", touched: string[] = [], screens: string[] = [];
  for (const code of blocks) {
    const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 2, ...FILES });
    if (!result.ok) throw new Error(result.error);
    if (result.change) design = JSON.parse(Buffer.from(result.change.design).toString()) as Design;
    said = result.said;
    touched = result.change?.touched ?? [];
    screens = result.change?.screens.map(({ name }) => name) ?? [];
  }
  return { design, said, touched, screens };
}

async function refused(code: string): Promise<string> {
  const result = await runBlock({ design: Buffer.from(JSON.stringify(EMPTY)), code, now: 2, ...FILES });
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
    const { said, design } = await drawn(TWO_SCREENS, `${FIND}
      Insert(home.id, { type: "text", text: "First" }, 0);
      Move(footer.id, home.id, 1);
      Move(cart.id, "canvas", 0);
      return Get(home.id).children.map((node) => node.text ?? node.name);`);
    expect(said).toBe('Returned: ["First","Open until nine","Header"]');
    expect(design.screens.map((id) => design.nodes[id]!.name)).toEqual(["Cart", "Home"]);
  });

  it("lists the Screens row by row and from the left, however they were added", async () => {
    const at = (name: string, left: number | string, top: number, more = "") => `Insert("canvas", { type: "frame", name: "${name}", left: ${left}, top: ${top}, width: 390, ${more} });`;
    const { said, design, screens } = await drawn(`SetVariables({ "--far": 980 });
      ${at("Fifth", 490, 950, "height: 844")} ${at("Third", '"var(--far)"', 0, "height: 844")} ${at("Fourth", -100, 800)}
      ${at("Second", 490, 60)} ${at("First", 0, 0, "height: 700")}
      return Get().map((screen) => screen.name);`);
    expect(said).toBe('Returned: ["First","Second","Third","Fourth","Fifth"]');
    expect(screens).toEqual(["First", "Second", "Third", "Fourth", "Fifth"]);
    expect(design.screens.map((id) => design.nodes[id]!.name)).toEqual(["Fifth", "Third", "Fourth", "Second", "First"]);
  });

  it.each([
    [{ width: "390px", height: "2rem", gap: "8px 8px", padding: "8px 16px 8px 16px" }, { width: 390, height: 32, gap: 8, padding: "8px 16px" }],
    [{ flex: 1 }, { flexGrow: 1, flexShrink: 1, flexBasis: "0%" }],
    [{ flex: "0 0 240px" }, { flexGrow: 0, flexShrink: 0, flexBasis: 240 }],
    [{ padding: 8, paddingBottom: 20, marginTop: -4 }, { padding: "8px 8px 20px", margin: "-4px 0px 0px" }],
    [{ position: "absolute", inset: "auto 0 0" }, { position: "absolute", top: "auto", right: 0, bottom: 0, left: 0 }],
    [{ border: "solid 1px red", borderTop: "none" }, { borderRight: "1px solid #ff0000", borderBottom: "1px solid #ff0000", borderLeft: "1px solid #ff0000" }],
    [{ borderTopLeftRadius: 8, borderTopRightRadius: "50%" }, { borderRadius: "8px 50% 0px 0px" }],
    [{ background: "linear-gradient(to right, rgba(0, 0, 0, .5), transparent)", backgroundColor: "white" }, { background: "linear-gradient(90deg, #00000080, #00000000), #ffffff" }],
    [{ boxShadow: "rgb(0 0 0 / 10%) 0 10px 15px -3px, inset 0 1px #fff" }, { boxShadow: "0px 10px 15px -3px #0000001a, inset 0px 1px 0px #ffffff" }],
    [{ background: "oklch(0.637 0.237 25.331)", borderTop: "1px solid oklab(62.8% 0.2249 0.1258 / 50%)" }, { background: "#fb2c36", borderTop: "1px solid #ff000080" }],
    [{ background: "lab(54.29 80.81 69.89)", borderTop: "1px solid lch(54.29 106.84 40.85deg)" }, { background: "#ff0000", borderTop: "1px solid #ff0000" }],
    [{ background: "color(srgb 0.2 0.4 0.6 / 0.5)", borderTop: "1px solid hsla(210, 50%, 40%, .5)" }, { background: "#33669980", borderTop: "1px solid #33669980" }],
    [{ type: "text", text: "Hi", fontFamily: "'Inter Variable', Georgia, serif" }, { text: "Hi", fontFamily: "Inter" }],
    [{ transform: "translateX(-50%) rotate(.5turn) scale(1.1)" }, { transform: "translate(-50%, 0px) rotate(180deg) scale(1.1, 1.1)" }],
    [{ display: "grid", placeItems: "start center", gridTemplateColumns: "repeat(2, minmax(0, 1fr)) 80px" }, { display: "grid", alignItems: "flex-start", justifyItems: "center", gridTemplateColumns: "repeat(2, minmax(0px, 1fr)) 80px" }],
    [{ maxWidth: "none", border: 0, boxShadow: "none", filter: "none", transform: "none", background: "none" }, {}],
    [{ type: "text", text: "Hi", fontWeight: "bold", letterSpacing: "-0.02em", lineHeight: "140%", textAlign: "start" }, { text: "Hi", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.4, textAlign: "left" }],
    [{ backgroundImage: "url(sky.jpg)", backgroundPosition: "top", backgroundSize: "40px" }, { backgroundImage: `url("${SKY}")`, backgroundPosition: "50% 0%", backgroundSize: "40px auto" }],
    [{ backgroundImage: "url('sky.jpg')", background: "linear-gradient(red, blue)" }, { backgroundImage: `url("${SKY}")`, background: "linear-gradient(180deg, #ff0000, #0000ff)" }],
    [{ backgroundColor: "white", backgroundImage: "linear-gradient(red, blue)" }, { background: "linear-gradient(180deg, #ff0000, #0000ff), #ffffff" }],
    [{ type: "image", src: "sky.jpg", objectPosition: "right 10px", border: "1px solid red", borderTopLeftRadius: 8, flex: 1 }, { src: SKY, objectPosition: "100% 10px", border: "1px solid #ff0000", borderRadius: "8px 0px 0px", flexGrow: 1, flexShrink: 1, flexBasis: "0%" }],
    [{ type: "path", d: "M5.5.5a1 1 0 011-1zm-1e1 2", viewBox: "0,0 10,10", fill: "none", stroke: "red", opacity: 0.5 }, { d: "M 5.5 0.5 a 1 1 0 0 1 1 -1 z m -10 2", viewBox: "0 0 10 10", fill: "none", stroke: "#ff0000", opacity: 0.5 }],
    [{ type: "text", text: "Hi", lineHeight: "24px", textShadow: "0 1px 2px rgba(0,0,0,.4)" }, { text: "Hi", lineHeight: "24px", textShadow: "0px 1px 2px #00000066" }],
  ])("keeps %j in one form", async (written, kept) => {
    const { design } = await drawn(`Insert("canvas", { type: "frame", children: [${JSON.stringify({ type: "frame", ...written })}] });`);
    const { id: _id, type: _type, children: _children, ...values } = design.nodes[design.nodes[design.screens[0]!]!.children![0]!]!;
    expect(values).toEqual(kept);
  });

  it("changes one side of what is there, and takes a shorthand away again", async () => {
    const { said } = await drawn(`
      const id = Insert("canvas", { type: "frame", padding: 8, border: "1px solid black", background: "linear-gradient(red, blue)" });
      Update(id, { paddingLeft: 24, borderBottom: null, backgroundColor: "white" });
      const { padding, border, borderTop, borderBottom, background } = Get(id);
      Update(id, { padding: null, border: null, backgroundImage: null });
      return [padding, border ?? null, borderTop, borderBottom ?? null, background, Get(id)];`);
    expect(JSON.parse(said.slice("Returned: ".length))).toEqual([
      "8px 8px 8px 24px", null, "1px solid #000000", null, "linear-gradient(180deg, #ff0000, #0000ff), #ffffff", { id: "a1", type: "frame", background: "#ffffff", children: [] },
    ]);
  });

  it("takes texts in a text, and drops what an inner text can't have when one moves in", async () => {
    const { design, said } = await drawn(`
      const screen = Insert("canvas", { type: "frame", children: [
        { type: "text", name: "Price", fontSize: 20, children: [{ type: "text", text: "49 ", fontWeight: 700 }, { type: "text", text: "euros" }] },
        { type: "text", text: " a month", width: 80, textAlign: "center", color: "gray" },
      ] });
      const [price, month] = Get(screen).children;
      Move(month.id, price.id);
      Update(price.children[1].id, { text: "dollars" });
      Delete(price.children[0].id);
      return Get(price.id).children.map(({ id, type, ...rest }) => rest);`);
    expect(said).toBe('Returned: [{"text":"dollars"},{"text":" a month","color":"#808080"}]');
    expect(design.nodes[design.screens[0]!]!.children).toHaveLength(1);
  });

  it("keeps an icon under its set's name, whichever way it was asked for", async () => {
    const icons = ["lucide:arrow-right", "ArrowRight", "ph:house_bold", "github-logo"].map((icon) => `{ type: "icon", icon: "${icon}" }`);
    const { said } = await drawn(`const id = Insert("canvas", { type: "frame", children: [${icons.join()}] }); return Get(id).children.map(({ id, ...icon }) => icon);`);
    expect(JSON.parse(said.replace("Returned: ", ""))).toEqual(["lucide:arrow-right", "lucide:arrow-right", "phosphor:house-bold", "phosphor:github-logo"].map((icon) => ({ type: "icon", icon })));
  });

  it("draws another icon once its name is changed", async () => {
    const { design } = await drawn(`const id = Insert("canvas", { type: "frame", children: [{ type: "icon", icon: "lucide:x" }, { type: "icon", icon: "lucide:menu" }] }); Update(Get(id).children[0].id, { icon: "lucide:menu" });`);
    const [changed, menu] = Object.values(design.nodes).filter(({ type }) => type === "icon");
    expect(changed!.outline).toBe(menu!.outline);
  });

  it("puts a gradient in the place of an image, and takes an image away with nothing in its place", async () => {
    const { said } = await drawn(`
      const id = Insert("canvas", { type: "frame", background: "white", backgroundImage: "url(sky.jpg)" });
      Update(id, { backgroundImage: "linear-gradient(red, blue)" });
      const { backgroundImage, background } = Get(id);
      Update(id, { backgroundImage: "url(sky.jpg)" });
      Update(id, { backgroundImage: null });
      return [backgroundImage ?? null, background, Get(id)];`);
    expect(JSON.parse(said.slice("Returned: ".length))).toEqual([null, "linear-gradient(180deg, #ff0000, #0000ff), #ffffff", { id: "a1", type: "frame", background: "#ffffff", children: [] }]);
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

describe("refusals", () => {
  it.each([
    ["a misspelled property", `{ type: "text", text: "Hi", fontWieght: 700 }`, `text "Hi" (children[0] of frame "Home") has "fontWieght", which isn't supported. Did you mean "fontWeight"?\nA text takes position, `],
    ["a word that isn't one of the values", `{ type: "frame", name: "Row", alignItems: "centre" }`, `frame "Row" (children[0] of frame "Home") has alignItems: "centre". It takes "stretch", "flex-start", "center" or "flex-end". Did you mean "center"?`],
    ["a negative size", `{ type: "frame", width: -4 }`, `has width: -4. It takes a number of pixels, a percentage such as "50%", or "auto".`],
    ["a number that isn't one", `{ type: "frame", gap: 0 / 0 }`, `has gap: "NaN". It takes a number of pixels, or two for rows and columns`],
    ["five lengths", `{ type: "frame", padding: "1 2 3 4 5" }`, `It takes one to four numbers of pixels or percentages, such as "12px 24px".`],
    ["an unknown colour", `{ type: "text", text: "Hi", color: "brand" }`, `has color: "brand". It takes a CSS colour, such as "#1f2937".`],
    ["a font there isn't", `{ type: "text", text: "Hi", fontFamily: "Popins" }`, `It takes the name of a web font, such as "Playfair Display". Close to it: "Poppins".`],
    ["a list that starts with a font there isn't", `{ type: "text", text: "Hi", fontFamily: "Zzyzx Grotesque, Lora, serif" }`, `Close to it: "Lora"`],
    ["the letters of the device", `{ type: "text", text: "Hi", fontFamily: "system-ui, Roboto, sans-serif" }`, `Close to it: "Inter".`],
    ["a font that isn't open", `{ type: "text", text: "Hi", fontFamily: "Helvetica Neue, sans-serif" }`, `Close to it: "Arimo".`],
    ["a book in one text", `{ type: "text", text: "word ".repeat(3000) }`, `has a text of 15000 characters. It takes at most 10000: split it into several texts.`],
    ["a style object", `{ type: "frame", style: { gap: 4 } }`, `There is no style object: each property goes on the node itself.`],
    ["text looks on a frame", `{ type: "frame", color: "red" }`, `has "color", which only a text or an icon takes.`],
    ["looks of a frame on a text", `{ type: "text", text: "Hi", padding: 4 }`, `has "padding", which only a frame takes. Put the text in a frame that has it.`],
    ["a place in a row", `{ type: "frame", left: 4, top: 4 }`, `needs position: "absolute" for "left", "top".`],
    ["columns without a grid", `{ type: "frame", gridTemplateColumns: "1fr 1fr" }`, `needs display: "grid" for "gridTemplateColumns".`],
    ["a grid in a direction", `{ type: "frame", display: "grid", flexDirection: "column" }`, `has display: "grid", which has no use for "flexDirection".`],
    ["an animation", `{ type: "frame", animation: "spin 1s" }`, `has "animation", which isn't supported. Nothing moves in a Design: draw the moment to show.`],
    ["a transition", `{ type: "frame", transition: "all 1s" }`, `Nothing moves in a Design`],
    ["a media query", `{ type: "frame", "@media (min-width: 800px)": { gap: 4 } }`, `A Design has no media queries: draw a Screen for each size.`],
    ["a pseudo-class", `{ type: "frame", ":hover": { gap: 4 } }`, `A Design has no pseudo-classes: draw that state, or that part, as a node of its own.`],
    ["a filter that isn't blur", `{ type: "frame", filter: "grayscale(1)" }`, `has filter: "grayscale(1)". It takes "blur()" with a number of pixels, such as "blur(12px)".`],
    ["half a shorthand", `{ type: "frame", border: "1px solid" }`, `It takes a width, a style and a colour, such as "1px solid #e5e7eb".`],
    ["pixels for a number of times", `{ type: "text", text: "Hi", lineHeight: 24 }`, `has lineHeight: 24. It takes a number of times the font size below 10, such as 1.4, or pixels such as "24px".`],
    ["a name every object has", `{ type: "frame", margin: "constructor" }`, `has margin: "constructor". It takes`],
    ["a frame in a text", `{ type: "text", children: [{ type: "frame", name: "Icon" }] }`, `frame "Icon" (children[0] of a text without a name) can't go in a text: only texts can.`],
    ["a size on an inner text", `{ type: "text", children: [{ type: "text", text: "Hi", width: 40 }] }`, `has "width", which only the text around it takes.`],
    ["a book in the parts of one text", `{ type: "text", children: [{ type: "text", text: "x".repeat(6000) }, { type: "text", text: "x".repeat(6000) }] }`, `has a text of 12000 characters. It takes at most 10000`],
    ["a frame's text", `{ type: "frame", text: "Buy" }`, `Put it in a text node among its children.`],
    ["a text without words", `{ type: "text" }`, `has no text.`],
    ["a text with words and parts", `{ type: "text", text: "Hi", children: [] }`, `has a text and children. Put all its words in the children, each a text.`],
    ["a child that is no node", `"Buy"`, `children[0] of frame "Home" is "Buy", not a node`],
    ["an unknown type", `{ type: "button" }`, `has type: "button". It takes "frame", "text", "image", "icon", "path" or "part".`],
    ["an icon there isn't", `{ type: "icon", icon: "lucide:shoping-bag" }`, `Close to it: "lucide:shopping-bag"`],
    ["an icon without a name", `{ type: "icon" }`, `an icon without a name (children[0] of frame "Home") has no icon. It needs one.`],
    ["an image that holds a text", `{ type: "image", src: "sky.jpg", children: [{ type: "text", text: "Hi" }] }`, `has children. Only a frame and a text hold other nodes.`],
    ["looks of a frame on an icon", `{ type: "icon", icon: "lucide:x", background: "red" }`, `has "background", which only a frame takes. Put the icon in a frame that has it.`],
    ["a path that breaks off", `{ type: "path", d: "M0 0 L", viewBox: "0 0 1 1" }`, `has d: "M0 0 L". It takes an SVG path`],
    ["an image in background", `{ type: "frame", background: "url(sky.jpg)" }`, `An image goes in backgroundImage.`],
    ["a gradient over an image", `{ type: "frame", backgroundImage: "linear-gradient(red, blue), url(sky.jpg)" }`, `For a gradient over an image, lay a frame with the gradient on it.`],
    ["an image the server never had", `{ type: "image", src: "img_0123456789abcdef_8x8.png" }`, `The server has no image with that name.`],
    ["an id of its own", `{ type: "frame", id: "header" }`, `The server gives each node its id`],
  ])("%s", async (_what, node, error) => {
    const said = await refused(`Insert("canvas", { type: "frame", name: "Before" });\nInsert("canvas", { type: "frame", name: "Home", children: [\n  ${node}] });`);
    expect(said).toContain(error);
    expect(said).toMatch(/^Line 2: Insert: /);
  });

  it.each([
    ["a text on the Canvas", `Insert("canvas", { type: "text", text: "Hi" });`, `can't lie on the Canvas`],
    ["an icon that moves to the Canvas", `const id = Insert("canvas", { type: "frame", children: [{ type: "icon", icon: "lucide:x" }] }); Move(Get(id).children[0].id, "canvas");`, `can't lie on the Canvas`],
    ["an image without its image", `const id = Insert("canvas", { type: "frame", children: [{ type: "image", src: "sky.jpg" }] }); Update(Get(id).children[0].id, { src: null });`, `needs its src. Delete the node to remove it.`],
    ["a Screen that is nowhere on the Canvas", `Insert("canvas", { type: "frame", left: "50%" });`, `has left: "50%". It takes pixels on a Screen`],
    ["a share on a Screen", `Insert("canvas", { type: "frame", width: "100%", paddingTop: "5%" });`, `has width: "100%". It takes pixels on a Screen, which lies in nothing it could take a share of.\na frame without a name has paddingTop: "5%".`],
    ["a Screen in a row", `Insert("canvas", { type: "frame", margin: 4 });`, `has "margin", which only a frame inside a Screen, a text, an image, an icon or a path takes.`],
    ["a frame that moves into a text", `const id = Insert("canvas", { type: "frame", children: [{ type: "text", children: [{ type: "text", text: "Hi" }] }, { type: "frame" }] }); const [text, frame] = Get(id).children; Move(frame.id, text.id);`, `can't go in a text: only texts can.`],
    ["a move that makes one text too long", `const id = Insert("canvas", { type: "frame", children: [{ type: "text", name: "Story", children: [{ type: "text", text: "x".repeat(6000) }] }, { type: "text", text: "x".repeat(6000) }] }); const [story, more] = Get(id).children; Move(more.id, story.id);`, `text "Story" (a2) has a text of 12000 characters.`],
    ["words for a text made of texts", `const id = Insert("canvas", { type: "frame", children: [{ type: "text", children: [{ type: "text", text: "Hi" }] }] }); Update(Get(id).children[0].id, { text: "Bye" });`, `says what the texts in it say. Change those.`],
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
    expect(await refused(`const home = undefined;\n\nhome.id;\n\nreturn home;`)).toBe("Line 3: TypeError: cannot read property 'id' of undefined\nThat line: home.id;");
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
    const greedy = refused(`const kept = [];\nfor (;;) kept.push("x".repeat(2 ** 20) + kept.length);`);
    const stuck = refused(`[].indexOf.call({ length: 2 ** 53 - 1 }, 1);`);
    await drawn(TWO_SCREENS);
    expect(over).toBe(false);
    expect(await endless).toMatch(/^The block ran for more than 3 seconds and was stopped, at line \d or after it\.$/);
    expect(await greedy).toBe("The block used more than 64 MB of memory and was stopped, at line 2 or after it.");
    expect(await stuck).toBe("The block ran for more than 3 seconds and was stopped.");
  }, 30_000);

  it("stops a Design from growing without end", async () => {
    expect(await refused(`for (;;) Insert("canvas", { type: "frame", name: "x".repeat(10000) });`)).toMatch(/^Line 1: Insert: the Design gets too big. It holds at most 4 MB./);
  });

  it("gives back what the block logged and returned, up to a limit, and a failure the block caught", async () => {
    expect((await drawn(`console.log("width", { a: 1 }); return "done";`)).said).toBe('width {"a":1}\nReturned: done');
    const { said } = await drawn(`console.log("x".repeat(30000)); for (let n = 0; n < 5000; n++) console.log("line " + n);`);
    expect(said.length).toBeLessThan(20_100);
    expect(said).toMatch(/\(cut off after 20000 characters\)$/);
    expect((await drawn(`try { Delete("nope"); } catch {}`)).said).toMatch(/^A command failed and the block went on: Delete: there is no node/);
  });
});
