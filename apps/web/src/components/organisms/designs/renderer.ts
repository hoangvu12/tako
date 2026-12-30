import type { CanvasKit } from "canvaskit-wasm";
import canvaskitWasm from "canvaskit-wasm/bin/canvaskit.wasm?url";
import type { Design } from "../../../../../../packages/shared/design/design";
import { plainDesign } from "../../../../../../packages/shared/design/plain";
import { designFilePath } from "../../../../../../packages/shared/design/routes";
import { INTER, isBundled } from "../../../../../../packages/shared/design-drawing/fonts";
import type { partsOf, SeenPart } from "../../../../../../packages/shared/design-drawing/parts";
import type { Texts } from "../../../../../../packages/shared/design-drawing/text";
import { bringFiles, type SizedImage } from "./renderer-files";
import type { Tuning } from "./renderer-frames";
import type { HeldImages, ImageSizer } from "./renderer-images";
import type { createLayouts } from "./renderer-layouts";
import { loadWhenServed } from "@/lib/stale-chunks";

export interface DesignView { x: number; y: number; zoom: number }

export interface DesignBox { x: number; y: number; w: number; h: number }

export interface DesignRenderer {
  screens(design: Design): Map<string, DesignBox>;
  draw(design: Design, view: DesignView): void;
  parts(design: Design, screen: string): SeenPart;
  close(): void;
}

export interface RendererOptions {
  onScreenBoxesChanged?(): void;
}

const NODE_MODULES = "../../../../../../node_modules/";
const FONT_URLS = import.meta.glob<string>([
  "../../../../../../node_modules/inter-ui/variable/{InterVariable,InterVariable-Italic}.woff2",
  "../../../../../../node_modules/@fontsource-variable/{geist,geist-mono}/files/*-wght-{normal,italic}.woff2",
  "../../../../../../node_modules/twemoji-colr-font/twemoji.woff2",
  "../../../../../../node_modules/@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff2",
  "../../../../../../node_modules/@fontsource/noto-sans-symbols-2/files/noto-sans-symbols-2-symbols-400-normal.woff2",
  "../../../../../../node_modules/@fontsource-variable/noto-sans-symbols/files/noto-sans-symbols-symbols-wght-normal.woff2",
], { eager: true, query: "?url", import: "default", exhaustive: true });

type FileContent = Uint8Array | SizedImage;

interface Engine extends Pick<typeof import("./renderer-frames"), "openFrames" | "TUNING"> {
  CK: CanvasKit;
  texts: Texts;
  layouts: ReturnType<typeof createLayouts>;
  partsOf: typeof partsOf;
  held: HeldImages;
  imagesOfRenderers: Set<ReadonlySet<string>>;
  read(botId: string, file: string, pixelWidth: number): Promise<FileContent>;
  close(): void;
}

async function answerOf(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

const bytesOf = async (url: string) => new Uint8Array(await (await answerOf(url)).arrayBuffer());

function createReader({ size }: ImageSizer, widthToHold: (pixelWidth: number) => number): Engine["read"] {
  const reading = new Map<string, Promise<FileContent>>();
  async function read(botId: string, file: string, pixelWidth: number): Promise<FileContent> {
    if (isBundled(file)) return bytesOf(FONT_URLS[NODE_MODULES + file]!);
    const url = designFilePath(botId, file);
    return file.endsWith(".woff2") ? bytesOf(url) : size({ file: await (await answerOf(url)).blob(), pixelWidth });
  }
  return (botId, file, pixelWidth) => {
    const step = widthToHold(pixelWidth), name = `${botId}/${file}/${step}`;
    const content = reading.get(name) ?? read(botId, file, step).finally(() => reading.delete(name));
    reading.set(name, content);
    return content;
  };
}

async function loadEngine(): Promise<Engine> {
  const [CK, { createTexts }, { createFiles }, { openFrames, TUNING }, { createHeldFiles, createImageSizer, widthToHold }, { createLayouts }, { partsOf }, inter] = await Promise.all([
    import("canvaskit-wasm").then(({ default: start }) => start({ locateFile: () => canvaskitWasm })),
    import("../../../../../../packages/shared/design-drawing/text"),
    import("../../../../../../packages/shared/design-drawing/files"),
    import("./renderer-frames"),
    import("./renderer-images"),
    import("./renderer-layouts"),
    import("../../../../../../packages/shared/design-drawing/parts"),
    bytesOf(FONT_URLS[NODE_MODULES + INTER]!),
    import("taffy-layout/wasm").then(({ default: start }) => start()),
  ]);
  const files = createFiles(CK);
  files.add(INTER, inter);
  const texts = createTexts(CK, files), layouts = createLayouts(texts), held = createHeldFiles(CK, files, layouts.forget), sizer = createImageSizer();
  return {
    CK, texts, layouts, held, openFrames, TUNING, partsOf, imagesOfRenderers: new Set(),
    read: createReader(sizer, widthToHold),
    close() {
      sizer.close();
      held.close();
      texts.close();
    },
  };
}

let engine: Promise<Engine> | undefined;
let users = 0;

function borrowEngine(): Promise<Engine> {
  users += 1;
  engine ??= loadWhenServed(loadEngine);
  return engine;
}

function returnEngine(): void {
  users -= 1;
  if (users) return;
  engine?.then(({ close }) => close(), () => undefined);
  engine = undefined;
}

export const openRenderer = (canvas: HTMLCanvasElement, options?: RendererOptions): Promise<DesignRenderer> => openTunedRenderer(canvas, {}, options);

export async function openTunedRenderer(canvas: HTMLCanvasElement, tuning: Partial<Tuning>, { onScreenBoxesChanged }: RendererOptions = {}): Promise<DesignRenderer> {
  const { CK, texts, layouts, openFrames, TUNING, partsOf, held, read, imagesOfRenderers } = await borrowEngine().catch((error: unknown) => {
    returnEngine();
    throw error;
  });
  const images = new Set<string>();
  imagesOfRenderers.add(images);
  const imageOf: HeldImages["image"] = (file, pixelWidth) => {
    images.add(file);
    return held.image(file, pixelWidth);
  };
  const files = bringFiles(held, read, (arrived) => frames.drawAgainWith(arrived));
  const frames = openFrames(CK, texts, canvas, { ...TUNING, ...tuning }, { placeNodes: layouts.of, imageOf, onImages: files.bringImages, onScreenBoxesChanged });
  return {
    screens(design) {
      const plain = plainDesign(design);
      files.bringFonts(plain);
      return frames.screens(plain);
    },
    draw(design, view) {
      const plain = plainDesign(design);
      files.bringFonts(plain);
      frames.draw(plain, view);
    },
    parts(design, screen) {
      const placed = layouts.of(plainDesign(design), screen);
      texts.freeParagraphs();
      return partsOf(CK, placed);
    },
    close() {
      files.close();
      frames.close();
      imagesOfRenderers.delete(images);
      held.keepOnly(new Set([...imagesOfRenderers].flatMap((used) => [...used])));
      returnEngine();
    },
  };
}
