import type { Design } from "../../../../../../../packages/shared/design/design";
import { designFilePath } from "../../../../../../../packages/shared/design/routes";
import { isBundled } from "../../../../../../../packages/shared/design-drawing/fonts";
import { htmlOf } from "../../../../../../../packages/shared/design-drawing/testing/html";
import { designOf, SAMPLES as DRAWN_SAMPLES, type SampleNode } from "../../../../../../../packages/shared/design-drawing/testing/samples";
import { openRenderer, openTunedRenderer, type DesignBox, type DesignRenderer, type DesignView } from "@/components/organisms/designs/renderer";
import { lateDesign } from "./late-files";
import { bigDesign, withNewText } from "./renderer-big-design";
import { SHARED_PART_SAMPLES } from "./shared-parts";
import { largeLogoDesign, svgLogoDesign } from "./svg-logo";

document.body.style.cssText = "margin: 0; background: #ffffff;";

const EDGE_SMOOTHING = 16;
const TEXT_SMOOTHING = 32;

const STRIPES = Array.from({ length: 40 }, (_, i): SampleNode => ({ position: "absolute", left: i * 20, top: 0, width: 10, height: 600, background: "#1c1b19" }));
const LARGE = { width: 900, height: 900 };
const SAMPLES: Record<string, Design> = {
  ...DRAWN_SAMPLES,
  ...SHARED_PART_SAMPLES,
  late: lateDesign,
  svgLogo: svgLogoDesign,
  glass: designOf({ width: 800, height: 600, background: "#ffffff", children: [
    ...STRIPES, { position: "absolute", left: 100, top: 200, width: 600, height: 260, borderRadius: 40, background: "#ffffff40", backdropFilter: "blur(12px)" },
  ] }),
  limits: designOf(...([
    { width: 200, height: 100, minHeight: 160 }, { width: 200, height: 300, maxHeight: 120 }, { width: 200, height: 100, aspectRatio: 1 }, { width: 200, height: 100, padding: 80 },
    { width: 200, minHeight: 100 }, { width: 200, maxHeight: 120 }, { width: 200, aspectRatio: 2 },
  ] satisfies SampleNode[]).map((size, i): SampleNode => ({ ...size, left: i * 300, top: 0, background: "#f7f5f0", children: [LARGE] }))),
};

let canvas: HTMLCanvasElement;
let renderer: DesignRenderer;
let view: DesignView;
let graphicsLost: Promise<Event>;
let timesTold = 0;

const askedFrames = new Set<number>();
const askForFrame = window.requestAnimationFrame.bind(window), cancelFrame = window.cancelAnimationFrame.bind(window);
window.requestAnimationFrame = (callback) => {
  const id = askForFrame((time) => {
    askedFrames.delete(id);
    callback(time);
  });
  askedFrames.add(id);
  return id;
};
window.cancelAnimationFrame = (id) => {
  askedFrames.delete(id);
  cancelFrame(id);
};

const comingFiles = new Set<Promise<unknown>>();
const fetchFile = window.fetch.bind(window);
window.fetch = (...request) => {
  const answer = fetchFile(...request);
  const read = answer.then((response) => response.clone().arrayBuffer()).catch(() => undefined).finally(() => comingFiles.delete(read));
  comingFiles.add(read);
  return answer;
};

let isNextWorkerMissing = false;
const runningWorkers = new Set<{ jobs: number }>();
window.Worker = class extends Worker {
  jobs = 0;

  constructor(url: string | URL, options?: WorkerOptions) {
    super(isNextWorkerMissing ? "/no-such-worker.js" : url, options);
    isNextWorkerMissing = false;
    runningWorkers.add(this);
    for (const answer of ["message", "error"]) this.addEventListener(answer, () => { this.jobs -= 1; });
  }

  override terminate(): void {
    runningWorkers.delete(this);
    super.terminate();
  }

  override postMessage(job: unknown): void {
    this.jobs += 1;
    super.postMessage(job);
  }
};

const nextFrame = () => new Promise(askForFrame);
const isBusy = () => askedFrames.size + comingFiles.size > 0 || [...runningWorkers].some(({ jobs }) => jobs > 0);
const shown = () => nextFrame().then(nextFrame);

async function settled(lookAtEach: () => void = () => undefined): Promise<void> {
  while (isBusy()) {
    await nextFrame();
    lookAtEach();
  }
  await shown();
  if (isBusy()) await settled(lookAtEach);
}

function addCanvas(width: number, height: number): HTMLCanvasElement {
  const added = document.createElement("canvas");
  added.style.cssText = `display: block; width: ${width}px; height: ${height}px;`;
  document.body.append(added);
  return added;
}

function pixelsOf(from: HTMLCanvasElement): ImageData {
  const context = new OffscreenCanvas(from.width, from.height).getContext("2d", { willReadFrequently: true })!;
  context.drawImage(from, 0, 0);
  return context.getImageData(0, 0, from.width, from.height);
}

function partDiffering(one: ImageData, other: ImageData, tolerance: number): number {
  let different = 0;
  for (let at = 0; at < one.data.length; at += 4) if ([0, 1, 2, 3].some((part) => Math.abs(one.data[at + part]! - other.data[at + part]!) > tolerance)) different += 1;
  return different / (one.width * one.height);
}

const BIG = bigDesign(60);
const NEAR: DesignView = { x: 130.7, y: 20, zoom: 0.83 };
const BIG_VIEWS: DesignView[] = [{ x: -200, y: -200, zoom: 0.06 }, { x: 300, y: 300, zoom: 0.21 }, { x: 40, y: 1200, zoom: 0.43 }, NEAR, { x: 1900.3, y: 60, zoom: 2.7 }];

async function coverOf(name: string): Promise<DesignBox> {
  renderer.draw(SAMPLES[name]!, { x: 0, y: 0, zoom: 1 });
  await settled();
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

  boxesOf: (name: string): DesignBox[] => [...renderer.screens(SAMPLES[name]!).values()],

  async open(withTiles = false): Promise<void> {
    document.body.replaceChildren();
    canvas = addCanvas(300, 150);
    const options = { onScreenBoxesChanged: () => { timesTold += 1; } };
    renderer = withTiles ? await openTunedRenderer(canvas, { tiled: () => true }, options) : await openRenderer(canvas, options);
  },

  async draw(name: string, width: number, height: number, zoom: number): Promise<void> {
    await resize(width, height);
    const { x, y } = await coverOf(name);
    view = { x, y, zoom };
    renderer.draw(SAMPLES[name]!, view);
    await settled();
  },

  watchGraphics(): void {
    const { canvas: watched } = document.createElement("canvas").getContext("webgl2")!;
    graphicsLost = new Promise((lost) => watched.addEventListener("webglcontextlost", lost, { once: true }));
  },

  async settledWithNewGraphics(): Promise<void> {
    await graphicsLost;
    await settled();
  },

  async differenceWhileMoving(name: string): Promise<number> {
    const still = pixelsOf(canvas);
    renderer.draw(SAMPLES[name]!, { ...view, x: view.x + 20 / view.zoom });
    await settled();
    renderer.draw(SAMPLES[name]!, view);
    return partDiffering(still, pixelsOf(canvas), EDGE_SMOOTHING);
  },

  async drawWhileFilesCome(name: string, width: number, height: number): Promise<void> {
    await resize(width, height);
    view = { x: 0, y: 0, zoom: 1 };
    renderer.draw(SAMPLES[name]!, view);
    while (askedFrames.size) await nextFrame();
  },

  settled: (): Promise<void> => settled(),

  async zoomLargeLogo(zoom: number): Promise<void> {
    if (canvas.clientWidth !== 1200) await resize(1200, 900);
    renderer.draw(largeLogoDesign, { x: 0, y: 0, zoom });
    while (askedFrames.size) await nextFrame();
  },

  async differenceFromLargeLogoOpenedAt(zoom: number): Promise<number> {
    const other = addCanvas(1200, 900), opened = await openRenderer(other);
    opened.draw(largeLogoDesign, { x: 0, y: 0, zoom });
    await settled();
    const difference = partDiffering(pixelsOf(canvas), pixelsOf(other), EDGE_SMOOTHING);
    opened.close();
    other.remove();
    return difference;
  },

  loseNextWorker(): void { isNextWorkerMissing = true; },

  runningWorkers: (): number => runningWorkers.size,

  timesTold: (): number => timesTold,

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

  async differenceWithTiles(): Promise<number[]> {
    const canvases = [addCanvas(1200, 900), addCanvas(1200, 900)] as const;
    const renderers = [await openTunedRenderer(canvases[0], { tiled: () => true }), await openTunedRenderer(canvases[1], { tiled: () => false })];
    const found: number[] = [];
    let design = BIG;
    for (const view of BIG_VIEWS) for (const x of [view.x, view.x + 77 / view.zoom]) {
      design = withNewText(design, BIG.screens[1]!, `At ${x}`);
      renderers.forEach((each) => each.draw(design, { ...view, x }));
      await settled();
      found.push(partDiffering(pixelsOf(canvases[0]), pixelsOf(canvases[1]), 0));
    }
    renderers.forEach((each) => each.close());
    canvases.forEach((each) => each.remove());
    return found;
  },

  async picturesAfterChange(): Promise<("old" | "new" | "neither")[]> {
    const other = addCanvas(1200, 900), opened = await openRenderer(other), pictures: ImageData[] = [];
    const look = () => pictures.push(pixelsOf(other));
    const website = BIG.screens.at(-1)!, { x, y } = opened.screens(BIG).get(website)!, view = { x, y, zoom: 0.8 };
    opened.draw(BIG, view);
    await settled();
    const before = pixelsOf(other);
    opened.draw(withNewText(BIG, website, "Something new"), view);
    look();
    await settled(look);
    const after = pixelsOf(other);
    opened.close();
    other.remove();
    const nearlySame = partDiffering(before, after, EDGE_SMOOTHING) / 10;
    return pictures.map((picture) => (partDiffering(picture, after, EDGE_SMOOTHING) < nearlySame ? "new" : partDiffering(picture, before, EDGE_SMOOTHING) < nearlySame ? "old" : "neither"));
  },

  async mostEmptyWhileZoomingInsideAScreen(): Promise<number> {
    const other = addCanvas(1200, 900), opened = await openRenderer(other);
    const { x, y, w, h } = opened.screens(BIG).get(BIG.screens.at(-1)!)!;
    let most = 0;
    for (let step = 0; step <= 90; step++) {
      const zoom = 1 + 4 * Math.sin((step / 90) * Math.PI);
      opened.draw(BIG, { x: x + w / 2 - 600 / zoom, y: y + h / 2 - 450 / zoom, zoom });
      const { data, width, height } = pixelsOf(other);
      let empty = 0;
      for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) empty += 1;
      if (step) most = Math.max(most, empty / (width * height));
      await nextFrame();
    }
    opened.close();
    other.remove();
    return most;
  },

  async openingBigDesign(): Promise<{ coveredFirst: number; coveredLast: number; difference: number }> {
    const design = bigDesign(150), other = addCanvas(1200, 900), opened = await openRenderer(other);
    opened.draw(design, { x: -200, y: -200, zoom: 0.045 });
    const first = pixelsOf(other);
    await settled();
    const last = pixelsOf(other);
    opened.close();
    other.remove();
    const covered = ({ data }: ImageData) => data.filter((value, at) => at % 4 === 3 && value > 127).length / (data.length / 4);
    return { coveredFirst: covered(first), coveredLast: covered(last), difference: partDiffering(first, last, EDGE_SMOOTHING) };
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
    return partDiffering(one, other, EDGE_SMOOTHING);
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
