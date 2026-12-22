import type { CanvasKit } from "canvaskit-wasm";
import { inCanvasOrder } from "../../../packages/shared/design/canvas-order.ts";
import type { Design } from "../../../packages/shared/design/design.ts";
import { plainDesign } from "../../../packages/shared/design/plain.ts";
import type { PlacedNode } from "../../../packages/shared/design-drawing/layout.ts";
import type { createScreens } from "../../../packages/shared/design-drawing/screens.ts";
import type { Texts } from "../../../packages/shared/design-drawing/text.ts";
import { warningsIn, wordsOf } from "../../../packages/shared/design-drawing/warnings.ts";
import { filesFolder } from "./kept-files.ts";
import { overlapWarning } from "./overlaps.ts";
import { createWhilePlaced, pathTo, placeOnCanvas, screenWith, sizeOf, tenth, withAllIn, type Size } from "./placing.ts";
import { createPictures, type ViewPicture } from "./view-pictures.ts";

export type View = { kind: "picture" | "sizes"; node?: string } | { kind: "check"; screens: readonly string[] };
export interface ViewJob { view: View; stored: Uint8Array; dir: string }

interface Replies {
  picture: { pictures: ViewPicture[]; note?: string } | { problem: string };
  sizes: { sizes: string; warnings: string[] } | { problem: string };
  check: { warnings: string[] };
}
export type ViewReply<Kind extends View["kind"] = View["kind"]> = Replies[Kind];

const TEXT_CHARS = 60;
const MOST_WARNINGS = 5;

function sizeLine(design: Design, { node, xInScreen, yInScreen, w, h }: PlacedNode): string {
  const { id, type, name } = node, text = type === "text" ? wordsOf(design, node) : undefined;
  const words = [name, text && text.length > TEXT_CHARS ? `${text.slice(0, TEXT_CHARS)}...` : text].filter((some) => some !== undefined).map((some) => JSON.stringify(some));
  const size = sizeOf({ w, h }), { x, y } = placeOnCanvas(node);
  return design.screens.includes(id)
    ? [id, "Screen", ...words, `${size}, on the Canvas at ${x},${y}`].join(" ")
    : [id, type, ...words, `${tenth(xInScreen)},${tenth(yInScreen)}`, size].join(" ");
}

export function createViews(CK: CanvasKit, screens: ReturnType<typeof createScreens>, texts: Texts, loadFiles: (design: Design, folder: string) => void): (job: ViewJob) => ViewReply {
  const whilePlaced = createWhilePlaced(texts);
  const { overviewOf, partOf } = createPictures(CK, screens, whilePlaced);

  function warningsFor(design: Design, asked: readonly string[]): string[] {
    const sizes = new Map<string, Size>();
    const inScreens = design.screens.filter((id) => asked.includes(id)).flatMap((id) => whilePlaced(design, id, (screen) => {
      sizes.set(id, screen);
      return warningsIn(design, screen, texts.measure);
    }));
    const overlap = overlapWarning(design, [...sizes.keys()], (id) => sizes.get(id) ?? whilePlaced(design, id, (screen) => screen));
    const warnings = [...overlap ? [overlap] : [], ...inScreens];
    const left = warnings.length - MOST_WARNINGS;
    return left > 0 ? [...warnings.slice(0, MOST_WARNINGS), `And ${left} more like these.`] : warnings;
  }

  const sizesOf = (design: Design, screenId: string, id: string) => whilePlaced(design, screenId, (screen) => ({
    ...placeOnCanvas(screen.node), h: screen.h,
    lines: withAllIn(pathTo(design, id, screen).at(-1)!).map(({ part, level }) => `${"  ".repeat(level)}${sizeLine(design, part)}`),
  }));

  return ({ view, stored, dir }) => {
    const { nodes, ...rest } = JSON.parse(new TextDecoder().decode(stored)) as Design, design = plainDesign({ ...rest, nodes });
    const load = (some: Design) => loadFiles(some, filesFolder(dir, design.botId));
    load(design);
    if (view.kind === "check") return { warnings: warningsFor(design, view.screens) };
    if (!design.screens.length) return { problem: `${JSON.stringify(design.name)} has no Screens yet.` };
    if (view.node === undefined && design.screens.length > 1) {
      if (view.kind === "picture") return overviewOf(design, load);
      return { sizes: inCanvasOrder(design.screens.map((id) => sizesOf(design, id, id))).flatMap(({ lines }) => lines).join("\n"), warnings: warningsFor(design, design.screens) };
    }
    const id = view.node ?? design.screens[0]!, screenId = screenWith(design, id);
    if (!screenId && Object.hasOwn(nodes, id)) return { problem: `${id} is in a Shared part, which lies nowhere on the Canvas. A placement of it has a picture and sizes.` };
    if (!screenId) return { problem: `There is no node with the id ${JSON.stringify(id)} in ${JSON.stringify(design.name)}.` };
    if (view.kind === "picture") return partOf(design, screenId, id);
    return { sizes: sizesOf(design, screenId, id).lines.join("\n"), warnings: warningsFor(design, [id]) };
  };
}
