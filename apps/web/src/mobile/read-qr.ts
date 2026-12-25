import { decodeQR } from "qr/decode.js";

const MAX_SIDE = 1080;
const READ_FOR_MS = 60;

let context: CanvasRenderingContext2D | undefined;

function middleSquare(video: HTMLVideoElement): ImageData {
  const { videoWidth, videoHeight } = video;
  const square = Math.min(videoWidth, videoHeight), side = Math.min(square, MAX_SIDE);
  context ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  if (context.canvas.width !== side) context.canvas.width = context.canvas.height = side;
  context.drawImage(video, (videoWidth - square) / 2, (videoHeight - square) / 2, square, square, 0, 0, side, side);
  return context.getImageData(0, 0, side, side);
}

export function readQr(video: HTMLVideoElement): string | undefined {
  const picture = middleSquare(video);
  try {
    return decodeQR(picture, { timeLimit: READ_FOR_MS });
  } catch {
    // decodeQR throws for a picture without a code
    return undefined;
  }
}
