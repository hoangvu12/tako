import type { CanvasKit } from "canvaskit-wasm";
import type { Design, DesignNode } from "../../../../packages/shared/design/design.ts";
import { backgroundIn, backgroundText } from "../../../../packages/shared/design-drawing/css/background.ts";
import { blurIn } from "../../../../packages/shared/design-drawing/css/filter.ts";
import { drawScreen, zIndexOf } from "../../../../packages/shared/design-drawing/drawing.ts";
import type { PlacedNode } from "../../../../packages/shared/design-drawing/layout.ts";
import { fadedAfter } from "../../../../packages/shared/design-drawing/reach.ts";
import type { Texts } from "../../../../packages/shared/design-drawing/text.ts";
import { turnOf } from "../../../../packages/shared/design-drawing/turns.ts";
import type { DesignValues } from "../../../../packages/shared/design-drawing/values.ts";
import { pngOf } from "../png.ts";

export interface GlassPicture { name: string; bytes: Uint8Array<ArrayBuffer> }

const SHARPNESS = 2, MOST_PIXELS = 16_000_000;

const lookOf = ({ node }: PlacedNode) => node as DesignValues;
const looking = (placed: PlacedNode, look: DesignValues): PlacedNode => ({ ...placed, node: { ...placed.node, ...look } as DesignNode });
const isMixedAsAWhole = (placed: PlacedNode) => (lookOf(placed).opacity ?? 1) < 1 || lookOf(placed).filter !== undefined;

function drawnUpTo(placed: PlacedNode, [next, ...further]: readonly PlacedNode[]): PlacedNode {
  if (!next) {
    const { transform, backdropFilter, zIndex } = lookOf(placed);
    return { ...placed, node: { id: placed.node.id, type: "frame", transform, backdropFilter, zIndex } as DesignNode, children: [] };
  }
  const children = placed.children.toSorted((a, b) => zIndexOf(a) - zIndexOf(b));
  return { ...placed, children: [...children.slice(0, children.indexOf(next)), drawnUpTo(next, further)] };
}

/** Chrome, up to 153 at least, leaves `backdrop-filter` out of what it prints. */
export function createGlass(CK: CanvasKit, texts: Texts, aloneWithAllItDraws: (part: PlacedNode) => PlacedNode) {
  function behind(design: Design, path: readonly PlacedNode[]) {
    const { xInScreen: x, yInScreen: y, w, h, node } = path.at(-1)!;
    const from = path.slice(0, -1).findLastIndex(isMixedAsAWhole);
    const inside = path.slice(Math.max(from, 0)), [outermost, ...further] = inside;
    const start = looking(drawnUpTo(outermost!, further), { opacity: 1, filter: undefined });
    const root = from > 0 ? aloneWithAllItDraws(start) : start;
    const turn = CK.Matrix.multiply(...inside.map((placed) => turnOf(CK, placed) ?? CK.Matrix.identity()));
    const around = Math.ceil(fadedAfter(blurIn((node as DesignValues).backdropFilter!)!)) + 1;
    const [across, down] = [Math.ceil(w) + 2 * around, Math.ceil(h) + 2 * around];
    const scale = Math.min(SHARPNESS, Math.sqrt(MOST_PIXELS / (across * down)));
    const bytes = pngOf(CK, { w: Math.floor(across * scale), h: Math.floor(down * scale) }, (canvas) => {
      canvas.scale(scale, scale);
      canvas.translate(around - x, around - y);
      canvas.concat(CK.Matrix.invert(turn) ?? CK.Matrix.identity());
      drawScreen(CK, canvas, design, root, texts);
    });
    return { bytes, place: `${-around}px ${-around}px / ${across}px ${down}px no-repeat border-box` };
  }

  return (design: Design, screen: PlacedNode, name: string): { seen: PlacedNode; glass: GlassPicture[] } => {
    const glass: GlassPicture[] = [];
    function see(placed: PlacedNode, above: readonly PlacedNode[]): PlacedNode {
      const path = [...above, placed], seen = { ...placed, children: placed.children.map((child) => see(child, path)) };
      const { backdropFilter, background, zIndex = 0 } = lookOf(placed);
      if (backdropFilter === undefined) return seen;
      const { bytes, place } = behind(design, path), file = `${name}-${glass.length}.png`;
      glass.push({ name: file, bytes });
      const { gradients = [], color } = background === undefined ? {} : backgroundIn(background)!;
      const over = backgroundText({ gradients: color ? [...gradients, { kind: "linear", to: 180, stops: [{ color }, { color }] }] : gradients });
      return looking(seen, { backdropFilter: undefined, zIndex, background: [over, `url("${file}") ${place}`].filter(Boolean).join(", ") });
    }
    return { seen: see(screen, []), glass };
  };
}
