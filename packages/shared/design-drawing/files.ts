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
  dropImagesExcept(files: ReadonlySet<string>): void;
  close(): void;
}

/** CanvasKit unpacks an image without multiplying its colors by their opacity, and its see-through edges turn grey as it shrinks. */
function multipliedByOpacity(CK: CanvasKit, image: Image): Image | null {
  const own = image.getImageInfo();
  if (own.alphaType !== CK.AlphaType.Unpremul) return image;
  const info = { width: own.width, height: own.height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Premul, colorSpace: CK.ColorSpace.SRGB };
  const pixels = image.readPixels(0, 0, info) as Uint8Array;
  image.delete();
  return CK.MakeImage(info, pixels, 4 * info.width);
}

export function createFiles(CK: CanvasKit): DrawingFiles {
  const fonts = CK.TypefaceFontProvider.Make();
  const registered = new Set<string>();
  const images = new Map<string, Image>();

  function drop(file: string, image: Image): void {
    image.delete();
    images.delete(file);
  }

  return {
    fonts,
    image: (file) => images.get(file),
    has: (file) => registered.has(file) || images.has(file),
    add(file, bytes) {
      if (file.endsWith(".woff2")) {
        fonts.registerFont(bytes, file);
        registered.add(file);
        return;
      }
      const unpacked = CK.MakeImageFromEncoded(bytes), image = unpacked && multipliedByOpacity(CK, unpacked);
      if (!image) throw new Error(`${file} can't be drawn.`);
      images.set(file, image);
    },
    dropImagesExcept(files) {
      for (const [file, image] of images) if (!files.has(file)) drop(file, image);
    },
    close() {
      for (const [file, image] of images) drop(file, image);
      fonts.delete();
    },
  };
}
