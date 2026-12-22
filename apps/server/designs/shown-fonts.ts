import type { Design, DesignDifference } from "../../../packages/shared/design/design.ts";
import { plainDesignWithParts } from "../../../packages/shared/design/plain.ts";
import { chooseFonts, type SheetOf } from "../../../packages/shared/design-drawing/font-choice.ts";
import { DEFAULT_FONTS } from "../../../packages/shared/design-drawing/fonts.ts";
import { isPlacement } from "./parts.ts";

type Fonts = string | undefined;

function fontsFor([id, ...inner]: readonly string[], { fonts, changes }: DesignDifference): Fonts {
  if (id === undefined) return fonts;
  return changes?.[id] && fontsFor(inner, changes[id]);
}

function withFonts<Changed extends DesignDifference>([id, ...inner]: readonly string[], difference: Changed, chosen: Fonts): Changed {
  if (id === undefined) {
    const { fonts: _fonts, ...rest } = difference;
    return { ...rest, ...(chosen && { fonts: chosen }) } as Changed;
  }
  const { [id]: before = {}, ...others } = difference.changes ?? {};
  const after = withFonts(inner, before, chosen), changes = { ...others, ...(Object.keys(after).length && { [id]: after }) };
  const { changes: _changes, ...rest } = difference;
  return { ...rest, ...(Object.keys(changes).length && { changes }) } as Changed;
}

/** Fonts are chosen for the letters a text shows, so a text that differs in a placement, or takes a named value, can need others than the one it comes from. */
export function chooseShownFonts(design: Design, sheetOf: SheetOf): { changed: string[]; unread: string[] } {
  if (!design.parts && !design.variables) return chooseFonts(design, sheetOf);
  const { nodes } = design, plain = plainDesignWithParts(design), shown = { ...plain, nodes: { ...plain.nodes } };
  const { unread } = chooseFonts(shown, sheetOf);
  const changed = new Set<string>();

  /** The same text in the Shared part, which has its fonts already. */
  function inThePart(placement: string, inner: readonly string[]): string {
    const part = nodes[nodes[placement]!.part!]!;
    return (inner.length && !isPlacement(part) ? inner : [part.id, ...inner]).join("-");
  }

  for (const text of Object.values(shown.nodes)) {
    if (text.type !== "text") continue;
    const [id, ...inner] = text.id.split("-") as [string, ...string[]], node = nodes[id]!;
    const isSame = isPlacement(node) && shown.nodes[inThePart(id, inner)]?.fonts === text.fonts;
    const chosen = isSame ? undefined : text.fonts ?? (isPlacement(node) ? DEFAULT_FONTS : undefined);
    if (fontsFor(inner, node) === chosen) continue;
    nodes[id] = withFonts(inner, node, chosen);
    changed.add(id);
  }
  return { changed: [...changed], unread };
}
