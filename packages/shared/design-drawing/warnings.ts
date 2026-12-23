import type { Design, DesignNode } from "../design/design.ts";
import type { MeasureText, PlacedNode } from "./layout.ts";
import { runsOf } from "./letters.ts";
import type { DesignValues } from "./values.ts";

type Edge = "left" | "top" | "right" | "bottom";

interface Crossing { part: PlacedNode; edge: Edge; by: number }

const NAME_CHARS = 40;
const FRAME_SLACK = 1;
const BLANK_BESIDE_LETTERS = 0.25;
const BLANK_ABOVE_LETTERS = 0.5;
const OPPOSITE = { left: "right", right: "left", top: "bottom", bottom: "top" } as const;

const valuesOf = (placed: PlacedNode) => placed.node as DesignNode & DesignValues;
const isAcross = (edge: Edge) => edge === "left" || edge === "right";
const px = (length: number) => `${Math.round(length)} px`;

export const wordsOf = (design: Design, node: DesignNode) => runsOf(design, node).map(({ text }) => text).join("");

export function nodeLabel(design: Design, node: DesignNode): string {
  const { id, type, name = type === "text" ? wordsOf(design, node) : undefined } = node;
  const kind = design.screens.includes(id) ? "Screen" : type;
  if (name === undefined) return `${kind} ${id}`;
  return `${kind} ${JSON.stringify(name.length > NAME_CHARS ? `${name.slice(0, NAME_CHARS)}...` : name)} (${id})`;
}

function slackOf(part: PlacedNode, edge: Edge): number {
  if (part.node.type !== "text") return FRAME_SLACK;
  const { fontSize = 16 } = valuesOf(part);
  return fontSize * (isAcross(edge) ? BLANK_BESIDE_LETTERS : BLANK_ABOVE_LETTERS);
}

function crossingOf(part: PlacedNode, box: PlacedNode): Crossing | null {
  const past: Record<Edge, number> = {
    right: part.xInScreen + part.w - box.xInScreen - box.w, left: box.xInScreen - part.xInScreen,
    bottom: part.yInScreen + part.h - box.yInScreen - box.h, top: box.yInScreen - part.yInScreen,
  };
  const [edge] = (Object.keys(past) as Edge[])
    .filter((edge) => past[edge] > 0 && past[edge] + Math.max(0, past[OPPOSITE[edge]]) > slackOf(part, edge))
    .sort((a, b) => past[b] - past[a]);
  return edge ? { part, edge, by: past[edge] } : null;
}

function misfitOf(design: Design, text: PlacedNode, measure: MeasureText): string | null {
  if (valuesOf(text).lineClamp !== undefined) return null;
  const { node, w, h } = text;
  const longestWord = measure(design, node, { width: undefined, height: undefined }, { width: "min-content", height: "max-content" }).width;
  const { height } = measure(design, node, { width: w, height: undefined }, { width: w, height: "max-content" });
  if (longestWord - w > slackOf(text, "right")) return `${nodeLabel(design, node)} needs ${px(longestWord)} of width, and has ${px(w)}.`;
  if (height - h > slackOf(text, "bottom")) return `${nodeLabel(design, node)} needs ${px(height)} of height at its width, and has ${px(h)}.`;
  return null;
}

function crossingWarning(design: Design, crossings: Crossing[], box: PlacedNode, isScreen: boolean): string {
  const [{ part, edge }, ...others] = crossings as [Crossing, ...Crossing[]];
  const by = px(Math.max(...crossings.map((crossing) => crossing.by)));
  const [size, room, word] = isAcross(edge) ? [part.w, box.w, "wide"] : [part.h, box.h, "high"];
  const around = nodeLabel(design, box.node), label = nodeLabel(design, part.node);
  if (others.length) return `${label} and ${others.length} more go up to ${by} past the ${edge} edge of ${around}, which is ${px(room)} ${word}${isScreen ? " and cuts them off" : ""}.`;
  const cut = isScreen ? ", which cuts it off" : "";
  if (size > room) return `${label} is ${px(size)} ${word}, more than the ${px(room)} of ${around}${cut}.`;
  return `${label} goes ${by} past the ${edge} edge of ${around}${cut}.`;
}

const isPlacedByHand = (part: PlacedNode) => {
  const { position, transform, margin } = valuesOf(part);
  return position !== undefined || transform !== undefined || String(margin ?? "").includes("-");
};

const liesOutside = (part: PlacedNode, screen: PlacedNode) =>
  part.xInScreen >= screen.w || part.yInScreen >= screen.h || part.xInScreen + part.w <= 0 || part.yInScreen + part.h <= 0;

export function warningsIn(design: Design, screen: PlacedNode, measure: MeasureText): string[] {
  const warnings: string[] = [];

  function look(box: PlacedNode, cutter: PlacedNode | undefined, isTurned: boolean): void {
    const crossings = new Map<Edge, Crossing[]>();
    for (const part of box.children) {
      const { type, position, transform, overflow } = valuesOf(part);
      const misfit = type === "text" ? misfitOf(design, part, measure) : null;
      if (misfit) warnings.push(misfit);
      else if (position === "absolute" && transform === undefined && !isTurned && !cutter && liesOutside(part, screen)) {
        warnings.push(`${nodeLabel(design, part.node)} lies outside ${nodeLabel(design, screen.node)}, so nobody sees it.`);
        continue;
      } else if (!isPlacedByHand(part) && !(cutter && crossingOf(part, cutter))) {
        const crossing = crossingOf(part, box);
        if (crossing) crossings.set(crossing.edge, [...crossings.get(crossing.edge) ?? [], crossing]);
      }
      look(part, overflow === "hidden" ? part : cutter, isTurned || transform !== undefined);
    }
    for (const some of crossings.values()) warnings.push(crossingWarning(design, some, box, box === screen));
  }

  look(screen, undefined, false);
  return warnings;
}
