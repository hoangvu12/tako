import type { Canvas, CanvasKit, Image, SkPicture, Surface } from "canvaskit-wasm";
import type { Design, DesignNode } from "../../../../../packages/shared/design/design";
import { drawScreen } from "../../../../../packages/shared/design-drawing/drawing";
import { layOut } from "../../../../../packages/shared/design-drawing/layout";
import { nodesOf, sameNode } from "../../../../../packages/shared/design-drawing/screens";
import type { Texts } from "../../../../../packages/shared/design-drawing/text";
import type { DesignValues } from "../../../../../packages/shared/design-drawing/values";
import type { DesignBox } from "./renderer";
import { LARGEST_SMALL_PICTURE_SCALE, touch, type Place } from "./renderer-place";

const ROOM_FOR_SHADOWS = 1000;

interface SmallPicture { image: Image | null; scale: number; mostPixels: number }

interface Look {
  box: DesignBox;
  drawnArea: DesignBox;
  picture: SkPicture;
  isComplete: boolean;
  small?: SmallPicture;
}

interface Screen { id: string; nodes: DesignNode[]; box: DesignBox; look: Look; behind: boolean }

function hasFixedSize(root: DesignNode): boolean {
  const { width, height } = root as DesignValues;
  return typeof width === "number" && typeof height === "number";
}

export function createScreens(CK: CanvasKit, texts: Texts) {
  const smooth = new CK.Paint();
  smooth.setAntiAlias(true);
  let screens = new Map<string, Screen>();
  let last: Design | undefined;
  let changed: DesignBox[] = [];

  function lookOf(design: Design, id: string): Look {
    const recorder = new CK.PictureRecorder();
    try {
      const placed = layOut(design, id, texts.measure);
      const { left: x = 0, top: y = 0 } = placed.node as DesignValues;
      const room = CK.LTRBRect(-ROOM_FOR_SHADOWS, -ROOM_FOR_SHADOWS, placed.w + ROOM_FOR_SHADOWS, placed.h + ROOM_FOR_SHADOWS);
      drawScreen(CK, recorder.beginRecording(room, true), placed, texts);
      const picture = recorder.finishRecordingAsPicture();
      const [left, top, right, bottom] = picture.cullRect() as unknown as [number, number, number, number];
      return { box: { x, y, w: placed.w, h: placed.h }, drawnArea: { x: x + left, y: y + top, w: right - left, h: bottom - top }, picture, isComplete: true };
    } finally {
      recorder.delete();
      texts.freeParagraphs();
    }
  }

  const backgroundOf = (design: Design, id: string): Look =>
    ({ ...lookOf({ ...design, nodes: { [id]: { ...design.nodes[id]!, children: [] } } }, id), isComplete: false });

  function free({ picture, small }: Look): void {
    picture.delete();
    small?.image?.delete();
  }

  function replace(screen: Screen, look: Look): void {
    changed.push(screen.look.drawnArea, look.drawnArea);
    free(screen.look);
    Object.assign(screen, { look, box: look.box, behind: !look.isComplete });
  }

  function add(design: Design, id: string, nodes: DesignNode[]): Screen {
    const look = hasFixedSize(design.nodes[id]!) ? backgroundOf(design, id) : lookOf(design, id);
    changed.push(look.drawnArea);
    return { id, nodes, box: look.box, look, behind: !look.isComplete };
  }

  function update(design: Design, screen: Screen, nodes: DesignNode[]): Screen {
    const same = screen.nodes.length === nodes.length && screen.nodes.every((node, i) => sameNode(node, nodes[i]));
    screen.nodes = nodes;
    if (same) return screen;
    if (!hasFixedSize(design.nodes[screen.id]!)) replace(screen, lookOf(design, screen.id));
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
      changed.push(look.drawnArea);
      free(look);
    }
    screens = new Map();
  }

  function smallPictureOf({ picture, drawnArea }: Look, surface: Surface, mostPixels: number): SmallPicture {
    const area = drawnArea.w * drawnArea.h;
    if (!area || !mostPixels) return { image: null, scale: 0, mostPixels };
    const scale = Math.min(LARGEST_SMALL_PICTURE_SCALE, Math.sqrt(mostPixels / area));
    const width = Math.ceil(drawnArea.w * scale), height = Math.ceil(drawnArea.h * scale);
    const paper = surface.makeSurface({ ...surface.imageInfo(), width, height });
    const canvas = paper.getCanvas();
    const [left, top] = picture.cullRect() as unknown as [number, number];
    canvas.clear(CK.TRANSPARENT);
    canvas.scale(width / drawnArea.w, height / drawnArea.h);
    canvas.translate(-left, -top);
    canvas.drawPicture(picture);
    const image = paper.makeImageSnapshot();
    paper.delete();
    return { image, scale, mostPixels };
  }

  function nextOf(mostPixels: number, area?: DesignBox): Screen | undefined {
    for (const screen of screens.values()) {
      const { behind, look, box } = screen;
      const isDone = !behind && look.small?.mostPixels === mostPixels;
      if (!isDone && (!area || touch(look.drawnArea, area) || touch(box, area))) return screen;
    }
    return undefined;
  }

  return {
    use(design: Design): void {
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
        changed.push(look.drawnArea);
        free(look);
      }
      const stayed = [...screens.keys()].filter((id) => before.has(id));
      if ([...before.keys()].filter((id) => screens.has(id)).some((id, i) => id !== stayed[i])) for (const { look } of screens.values()) changed.push(look.drawnArea);
      last = design;
    },
    boxes: (): Map<string, DesignBox> => new Map([...screens].map(([id, { box }]) => [id, box])),
    areDone: (mostPixels: number, area?: DesignBox): boolean => !nextOf(mostPixels, area),
    drawNext(surface: Surface, mostPixels: number, area?: DesignBox): void {
      const next = nextOf(mostPixels, area);
      if (!next) return;
      if (next.behind) replace(next, lookOf(last!, next.id));
      else changed.push(next.look.drawnArea);
      next.look.small?.image?.delete();
      next.look.small = smallPictureOf(next.look, surface, mostPixels);
    },
    takeChangedAreas(): DesignBox[] {
      const taken = changed;
      changed = [];
      return taken;
    },
    show(target: Canvas, area: DesignBox, { x, y, scale }: Place, roughly = false): void {
      for (const { look: { box, drawnArea, picture, small } } of screens.values()) {
        if (!touch(drawnArea, area)) continue;
        if (small?.image && (roughly || scale <= small.scale)) {
          const { image } = small;
          target.drawImageRectOptions(image, CK.XYWHRect(0, 0, image.width(), image.height()), CK.XYWHRect(x + drawnArea.x * scale, y + drawnArea.y * scale, drawnArea.w * scale, drawnArea.h * scale), CK.FilterMode.Linear, CK.MipmapMode.Linear, smooth);
          continue;
        }
        target.save();
        target.concat([scale, 0, x + box.x * scale, 0, scale, y + box.y * scale, 0, 0, 1]);
        target.drawPicture(picture);
        target.restore();
      }
    },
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
