import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { Design, DesignNode } from "../../../packages/shared/design/design.ts";
import { BUNDLED_FONTS } from "../../../packages/shared/design-drawing/fonts.ts";
import { decodePng, encodePng } from "../../../scripts/testing/png.ts";
import { createBlockMedia, IMAGE_BYTES, readChatFile, type BlockMediaDeps } from "./block-media.ts";
import { DesignCards } from "./cards.ts";
import type { DesignJob } from "./jobs.ts";
import { KeptFiles } from "./kept-files.ts";
import { imageLook, pictureOf as drawPicture } from "./picture.ts";
import { DesignStore } from "./store.ts";
import { createTidying } from "./tidy.ts";
import { createDesignWriter, type DrawResult } from "./writer.ts";

type Answer = { status?: number; body: Buffer | string; after?: Promise<unknown> };

const RED = [255, 0, 0], BLUE = [0, 0, 255];
const image = (...[width, height, color]: [number, number, number[]]) => encodePng(width, height, () => color as [number, number, number]);
const fontFile = readFileSync(join(import.meta.dirname, "../../../node_modules", BUNDLED_FONTS.symbols!));
const HUGE_GIF = Buffer.from("474946383961102710278000000000ffffff2c000000001027102700000202440100003b", "hex");

let web: Server, link: string;
let answers: Record<string, Answer>, asked: string[];
let dir: string, folder: string;
let store: DesignStore, files: KeptFiles;

beforeEach(async () => {
  answers = {};
  asked = [];
  web = createServer(async (req, res) => {
    const path = decodeURIComponent(req.url!), answer = answers[path];
    asked.push(path);
    await answer?.after;
    res.writeHead(answer?.status ?? (answer ? 200 : 404)).end(answer?.body);
  });
  await new Promise<void>((ready) => { web.listen(0, "127.0.0.1", ready); });
  link = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  dir = mkdtempSync(join(tmpdir(), "designs-media-"));
  folder = join(dir, "bot-folder");
  mkdirSync(folder);
  store = new DesignStore(join(dir, "designs"));
  files = new KeptFiles(join(dir, "designs"));
});
afterEach(async () => {
  web.closeAllConnections();
  await new Promise((closed) => { web.close(closed); });
  rmSync(dir, { recursive: true, force: true });
});

const pictureOf: typeof drawPicture = (design, options) => drawPicture(design, { ...options, folder: files.folder(design.botId) });

const during = <T>(_botId: string, work: () => Promise<T>) => work();

function writerWith(deps: Partial<BlockMediaDeps> = { web: { allow: () => true }, fontsFrom: `${link}/npm/` }) {
  const jobOf = (botId: string, threadId: string): DesignJob => ({ botId, chat: threadId, askedIn: undefined, openedAt: 0, drawing: new Set(), endsAs: "done", over: () => undefined });
  const cards = new DesignCards({ store, pictureOf, jobOf, cardsOf: () => [], jobEnded: () => undefined, during, append: () => "m1", patch: () => undefined });
  return createDesignWriter({ store, cards, files, media: createBlockMedia({ files, imageLook, ...deps }), broadcast: () => undefined });
}

const CALL = { botId: "ada", threadId: "t1", active: () => true, readFile: (path: string) => readChatFile(path, { folders: async () => ({ roots: [folder], vmWorkspace: null }), openAttachment: async () => null }) };

const draw = (code: string, designId?: string, writer = writerWith()): Promise<DrawResult> =>
  writer.draw({ ...CALL, designId, name: designId ? undefined : "Shop", code });

async function drawn(code: string, designId?: string, writer?: ReturnType<typeof writerWith>): Promise<Design> {
  const result = await draw(code, designId, writer);
  if (!result.ok) throw new Error(result.error);
  return store.design("ada", result.id)!;
}

const screen = (...children: string[]) => `return Insert("canvas", { type: "frame", width: 100, height: 100, background: "#ffffff", alignItems: "flex-start", children: [${children.join()}] });`;
const only = (design: Design, type: DesignNode["type"]) => Object.values(design.nodes).find((node) => node.type === type)!;
const pixelOf = async (design: Design, x: number, y: number) =>
  decodePng((await pictureOf(design, { screens: design.screens, maxSide: 100 })).bytes).pixel(x, y);

function offerFont(path: string, slices: Record<string, string>, weights = [400], styles = ["normal"]): void {
  const at = (file: string) => `/npm/@fontsource${path}@5.9.1/${file}`;
  answers[`/npm/@fontsource${path}@5/package.json`] = { body: JSON.stringify({ version: "5.9.1" }) };
  answers[at("metadata.json")] = { body: JSON.stringify({ weights, styles }) };
  answers[at("unicode.json")] = { body: JSON.stringify(slices) };
}

const keptNames = () => readdirSync(files.folder("ada")).sort();

describe("images", () => {
  it("shows an image from a link the same after the original is gone, and asks for it once", async () => {
    answers["/photo.png"] = { body: image(40, 20, RED) };
    const design = await drawn(screen(`{ type: "image", src: "${link}/photo.png" }`));
    delete answers["/photo.png"];

    expect(await pixelOf(design, 39, 19)).toEqual(RED);
    expect(await pixelOf(design, 41, 5)).toEqual([255, 255, 255]);
    const again = await drawn(`Update(Get()[0].children[0].id, { width: 80 });`, design.id);
    expect(await pixelOf(again, 79, 39)).toEqual(RED);
    expect(asked).toEqual(["/photo.png"]);
  });

  it("takes a file from the bot's folder, and its copy again by name", async () => {
    writeFileSync(join(folder, "logo.png"), image(10, 10, BLUE));
    const design = await drawn(screen(`{ type: "frame", width: 50, height: 50, backgroundImage: "url(logo.png)" }`));
    rmSync(join(folder, "logo.png"));
    expect(await pixelOf(design, 45, 45)).toEqual(BLUE);

    const copy = /url\("(.+)"\)/.exec(String(Object.values(design.nodes).find((node) => node.backgroundImage)!.backgroundImage))![1]!;
    expect(await pixelOf(await drawn(screen(`{ type: "image", src: "${copy}" }`)), 5, 5)).toEqual(BLUE);
  });

  it("draws an SVG sharp at any size, with the SVG's own size when it has no other", async () => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10'><rect width='10' height='10' fill='#ff0000'/><rect x='10' width='10' height='10' fill='#0000ff'/></svg>`;
    const design = await drawn(screen(`{ type: "image", src: ${JSON.stringify(`data:image/svg+xml,${svg}`)} }`));
    expect([await pixelOf(design, 5, 5), await pixelOf(design, 15, 5), await pixelOf(design, 20, 5)]).toEqual([RED, BLUE, [255, 255, 255]]);
    const large = await drawn(`Update(Get()[0].children[0].id, { width: 100 });`, design.id);
    expect([await pixelOf(large, 49, 25), await pixelOf(large, 50, 25)]).toEqual([RED, BLUE]);
  });

  it.each([
    ["a web page", "/page", { body: "<!doctype html><html><svg></svg></html>" }, "it isn't a PNG, JPEG, WebP, GIF or SVG image but a web page"],
    ["a text file", "/notes.png", { body: "Buy milk" }, "it isn't a PNG, JPEG, WebP, GIF or SVG image."],
    ["half an image", "/half.png", { body: image(40, 20, RED).subarray(0, 20) }, "it is broken and can't be drawn"],
    ["a file that is too big", "/big.png", { body: Buffer.concat([image(1, 1, RED), Buffer.alloc(IMAGE_BYTES)]) }, "it is over 20 MB"],
    ["too many pixels", "/huge.gif", { body: HUGE_GIF }, "it has 100 megapixels, and 50 is the most"],
    ["an SVG that loads a file", "/leak.svg", { body: `<svg xmlns="http://www.w3.org/2000/svg"><image href="/etc/passwd"/></svg>` }, "it is an SVG that loads other files"],
    ["nothing", "/gone.png", undefined, "the link answered 404"],
  ] as const)("refuses %s, and changes nothing", async (_what, path, answer, why) => {
    const before = await drawn(screen(`{ type: "text", text: "Hi" }`));
    if (answer) answers[path] = answer;
    expect(await draw(screen(`{ type: "image", src: "${link}${path}" }`), before.id)).toEqual({ ok: false, status: 400, error: expect.stringContaining(`Nothing was changed. The image "${link}${path}" can't be used: ${why}`) });
    expect(store.design("ada", before.id)).toEqual(before);
  });

  it("never asks a private address", async () => {
    answers["/photo.png"] = { body: image(1, 1, RED) };
    for (const address of [link, link.replace("127.0.0.1", "localhost")]) {
      expect(await draw(screen(`{ type: "image", src: "${address}/photo.png" }`), undefined, writerWith({}))).toMatchObject({ ok: false, error: expect.stringContaining("only a link to a public address") });
    }
    expect(asked).toEqual([]);
  });

  it("takes no file from outside the bot's folder", async () => {
    writeFileSync(join(dir, "secret.png"), image(1, 1, RED));
    expect(await draw(screen(`{ type: "image", src: ${JSON.stringify(join(dir, "secret.png"))} }`))).toMatchObject({ ok: false, error: expect.stringContaining("only files in your working folder or attached to this chat") });
    expect(await draw(screen(`{ type: "image", src: "missing.png" }`))).toMatchObject({ ok: false, error: expect.stringContaining("there is no such file") });
  });

  it("rolls the same random numbers when a block runs again for its image, and others in the next block", async () => {
    const square = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='10'><rect width='20' height='10' fill='#ff0000' id='${Math.random()}'/></svg>";
    expect(await pixelOf(await drawn(screen(`{ type: "image", src: \`${square}\` }`)), 5, 5)).toEqual(RED);
    const rolls = [await drawn(screen(`{ type: "text", text: String(Math.random()) }`)), await drawn(screen(`{ type: "text", text: String(Math.random()) }`))];
    expect(only(rolls[0]!, "text").text).not.toBe(only(rolls[1]!, "text").text);
  });

  it("lets others draw on the same Design while an image is on its way", async () => {
    let arrive!: () => void;
    answers["/slow.png"] = { body: image(40, 20, RED), after: new Promise<void>((done) => { arrive = done; }) };
    const writer = writerWith();
    const { id } = await drawn(screen(), undefined, writer);
    const slow = draw(`Insert(Get()[0].id, { type: "image", src: "${link}/slow.png" });`, id, writer);
    await expect.poll(() => asked).toEqual(["/slow.png"]);

    expect(await draw(`Insert(Get()[0].id, { type: "text", text: "Meanwhile" });`, id, writer)).toMatchObject({ ok: true, revision: 2 });
    arrive();
    expect(await slow).toMatchObject({ ok: true, revision: 3 });
    const design = store.design("ada", id)!;
    expect(design.nodes[design.screens[0]!]!.children!.map((child) => design.nodes[child]!.type)).toEqual(["text", "image"]);
  });
});

describe("web fonts", () => {
  const fontsAsked = () => asked.filter((path) => path.endsWith(".woff2")).map((path) => path.split("/").at(-1)).sort();

  it("keeps the parts of a font that have a text's letters, and draws with them after they are gone", async () => {
    offerFont("/lobster-two", { "latin-ext": "U+100-2FF", latin: "U+0-FF", "[7]": "U+2600-26FF" }, [400, 700]);
    for (const slice of ["latin", "7"]) answers[`/npm/@fontsource/lobster-two@5.9.1/files/lobster-two-${slice}-700-normal.woff2`] = { body: fontFile };
    const design = await drawn(screen(`{ type: "text", text: "Sun ☼", fontFamily: "'lobster two', cursive", fontWeight: 600 }`));

    expect(only(design, "text").fontFamily).toBe("Lobster Two");
    expect(fontsAsked()).toEqual(["lobster-two-7-700-normal.woff2", "lobster-two-latin-700-normal.woff2"]);
    answers = {};
    const [own, inInter] = await Promise.all([design, await drawn(screen(`{ type: "text", text: "Sun ☼", fontWeight: 600 }`))].map(async (one) =>
      (await pictureOf(one, { screens: one.screens, maxSide: 100 })).bytes));
    expect(own!.equals(inInter!)).toBe(false);
    await drawn(`Update(Get()[0].children[0].id, { text: "Sunny ☀" });`, design.id);
  });

  it("leans the upright letters when a family has no italic in a weight", async () => {
    offerFont("/lobster-two", { latin: "U+0-FF", "[7]": "U+2600-26FF" }, [400, 700], ["italic", "normal"]);
    for (const slice of ["latin", "7"]) answers[`/npm/@fontsource/lobster-two@5.9.1/files/lobster-two-${slice}-700-normal.woff2`] = { body: fontFile };
    const pictures = await Promise.all(["italic", "normal"].map(async (fontStyle) => {
      const design = await drawn(screen(`{ type: "text", text: "☼", fontFamily: "Lobster Two", fontWeight: 700, fontStyle: "${fontStyle}" }`));
      return (await pictureOf(design, { screens: design.screens, maxSide: 100 })).bytes;
    }));
    expect(pictures[0]!.equals(pictures[1]!)).toBe(false);
  });

  it("finds a font by itself for letters that no font here has", async () => {
    offerFont("-variable/noto-sans-jp", { "[1]": "U+65E5", "[2]": "U+672C,U+3067", "[3]": "U+4E00", latin: "U+0-FF" });
    for (const slice of [1, 2]) answers[`/npm/@fontsource-variable/noto-sans-jp@5.9.1/files/noto-sans-jp-${slice}-wght-normal.woff2`] = { body: fontFile };
    await drawn(screen(`{ type: "text", text: "日本で 1" }`));
    expect(fontsAsked()).toEqual(["noto-sans-jp-1-wght-normal.woff2", "noto-sans-jp-2-wght-normal.woff2"]);
  });

  it("changes nothing when a font can't be copied", async () => {
    expect(await draw(screen(`{ type: "text", text: "Hi", fontFamily: "Lobster Two" }`))).toEqual({ ok: false, status: 400, error: `Nothing was changed. The font "Lobster Two" can't be used: the link answered 404.` });
    offerFont("/lobster-two", { latin: "U+0-FF" });
    answers["/npm/@fontsource/lobster-two@5.9.1/files/lobster-two-latin-400-normal.woff2"] = { body: "<html>Sorry</html>" };
    expect(await draw(screen(`{ type: "text", text: "Hi", fontFamily: "Lobster Two" }`))).toMatchObject({ ok: false, error: expect.stringContaining("the link has no font") });
    expect(store.list("ada")).toEqual([]);
  });
});

it("keeps the images and fonts of a Design that another bot copied, after the original is gone", async () => {
  answers["/photo.png"] = { body: image(40, 20, RED) };
  offerFont("/lobster-two", { latin: "U+0-FF" });
  answers["/npm/@fontsource/lobster-two@5.9.1/files/lobster-two-latin-400-normal.woff2"] = { body: fontFile };
  const original = await drawn(screen(`{ type: "image", src: "${link}/photo.png" }`, `{ type: "text", text: "Hi", fontFamily: "Lobster Two" }`));
  const look = (await pictureOf(original, { screens: original.screens, maxSide: 100 })).bytes;
  answers = {};

  const copy = await writerWith().draw({ ...CALL, botId: "bea", copyOf: original, code: `Update(Get()[0].children[1].id, { text: "Hi!" }); Update(Get()[0].children[1].id, { text: "Hi" });` });
  if (!copy.ok) throw new Error(copy.error);
  rmSync(files.folder("ada"), { recursive: true });
  const copied = store.design("bea", copy.id)!;
  expect((await pictureOf(copied, { screens: copied.screens, maxSide: 100 })).bytes.equals(look)).toBe(true);
});

it("removes copies that no Design has any more, and only those", async () => {
  const [HOUR, now] = [60 * 60, Date.now() / 1000];
  const { tidy } = createTidying({ store, files, during });
  for (const side of [1, 2, 3, 4, 7, 8, 9]) answers[`/${side}.png`] = { body: image(side, side, RED) };
  const svg = (side: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><rect width="9" height="9" fill="#ff0000"/></svg>`;
  for (const side of [5, 6]) answers[`/${side}.svg`] = { body: svg(side) };
  offerFont("/lobster-two", { latin: "U+0-FF" });
  answers["/npm/@fontsource/lobster-two@5.9.1/files/lobster-two-latin-400-normal.woff2"] = { body: fontFile };

  const shop = await drawn(screen(`{ type: "image", src: "${link}/1.png" }`, `{ type: "image", src: "${link}/2.png" }`, `{ type: "image", src: "${link}/5.svg" }`, `{ type: "text", text: "Hi", fontFamily: "Lobster Two" }`));
  const other = await drawn(screen(`{ type: "image", src: "${link}/1.png" }`, `{ type: "image", src: "${link}/3.png" }`, `{ type: "image", src: "${link}/6.svg" }`));
  await drawn(`const [home] = Get(); Delete(home.children[1].id);
    Insert("parts", { type: "frame", name: "Card", children: [{ type: "image", name: "Logo", src: "${link}/7.png" }] });
    for (const Logo of [{ src: "${link}/8.png" }, { src: "${link}/9.png", display: "none" }]) Insert(home.id, { type: "part", part: "Card", changes: { Logo } });`, shop.id);
  store.remove("ada", other.id);
  for (const name of keptNames()) utimesSync(join(files.folder("ada"), name), now, now - 2 * HOUR);
  await drawn(screen(`{ type: "image", src: "${link}/4.png" }`));
  store.remove("ada", store.list("ada").find(({ id }) => id !== shop.id)!.id);

  await tidy("ada");
  expect(keptNames().map((name) => name.replace(/_[\da-f]{16}_/, " ")).sort()).toEqual(["img 1x1.png", "img 4x4.png", "img 5x5.png", "img 5x5.svg", "img 7x7.png", "img 8x8.png", "img 9x9.png", "lobster-two.font.json", "lobster-two_5.9.1_400-normal_latin.woff2"]);
  expect(readFileSync(join(files.folder("ada"), keptNames().find((name) => name.endsWith(".svg"))!), "utf8")).toBe(svg(5));
});
