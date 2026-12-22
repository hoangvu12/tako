import type { CanvasKit, SkPicture } from "canvaskit-wasm";
import type { Design, DesignNode } from "../design/design.ts";
import { drawScreen } from "./drawing.ts";
import { layOut } from "./layout.ts";
import type { Texts } from "./text.ts";
import type { DesignValues } from "./values.ts";

export interface DrawnScreen {
  boxOnCanvas: { x: number; y: number; w: number; h: number };
  drawing: SkPicture;
}

export function nodesOf(design: Design, screen: string): DesignNode[] {
  const nodes = new Set<DesignNode>();
  function add(id: string): void {
    const node = design.nodes[id];
    if (!node || nodes.has(node)) throw new Error(`Node ${id} is ${node ? "in its Screen twice" : "missing"}.`);
    nodes.add(node);
    node.children?.forEach(add);
  }
  add(screen);
  return [...nodes];
}

export function sameNode(a: DesignNode, b: DesignNode | undefined): boolean {
  if (a === b) return true;
  const { children: before = [], ...was } = a, { children: after = [], ...is } = b ?? {} as DesignNode;
  const names = Object.keys(was) as (keyof typeof was)[];
  return names.length === Object.keys(is).length && names.every((name) => was[name] === is[name])
    && before.length === after.length && before.every((child, i) => child === after[i]);
}

export function createScreens(CK: CanvasKit, texts: Texts) {
  let drawn = new Map<string, DrawnScreen & { nodes: DesignNode[] }>();
  let last: Design | undefined;

  function draw(design: Design, id: string): DrawnScreen {
    const recorder = new CK.PictureRecorder();
    try {
      const placed = layOut(design, id, texts.measure);
      const { left = 0, top = 0 } = placed.node as DesignValues;
      drawScreen(CK, recorder.beginRecording(CK.XYWHRect(0, 0, placed.w, placed.h), true), placed, texts);
      return { boxOnCanvas: { x: left, y: top, w: placed.w, h: placed.h }, drawing: recorder.finishRecordingAsPicture() };
    } finally {
      recorder.delete();
      texts.freeParagraphs();
    }
  }

  return {
    of(design: Design): ReadonlyMap<string, DrawnScreen> {
      if (design === last) return drawn;
      const before = drawn;
      drawn = new Map(design.screens.map((id) => {
        const nodes = nodesOf(design, id), known = before.get(id);
        const same = known?.nodes.length === nodes.length && known.nodes.every((node, i) => sameNode(node, nodes[i]));
        return [id, same ? { ...known, nodes } : { ...draw(design, id), nodes }];
      }));
      for (const [id, screen] of before) if (drawn.get(id)?.drawing !== screen.drawing) screen.drawing.delete();
      last = design;
      return drawn;
    },
    close(): void {
      for (const { drawing } of drawn.values()) drawing.delete();
    },
  };
}
