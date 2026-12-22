import { designFilePath } from "../../../../../../packages/shared/design/routes";
import { isBundled } from "../../../../../../packages/shared/design-drawing/fonts";
import { htmlOf } from "../../../../../../packages/shared/design-drawing/testing/html";
import { SAMPLES } from "../../../../../../packages/shared/design-drawing/testing/samples";
import { openRenderer, type DesignBox, type DesignRenderer } from "../renderer";

document.body.style.cssText = "margin: 0; background: #ffffff;";

const EDGE_SMOOTHING = 16;
const TEXT_SMOOTHING = 32;

let canvas: HTMLCanvasElement;
let renderer: DesignRenderer;

const shown = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

async function coverOf(name: string): Promise<DesignBox> {
  await renderer.load(SAMPLES[name]!);
  const boxes = [...renderer.screens(SAMPLES[name]!).values()];
  const x = Math.min(...boxes.map((box) => box.x)), y = Math.min(...boxes.map((box) => box.y));
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y };
}

async function resize(width: number, height: number): Promise<void> {
  document.body.replaceChildren(canvas);
  Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
  await shown();
}

async function pixelsOnWhite(png: string): Promise<ImageData> {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

const page = {
  coverOf,

  async open(): Promise<void> {
    canvas = document.createElement("canvas");
    canvas.style.display = "block";
    document.body.replaceChildren(canvas);
    renderer = await openRenderer(canvas);
  },

  async draw(name: string, width: number, height: number, zoom: number): Promise<void> {
    await resize(width, height);
    const { x, y } = await coverOf(name);
    renderer.draw(SAMPLES[name]!, { x, y, zoom });
    await shown();
  },

  async drawAtOnce(name: string, width: number, height: number): Promise<void> {
    await resize(width, height);
    renderer.draw(SAMPLES[name]!, { x: 0, y: 0, zoom: 1 });
  },

  close(): void { renderer.close(); },

  async openAndCloseAnother(): Promise<void> {
    const other = document.createElement("canvas");
    other.style.cssText = "width: 2400px; height: 1600px;";
    document.body.append(other);
    const opened = await openRenderer(other);
    opened.draw(SAMPLES.texts!, { x: 0, y: 0, zoom: 1 });
    opened.close();
    other.remove();
  },

  async write(name: string): Promise<void> {
    const { x, y } = await coverOf(name);
    document.body.innerHTML = `<div style="position: absolute; left: ${-x}px; top: ${-y}px;">${htmlOf(SAMPLES[name]!, (file) => (isBundled(file) ? `/node_modules/${file}` : designFilePath("pepper", file)))}</div>`;
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
    await shown();
  },

  async difference(a: string, b: string): Promise<number> {
    const [one, other] = await Promise.all([pixelsOnWhite(a), pixelsOnWhite(b)]);
    if (one.width !== other.width || one.height !== other.height) return 1;
    let different = 0;
    for (let at = 0; at < one.data.length; at += 4) if ([0, 1, 2].some((part) => Math.abs(one.data[at + part]! - other.data[at + part]!) > EDGE_SMOOTHING)) different += 1;
    return different / (one.width * one.height);
  },

  async misplaced(a: string, b: string): Promise<number> {
    const [one, other] = await Promise.all([pixelsOnWhite(a), pixelsOnWhite(b)]);
    const { width, height } = one;
    let misplaced = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const fits = [0, 1, 2].every((part) => {
        const around: number[] = [];
        for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) around.push(other.data[(v * width + u) * 4 + part]!);
        const colour = one.data[(y * width + x) * 4 + part]!;
        return colour >= Math.min(...around) - TEXT_SMOOTHING && colour <= Math.max(...around) + TEXT_SMOOTHING;
      });
      if (!fits) misplaced += 1;
    }
    return misplaced / (width * height);
  },
};

export type RendererPage = typeof page;
Object.assign(window, { page });
