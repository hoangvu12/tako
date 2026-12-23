import type { AppPointedRef } from "../app.ts";
import { clipped, POINT_LIMITS, type PointedElement } from "../app-frame/point.ts";
import type { ScreenPick, ScreenPickRef } from "../screen-pick.ts";
import type { Design, DesignNode } from "./design.ts";
import { plainDesign } from "./plain.ts";

/** A Screen or a part of one the person pointed at, with enough about it to say what it was once it is gone. */
export interface DesignPick {
  designId: string;
  /** The revision the person was looking at. */
  revision: number;
  /** The Screen's own id when they picked the whole Screen. */
  node: string;
  type: string;
  name: string;
  text: string;
  screen: { id: string; name: string };
  number?: number;
}

/** The Screens on the open Canvas while the person wrote, as they count them (POST /api/bots/:id/messages `inView`). */
export interface DesignInView {
  designId: string;
  revision: number;
  screens: string[];
}

/** What a send carries (POST /api/bots/:id/messages `pointed`). `number` is there when it isn't the pick's place in the list. */
export type Pointed = PointedElement | DesignPick | ScreenPick;

/** What the person's row keeps. */
export type PointedRef = AppPointedRef | DesignPick | ScreenPickRef;

export const PICK_NAME_CHARS = 80;

export const isDesignPick = (pointed: Pointed | PointedRef): pointed is DesignPick => "designId" in pointed;

const wordsIn = (design: Design, { type, text, children = [] }: DesignNode): string =>
  text ?? children.map((id) => wordsIn(design, design.nodes[id]!)).join(type === "text" ? "" : " ");

export function pickOf(stored: Design, id: string): DesignPick | null {
  const design = plainDesign(stored);
  if (!Object.hasOwn(design.nodes, id)) return null;
  const node = design.nodes[id]!;
  const parents = new Map(Object.values(design.nodes).flatMap((parent) => (parent.children ?? []).map((child) => [child, parent.id] as const)));
  let screen = id;
  while (parents.has(screen)) screen = parents.get(screen)!;
  return {
    designId: design.id, revision: design.revision, node: id, type: node.type,
    name: clipped(node.name, PICK_NAME_CHARS), text: clipped(wordsIn(design, node), POINT_LIMITS.text),
    screen: { id: screen, name: clipped(design.nodes[screen]!.name, PICK_NAME_CHARS) },
  };
}
