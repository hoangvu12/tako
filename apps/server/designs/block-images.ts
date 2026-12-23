import { imageOfLayer, layerOf } from "../../../packages/shared/design-drawing/files.ts";
import { isKept, isKeptImage } from "./kept-files.ts";
import type { Changes } from "./shorthands.ts";

export interface BlockImages {
  folder: string;
  copies: Readonly<Record<string, string>>;
  uncopied: Set<string>;
}

function copyOf(address: string, { folder, copies, uncopied }: BlockImages): string | null {
  if (isKeptImage(address)) return isKept(folder, address) ? address : null;
  if (!copies[address]) uncopied.add(address);
  return copies[address] ?? address;
}

export function withCopies(changes: Changes, images: BlockImages): Changes | null {
  const { src, backgroundImage } = changes;
  const copy = src ? copyOf(String(src), images) : null, layer = backgroundImage ? copyOf(imageOfLayer(String(backgroundImage)), images) : null;
  if ((src && !copy) || (backgroundImage && !layer)) return null;
  return { ...changes, ...(copy ? { src: copy } : {}), ...(layer ? { backgroundImage: layerOf(layer) } : {}) };
}
