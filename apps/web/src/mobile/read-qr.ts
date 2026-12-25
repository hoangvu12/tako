import { decodeQR } from "qr/decode.js";

const MAX_SIDE = 1080;
const READ_FOR_MS = 60;
const CLIPPED_SHARE = 0.02;

let context: CanvasRenderingContext2D | undefined;

function middleSquare(video: HTMLVideoElement): ImageData {
  const { videoWidth, videoHeight } = video;
  const square = Math.min(videoWidth, videoHeight), side = Math.min(square, MAX_SIDE);
  context ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  if (context.canvas.width !== side) context.canvas.width = context.canvas.height = side;
  context.drawImage(video, (videoWidth - square) / 2, (videoHeight - square) / 2, square, square, 0, 0, side, side);
  return context.getImageData(0, 0, side, side);
}

function stretchContrast({ data }: ImageData) {
  const counts = new Uint32Array(256);
  for (let i = 1; i < data.length; i += 4) counts[data[i]!]!++;
  const clipped = (data.length / 4) * CLIPPED_SHARE;
  let low = 0, high = 255;
  for (let seen = counts[low]!; seen <= clipped; seen += counts[low]!) low++;
  for (let seen = counts[high]!; seen <= clipped; seen += counts[high]!) high--;
  const scale = 255 / Math.max(1, high - low);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = (data[i + 1]! - low) * scale;
}

function decode(picture: ImageData): string | undefined {
  try {
    return decodeQR(picture, { timeLimit: READ_FOR_MS });
  } catch {
    // decodeQR throws for a picture without a code
    return undefined;
  }
}

export function readPicture(picture: ImageData): string | undefined {
  const text = decode(picture);
  if (text) return text;
  stretchContrast(picture);
  return decode(picture);
}

export const readQr = (video: HTMLVideoElement) => readPicture(middleSquare(video));
