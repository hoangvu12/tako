import type { Canvas, CanvasKit, Image, SkPicture, Surface } from "canvaskit-wasm";
import type { Design, DesignNode } from "../../../../../packages/shared/design/design";
import { blurIn } from "../../../../../packages/shared/design-drawing/css/filter";
import { drawScreen } from "../../../../../packages/shared/design-drawing/drawing";
import { fontsOf } from "../../../../../packages/shared/design-drawing/files";
import { layOut } from "../../../../../packages/shared/design-drawing/layout";
import { fadedAfter } from "../../../../../packages/shared/design-drawing/reach";
import { nodesOf, sameNode } from "../../../../../packages/shared/design-drawing/screens";
import type { Texts } from "../../../../../packages/shared/design-drawing/text";
import type { DesignValues } from "../../../../../packages/shared/design-drawing/values";
import type { DesignBox } from "./renderer";
import type { PixelWidth } from "./renderer-files";
import type { PlaceNodes } from "./renderer-layouts";
import { areaShown, LARGEST_SMALL_PICTURE_SCALE, touch, type PixelSize, type Place } from "./renderer-place";

const LARGEST_MARGIN = 512;

interface SmallPicture { image: Image | null; scale: number; mostPixels: number }

interface Drawing { picture: SkPicture; sharpAtScale: number; images: ReadonlyMap<string, Image | undefined> }

interface Look {
  box: DesignBox;
  drawing: Drawing;
  zoomedOutDrawing?: Drawing;
  imageWidths: ReadonlyMap<string, number>;
  glassReach: number;
  isComplete: boolean;
  small?: SmallPicture;
}

interface Screen { id: string; nodes: DesignNode[]; box: DesignBox; look: Look; behind: boolean }

function hasFixedSize(root: DesignNode): boolean {
  const { width, height } = root as DesignValues;
  return typeof width === "number" && typeof height === "number";
}

function glassReachOf(nodes: DesignNode[]): number {
  return Math.max(0, ...nodes.map((node) => {
    const { backdropFilter } = node as DesignValues;
    return backdropFilter ? fadedAfter(blurIn(backdropFilter)!) : 0;
  }));
}

export function createScreens(CK: CanvasKit, texts: Texts, { placeNodes, imageOf }: { placeNodes: PlaceNodes; imageOf(file: string, pixelWidth: number): Image | undefined }) {
  const smooth = new CK.Paint();
  smooth.setAntiAlias(true);
  let screens = new Map<string, Screen>();
  let last: Design | undefined;
  let changed: DesignBox[] = [];
  let boxesChanged = false;
  let lastScale = 1;

  function lookOf(design: Design, id: string, scale: number, place = placeNodes): Look {
    const recorder = new CK.PictureRecorder();
    try {
      const placed = place(design, id);
      const { left: x = 0, top: y = 0 } = placed.node as { left?: number; top?: number };
      const canvas = recorder.beginRecording(CK.XYWHRect(0, 0, placed.w, placed.h), true);
      const imageWidths = new Map<string, number>(), images = new Map<string, Image | undefined>();
      const image = (file: string, width: number) => {
        const [across, , , down] = canvas.getTotalMatrix() as [number, number, number, number];
        imageWidths.set(file, Math.max(imageWidths.get(file) ?? 0, width * Math.hypot(across, down)));
        images.set(file, imageOf(file, imageWidths.get(file)! * scale));
        return images.get(file);
      };
      drawScreen(CK, canvas, design, placed, { ...texts, files: { ...texts.files, image } });
      return { box: { x, y, w: placed.w, h: placed.h }, drawing: { picture: recorder.finishRecordingAsPicture(), sharpAtScale: scale, images }, imageWidths, glassReach: glassReachOf(nodesOf(design, id)), isComplete: true };
    } finally {
      recorder.delete();
      texts.freeParagraphs();
    }
  }

  const backgroundOf = (design: Design, id: string): Look =>
    ({ ...lookOf({ ...design, nodes: { [id]: { ...design.nodes[id]!, children: [] } } }, id, lastScale, (empty) => layOut(empty, id, texts.measure)), isComplete: false });

  function free({ drawing, zoomedOutDrawing, small }: Look): void {
    drawing.picture.delete();
    zoomedOutDrawing?.picture.delete();
    small?.image?.delete();
  }

  function catchUp(screen: Screen): void {
    const { x, y, w, h } = screen.box;
    replace(screen, lookOf(last!, screen.id, lastScale));
    const { box } = screen;
    boxesChanged ||= box.x !== x || box.y !== y || box.w !== w || box.h !== h;
  }

  function replace(screen: Screen, look: Look): void {
    changed.push(screen.look.box, look.box);
    free(screen.look);
    Object.assign(screen, { look, box: look.box, behind: !look.isComplete });
  }

  function add(design: Design, id: string, nodes: DesignNode[]): Screen {
    const look = hasFixedSize(design.nodes[id]!) ? backgroundOf(design, id) : lookOf(design, id, lastScale);
    changed.push(look.box);
    return { id, nodes, box: look.box, look, behind: !look.isComplete };
  }

  function update(design: Design, screen: Screen, nodes: DesignNode[]): Screen {
    const same = screen.nodes.length === nodes.length && screen.nodes.every((node, i) => sameNode(node, nodes[i]));
    screen.nodes = nodes;
    if (same) return screen;
    if (!hasFixedSize(design.nodes[screen.id]!)) replace(screen, lookOf(design, screen.id, lastScale));
    else {
      const background = backgroundOf(design, screen.id);
      if (screen.look.isComplete) {
        free(background);
        Object.assign(screen, { box: background.box, behind: true });
      } else replace(screen, background);
    }
    return screen;
  }

  function clear(): void {
    for (const { look } of screens.values()) {
      changed.push(look.box);
      free(look);
    }
    screens = new Map();
  }

  const hasRightImages = ({ images }: Drawing, { imageWidths }: Look, scale: number): boolean =>
    [...imageWidths].every(([file, width]) => images.get(file) === imageOf(file, width * scale));

  function drawWithRightImages({ id, look }: Screen, scale: number): void {
    const { drawing, zoomedOutDrawing } = look, coarsest = zoomedOutDrawing ?? drawing;
    look.drawing = lookOf(last!, id, scale).drawing;
    look.zoomedOutDrawing = coarsest.sharpAtScale < scale ? coarsest : undefined;
    changed.push(look.box);
    for (const before of new Set([drawing, coarsest])) if (before !== look.zoomedOutDrawing) before.picture.delete();
  }

  function drawingAt(look: Look, scale: number): Drawing {
    const { drawing, zoomedOutDrawing } = look;
    if (!zoomedOutDrawing || scale >= drawing.sharpAtScale || hasRightImages(drawing, look, scale)) return drawing;
    return scale <= zoomedOutDrawing.sharpAtScale || hasRightImages(zoomedOutDrawing, look, scale) ? zoomedOutDrawing : drawing;
  }

  const nextBlurry = (scale: number, area: DesignBox): Screen | undefined =>
    [...screens.values()].find(({ look, behind }) => !behind && touch(look.box, area) && !hasRightImages(drawingAt(look, scale), look, scale));

  const lacksAnImageThatCame = ({ drawing, zoomedOutDrawing = drawing, imageWidths }: Look): boolean =>
    [...imageWidths].some(([file, width]) => !(drawing.images.get(file) && zoomedOutDrawing.images.get(file)) && imageOf(file, width));

  function smallPictureOf({ drawing, zoomedOutDrawing = drawing, box }: Look, surface: Surface, mostPixels: number): SmallPicture {
    const area = box.w * box.h;
    if (!area || !mostPixels) return { image: null, scale: 0, mostPixels };
    const scale = Math.min(LARGEST_SMALL_PICTURE_SCALE, Math.sqrt(mostPixels / area));
    const width = Math.ceil(box.w * scale), height = Math.ceil(box.h * scale);
    const paper = surface.makeSurface({ ...surface.imageInfo(), width, height });
    const canvas = paper.getCanvas();
    canvas.clear(CK.TRANSPARENT);
    canvas.scale(width / box.w, height / box.h);
    canvas.drawPicture(zoomedOutDrawing.picture);
    const image = paper.makeImageSnapshot();
    paper.delete();
    return { image, scale, mostPixels };
  }

  function nextOf(mostPixels: number, area?: DesignBox): Screen | undefined {
    for (const screen of screens.values()) {
      const { behind, look, box } = screen;
      const isDone = !behind && look.small?.mostPixels === mostPixels;
      if (!isDone && (!area || touch(look.box, area) || touch(box, area))) return screen;
    }
    return undefined;
  }

  const isSmallEnough = ({ small }: Look, scale: number): boolean => Boolean(small?.image && scale <= small.scale);

  function drawOn(canvas: Canvas, place: Place, size: PixelSize, roughly = false): void {
    const { x, y, scale } = place, area = areaShown(place, size);
    for (const { look } of screens.values()) {
      const { box, small } = look;
      if (!touch(box, area)) continue;
      if (small?.image && (roughly || isSmallEnough(look, scale))) {
        const { image } = small;
        canvas.drawImageRectOptions(image, CK.XYWHRect(0, 0, image.width(), image.height()), CK.XYWHRect(x + box.x * scale, y + box.y * scale, box.w * scale, box.h * scale), CK.FilterMode.Linear, CK.MipmapMode.Linear, smooth);
        continue;
      }
      canvas.save();
      canvas.concat([scale, 0, x + box.x * scale, 0, scale, y + box.y * scale, 0, 0, 1]);
      canvas.drawPicture(drawingAt(look, scale).picture);
      canvas.restore();
    }
  }

  const glassReachIn = (area: DesignBox, scale: number): number =>
    Math.max(0, ...[...screens.values()].map(({ look }) => (touch(look.box, area) && !isSmallEnough(look, scale) ? look.glassReach : 0)));

  function pictureOf(surface: Surface, place: Place, size: PixelSize): Image {
    const { x, y, scale } = place;
    const margin = Math.min(LARGEST_MARGIN, Math.ceil(glassReachIn(areaShown(place, size), scale) * scale));
    const width = size.width + 2 * margin, height = size.height + 2 * margin;
    const paper = surface.makeSurface({ ...surface.imageInfo(), width, height });
    const canvas = paper.getCanvas();
    canvas.clear(CK.TRANSPARENT);
    drawOn(canvas, { x: x + margin, y: y + margin, scale }, { width, height });
    paper.flush();
    const picture = paper.makeImageSnapshot([margin, margin, margin + size.width, margin + size.height]);
    paper.delete();
    return picture;
  }

  return {
    use(design: Design, scale = lastScale): void {
      lastScale = scale;
      for (const screen of screens.values()) screen.behind ||= lacksAnImageThatCame(screen.look);
      if (design === last) return;
      if (design.id !== last?.id) clear();
      const before = screens;
      screens = new Map(design.screens.map((id) => {
        const known = before.get(id);
        if (known?.nodes.every((node) => design.nodes[node.id] === node)) return [id, known];
        const nodes = nodesOf(design, id);
        return [id, known ? update(design, known, nodes) : add(design, id, nodes)];
      }));
      for (const [id, { look }] of before) if (!screens.has(id)) {
        changed.push(look.box);
        free(look);
      }
      const stayed = [...screens.keys()].filter((id) => before.has(id));
      if ([...before.keys()].filter((id) => screens.has(id)).some((id, i) => id !== stayed[i])) for (const { look } of screens.values()) changed.push(look.box);
      last = design;
    },
    drawAgainWith(files: ReadonlySet<string>): void {
      for (const screen of screens.values()) screen.behind ||= screen.nodes.some((node) => fontsOf(node).some((file) => files.has(file)));
    },
    imagePixelWidthsAt(scale: number, area: DesignBox): Map<string, PixelWidth> {
      const pixelWidths = new Map<string, PixelWidth>();
      for (const { look } of screens.values()) {
        const isInView = touch(look.box, area);
        for (const [file, width] of look.imageWidths) {
          const known = pixelWidths.get(file) ?? "any";
          pixelWidths.set(file, isInView ? Math.max(known === "any" ? 0 : known, width * scale) : known);
        }
      }
      return pixelWidths;
    },
    takeBoxesChanged(): boolean {
      const taken = boxesChanged;
      boxesChanged = false;
      return taken;
    },
    boxes: (): Map<string, DesignBox> => new Map([...screens].map(([id, { box }]) => [id, box])),
    areDone: (mostPixels: number, area?: DesignBox): boolean => !nextOf(mostPixels, area),
    drawNext(surface: Surface, mostPixels: number, area?: DesignBox): void {
      const next = nextOf(mostPixels, area);
      if (!next) return;
      if (next.behind) catchUp(next);
      else changed.push(next.look.box);
      next.look.small?.image?.delete();
      next.look.small = smallPictureOf(next.look, surface, mostPixels);
    },
    haveRightImages: (scale: number, area: DesignBox): boolean => !nextBlurry(scale, area),
    drawNextWithRightImages(scale: number, area: DesignBox): void {
      const next = nextBlurry(scale, area);
      if (next) drawWithRightImages(next, scale);
    },
    takeChangedAreas(): DesignBox[] {
      const taken = changed;
      changed = [];
      return taken;
    },
    pictureOf,
    show(surface: Surface, place: Place, size: PixelSize): void {
      if (!glassReachIn(areaShown(place, size), place.scale)) return drawOn(surface.getCanvas(), place, size);
      const picture = pictureOf(surface, place, size);
      surface.getCanvas().drawImage(picture, 0, 0);
      picture.delete();
    },
    showRoughly: (canvas: Canvas, place: Place, size: PixelSize): void => drawOn(canvas, place, size, true),
    smallPictureBytes: (): number => [...screens.values()].reduce((sum, { look: { small } }) => sum + (small?.image ? small.image.width() * small.image.height() * 4 : 0), 0),
    forgetSmallPictures(): void {
      for (const { look } of screens.values()) {
        look.small?.image?.delete();
        look.small = undefined;
      }
    },
    close(): void {
      clear();
      smooth.delete();
    },
  };
}
