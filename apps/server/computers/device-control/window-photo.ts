import { promisify } from "node:util";
import { crc32, deflate, inflate } from "node:zlib";

import { outcome, type DesktopAnswer } from "./desktop-session.ts";

interface Size { width: number; height: number }
interface Photo extends Size { scale_factor: number }
interface ListedWindow { id: string; bounds: Size }
interface Edge { left: number; top: number }

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BYTES_PER_PIXEL = 4;
const WIDEST_EDGE_AT_100_PERCENT = 8;
const UNKNOWN_PLACES = "Not known to be window_xy: the window changed meanwhile, has an unusual frame, or is one of several of that app and wasn't named by window_id.";

/** Windows counts an invisible edge to resize a window by as part of it: left, right and below, and above too while it is
 * maximised. agent-desktop 1.4.1 measures window_xy from that edge and leaves it out of a screenshot. */
function edgeAround(photo: Photo, window: Size): Edge | null {
  const left = (window.width - photo.width) / 2;
  const top = window.height - photo.height - left;
  const isAnEdge = Number.isInteger(left) && left >= 0 && left <= WIDEST_EDGE_AT_100_PERCENT * photo.scale_factor;
  return isAnEdge && (top === 0 || top === left) ? { left, top } : null;
}

export function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, sum]);
}

function partsOf(png: Buffer): { header: Buffer; pixels: Buffer } {
  const pixels: Buffer[] = [];
  for (let at = PNG_SIGNATURE.length; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") pixels.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  return { header: Buffer.from(png.subarray(16, 29)), pixels: Buffer.concat(pixels) };
}

/** Adds the pixels without redrawing the photo: every PNG filter reads zero bytes to the left and above as it reads the
 * end of the picture (https://www.w3.org/TR/png-3/#9Filters). */
async function withEdge(png: Buffer, photo: Size, size: Size, { left, top }: Edge): Promise<Buffer> {
  const { header, pixels } = partsOf(png);
  const rows = await promisify(inflate)(pixels);
  const row = 1 + photo.width * BYTES_PER_PIXEL, widerRow = 1 + size.width * BYTES_PER_PIXEL;
  const wider = Buffer.alloc(widerRow * size.height);
  for (let y = 0; y < photo.height; y++) {
    const from = y * row, to = (y + top) * widerRow;
    wider[to] = rows[from]!;
    rows.copy(wider, to + 1 + left * BYTES_PER_PIXEL, from + 1, from + row);
  }
  header.writeUInt32BE(size.width, 0);
  header.writeUInt32BE(size.height, 4);
  const smaller = await promisify(deflate)(wider, { level: 3 });
  return Buffer.concat([PNG_SIGNATURE, pngChunk("IHDR", header), pngChunk("IDAT", smaller), pngChunk("IEND", Buffer.alloc(0))]);
}

export async function screenshotInWindowXy(answer: DesktopAnswer, listed: DesktopAnswer, windowId: unknown): Promise<DesktopAnswer> {
  const said = outcome<Photo>(answer), photo = said.data!;
  const image = answer.content.find((part) => part.type === "image")!;
  const answering = (data: object, picture = image): DesktopAnswer => ({ ...answer, content: [{ type: "text", text: JSON.stringify({ ...said, data: { ...photo, ...data } }) }, picture] });

  const [window, another] = (outcome<ListedWindow[]>(listed).data ?? []).filter(({ id }) => windowId === undefined || id === windowId);
  const edge = window && !another ? edgeAround(photo, window.bounds) : null;
  if (!edge) return answering({ places: UNKNOWN_PLACES });
  if (!edge.left) return answer;
  const size = { width: photo.width + 2 * edge.left, height: photo.height + edge.top + edge.left };
  const png = await withEdge(Buffer.from(image.data, "base64"), photo, size, edge);
  return answering(size, { ...image, data: png.toString("base64") });
}
