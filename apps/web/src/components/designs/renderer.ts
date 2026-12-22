import type { CanvasKit } from "canvaskit-wasm";
import canvaskitWasm from "canvaskit-wasm/bin/canvaskit.wasm?url";
import type { Design } from "../../../../../packages/shared/design/design";
import { plainDesign } from "../../../../../packages/shared/design/plain";
import { designFilePath } from "../../../../../packages/shared/design/routes";
import { INTER, isBundled } from "../../../../../packages/shared/design-drawing/fonts";
import type { partsOf, SeenPart } from "../../../../../packages/shared/design-drawing/parts";
import type { Texts } from "../../../../../packages/shared/design-drawing/text";
import { bringFiles } from "./renderer-files";
import type { Tuning } from "./renderer-frames";

export interface DesignView { x: number; y: number; zoom: number }

export interface DesignBox { x: number; y: number; w: number; h: number }

/** A Design is never changed in place: a changed one comes as another object. Its images and fonts come by themselves. */
export interface DesignRenderer {
  /** Where each Screen is on the Canvas, after layout. */
  screens(design: Design): Map<string, DesignBox>;
  /** `view` is the Canvas point at the top left corner, and CSS pixels per Canvas pixel. */
  draw(design: Design, view: DesignView): void;
  parts(design: Design, screen: string): SeenPart;
  close(): void;
}

export interface RendererOptions {
  /** A font that came late changed the box of a Screen: `screens` gives the new ones. */
  onBoxesChanged?(): void;
}

const NODE_MODULES = "../../../../../node_modules/";
const FONT_URLS = import.meta.glob<string>([
  "../../../../../node_modules/inter-ui/variable/{InterVariable,InterVariable-Italic}.woff2",
  "../../../../../node_modules/@fontsource-variable/{geist,geist-mono}/files/*-wght-{normal,italic}.woff2",
  "../../../../../node_modules/twemoji-colr-font/twemoji.woff2",
  "../../../../../node_modules/@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff2",
  "../../../../../node_modules/@fontsource/noto-sans-symbols-2/files/noto-sans-symbols-2-symbols-400-normal.woff2",
  "../../../../../node_modules/@fontsource-variable/noto-sans-symbols/files/noto-sans-symbols-symbols-wght-normal.woff2",
], { eager: true, query: "?url", import: "default", exhaustive: true });

interface Engine extends Pick<typeof import("./renderer-frames"), "openFrames" | "TUNING"> { CK: CanvasKit; texts: Texts; partsOf: typeof partsOf }

async function bytesOf(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const readFile = (botId: string, file: string) => bytesOf(isBundled(file) ? FONT_URLS[NODE_MODULES + file]! : designFilePath(botId, file));

async function loadEngine(): Promise<Engine> {
  const [CK, { createTexts }, { createFiles }, { openFrames, TUNING }, { partsOf }, inter] = await Promise.all([
    import("canvaskit-wasm").then(({ default: start }) => start({ locateFile: () => canvaskitWasm })),
    import("../../../../../packages/shared/design-drawing/text"),
    import("../../../../../packages/shared/design-drawing/files"),
    import("./renderer-frames"),
    import("../../../../../packages/shared/design-drawing/parts"),
    bytesOf(FONT_URLS[NODE_MODULES + INTER]!),
    import("taffy-layout/wasm").then(({ default: start }) => start()),
  ]);
  const files = createFiles(CK);
  files.add(INTER, inter);
  return { CK, texts: createTexts(CK, files), openFrames, TUNING, partsOf };
}

let engine: Promise<Engine> | undefined;
let users = 0;

function borrowEngine(): Promise<Engine> {
  users += 1;
  engine ??= loadEngine();
  return engine;
}

function returnEngine(): void {
  users -= 1;
  if (users) return;
  engine?.then(({ texts }) => texts.close(), () => undefined);
  engine = undefined;
}

export const openRenderer = (canvas: HTMLCanvasElement, options?: RendererOptions): Promise<DesignRenderer> => openTunedRenderer(canvas, {}, options);

export async function openTunedRenderer(canvas: HTMLCanvasElement, tuning: Partial<Tuning>, { onBoxesChanged }: RendererOptions = {}): Promise<DesignRenderer> {
  const { CK, texts, openFrames, TUNING, partsOf } = await borrowEngine().catch((error: unknown) => {
    returnEngine();
    throw error;
  });
  const frames = openFrames(CK, texts, canvas, { ...TUNING, ...tuning }, onBoxesChanged);
  const files = bringFiles(texts.files, readFile, frames.drawAgainWith);
  return {
    screens(design) {
      const plain = plainDesign(design);
      files.bringFor(plain);
      return frames.screens(plain);
    },
    draw(design, view) {
      const plain = plainDesign(design);
      files.bringFor(plain);
      frames.draw(plain, view);
    },
    parts: (design, screen) => partsOf(CK, texts, plainDesign(design), screen),
    close() {
      files.close();
      frames.close();
      returnEngine();
    },
  };
}
