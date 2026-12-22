import type { CanvasKit } from "canvaskit-wasm";
import canvaskitWasm from "canvaskit-wasm/bin/canvaskit.wasm?url";
import type { Design } from "../../../../../packages/shared/design/design";
import { FONT_FILES } from "../../../../../packages/shared/design-drawing/fonts";
import type { Texts } from "../../../../../packages/shared/design-drawing/text";
import type { Tuning } from "./renderer-frames";

export interface DesignView { x: number; y: number; zoom: number }

export interface DesignBox { x: number; y: number; w: number; h: number }

/** A Design is never changed in place: a changed one comes as another object. */
export interface DesignRenderer {
  /** Where each Screen is on the Canvas, after layout. */
  screens(design: Design): Map<string, DesignBox>;
  /** `view` is the Canvas point at the top left corner, and CSS pixels per Canvas pixel. */
  draw(design: Design, view: DesignView): void;
  close(): void;
}

const NODE_MODULES = "../../../../../node_modules/";
const FONT_URLS = import.meta.glob<string>([
  "../../../../../node_modules/inter-ui/variable/InterVariable.woff2",
  "../../../../../node_modules/@fontsource-variable/{geist,geist-mono}/files/*-wght-normal.woff2",
  "../../../../../node_modules/twemoji-colr-font/twemoji.woff2",
], { eager: true, query: "?url", import: "default", exhaustive: true });

interface Engine extends Pick<typeof import("./renderer-frames"), "openFrames" | "TUNING"> { CK: CanvasKit; texts: Texts }

async function bytesOf(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function loadEngine(): Promise<Engine> {
  const [CK, { createTexts }, { openFrames, TUNING }, fonts] = await Promise.all([
    import("canvaskit-wasm").then(({ default: start }) => start({ locateFile: () => canvaskitWasm })),
    import("../../../../../packages/shared/design-drawing/text"),
    import("./renderer-frames"),
    Promise.all(FONT_FILES.map(async (file) => [file, await bytesOf(FONT_URLS[NODE_MODULES + file]!)] as const)),
    import("taffy-layout/wasm").then(({ default: start }) => start()),
  ]);
  return { CK, texts: createTexts(CK, new Map(fonts)), openFrames, TUNING };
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

export const openRenderer = (canvas: HTMLCanvasElement): Promise<DesignRenderer> => openTunedRenderer(canvas, {});

export async function openTunedRenderer(canvas: HTMLCanvasElement, tuning: Partial<Tuning>): Promise<DesignRenderer> {
  const { CK, texts, openFrames, TUNING } = await borrowEngine().catch((error: unknown) => {
    returnEngine();
    throw error;
  });
  const frames = openFrames(CK, texts, canvas, { ...TUNING, ...tuning });
  return {
    ...frames,
    close() {
      frames.close();
      returnEngine();
    },
  };
}
