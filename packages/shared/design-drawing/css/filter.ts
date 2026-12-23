import { callIn, pixelsIn } from "./lengths.ts";

export function blurIn(text: string): number | null {
  const call = callIn(text);
  const pixels = call?.name === "blur" && call.args.length === 1 ? pixelsIn(call.args[0]!) : null;
  return pixels !== null && pixels >= 0 ? pixels : null;
}
