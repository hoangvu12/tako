import type { CanvasKit, Image, TypefaceFontProvider } from "canvaskit-wasm";
import type { DesignNode } from "../design/design.ts";
import { fontFiles } from "./fonts.ts";
import type { DesignValues } from "./values.ts";

const LAYER = /^url\("(.+)"\)$/s;
export const layerOf = (file: string): string => `url("${file}")`;
export const imageOfLayer = (layer: string): string => LAYER.exec(layer)![1]!;

export const fontsOf = (node: DesignNode): string[] => (node.type === "text" ? fontFiles(node.fonts) : []);

export function filesOf(node: DesignNode): string[] {
  const { src, backgroundImage } = node as DesignValues;
  return [...fontsOf(node), ...(src ? [src] : []), ...(backgroundImage ? [imageOfLayer(backgroundImage)] : [])];
}

export interface DrawingFiles {
  fonts: TypefaceFontProvider;
  /** `width`: how wide the image has to be to look sharp where it is drawn, before the canvas scales it. */
  image(file: string, width: number): Image | undefined;
  has(file: string): boolean;
  add(file: string, bytes: Uint8Array): void;
  hold(file: string, image: Image | null): void;
  dropImagesExcept(files: ReadonlySet<string>): void;
  close(): void;
}

export function createFiles(CK: CanvasKit): DrawingFiles {
  const fonts = CK.TypefaceFontProvider.Make();
  const registered = new Set<string>();
  const images = new Map<string, Image>();

  function drop(file: string, image: Image): void {
    image.delete();
    images.delete(file);
  }

  function hold(file: string, image: Image | null): void {
    if (!image) throw new Error(`${file} can't be drawn.`);
    images.get(file)?.delete();
    images.set(file, image);
  }

  return {
    fonts,
    image: (file) => images.get(file),
    has: (file) => registered.has(file) || images.has(file),
    add(file, bytes) {
      if (!file.endsWith(".woff2")) return hold(file, CK.MakeImageFromEncoded(bytes));
      fonts.registerFont(bytes, file);
      registered.add(file);
    },
    hold,
    dropImagesExcept(files) {
      for (const [file, image] of images) if (!files.has(file)) drop(file, image);
    },
    close() {
      for (const [file, image] of images) drop(file, image);
      fonts.delete();
    },
  };
}
