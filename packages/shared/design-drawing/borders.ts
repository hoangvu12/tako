import type { Path, PathBuilder } from "canvaskit-wasm";
import type { Box } from "./boxes.ts";
import type { Border } from "./css/border.ts";
import type { Pen } from "./pen.ts";
import { rounded, shrunk, type Four, type Point, type Shape } from "./shapes.ts";

/** Skia leaves out a dot that starts exactly where its line ends. */
const LAST_DOT = 0.001;

const isDots = ({ style, width }: Border) => style === "dotted" && width >= 3;

/** As browsers do it: a dash is two or three times as long as it is wide, and the gaps stretch until a whole number fits. */
function dashesOf(border: Border, length: number, closed: boolean): number[] | null {
  const { style, width } = border;
  const dash = style === "dotted" ? width : width * (width >= 3 ? 2 : 3), gap = style === "dotted" ? width : width * (width >= 3 ? 1 : 2);
  if (length <= dash * 2) return isDots(border) ? [0, dash * 2] : null;
  const gapFor = (dashes: number) => (length - dashes * dash) / Math.max(1, closed ? dashes : dashes - 1);
  const fewer = Math.max(2, Math.floor((closed ? length : length + gap) / (dash + gap)));
  const [wide, tight] = [gapFor(fewer), gapFor(fewer + 1)];
  const best = tight <= 0 || Math.abs(wide - gap) < Math.abs(tight - gap) ? wide : tight;
  return isDots(border) ? [0, best + width - LAST_DOT] : [dash, best];
}

const isSame = (one: Border | null, other: Border | null) => one?.width === other?.width && one?.style === other?.style && one?.color === other?.color;

const ALL_FOUR = [0, 1, 2, 3];

function turnAt({ x, y, w, h, corners }: Shape, corner: number): [from: Point, past: Point, to: Point] {
  const [across, down] = corners[corner % 4]!, right = x + w, bottom = y + h;
  switch (corner % 4) {
    case 0: return [[x, y + down], [x, y], [x + across, y]];
    case 1: return [[right - across, y], [right, y], [right, y + down]];
    case 2: return [[right, bottom - down], [right, bottom], [right - across, bottom]];
    default: return [[x + across, bottom], [x, bottom], [x, bottom - down]];
  }
}

function addTurn(builder: PathBuilder, [from, past, to]: [Point, Point, Point]): void {
  builder.lineTo(...from);
  if (String(from) !== String(to)) builder.conicTo(...past, ...to, Math.SQRT1_2);
}

/** Browsers count dashes from the end of the top left corner on. */
function addRounded(builder: PathBuilder, shape: Shape): void {
  builder.moveTo(...turnAt(shape, 0)[2]);
  for (const corner of [1, 2, 3, 4]) addTurn(builder, turnAt(shape, corner));
  builder.close();
}

function addSidesFrom(builder: PathBuilder, { outer, inner, sides }: Box, first: number): void {
  const corners = [first];
  for (let side = first; sides[side % 4]?.width; side += 1) corners.push(side + 1);
  builder.moveTo(...turnAt(outer, first)[0]);
  for (const corner of corners) addTurn(builder, turnAt(outer, corner));
  for (const corner of corners.reverse()) addTurn(builder, turnAt(inner, corner).reverse() as [Point, Point, Point]);
  builder.close();
}

export function drawBorder({ CK, canvas, isOpaque, withPaint, kept }: Pen, box: Box): void {
  const { outer, inner, sides } = box;
  const drawn = sides.filter((side) => side !== null);
  const { x, y, w, h } = outer;
  const widths = sides.map((side) => side?.width ?? 0) as Four;
  const isRounded = outer.corners.some(([across]) => across > 0);

  function withPath(shape: (builder: PathBuilder) => void, use: (path: Path) => void): void {
    const builder = new CK.PathBuilder();
    shape(builder);
    const path = builder.detach();
    builder.delete();
    use(path);
    path.delete();
  }

  const withPoints = (points: Point[], use: (path: Path) => void) => withPath((builder) => builder.addPolygon(points.flat(), false), use);
  const withMiddle = (use: (path: Path) => void) => withPath((builder) => addRounded(builder, shrunk(outer, widths.map((width) => width / 2) as Four)), use);

  function lengthOf(path: Path): number {
    const contours = new CK.ContourMeasureIter(path, false, 1);
    const contour = contours.next();
    const length = contour?.length() ?? 0;
    contour?.delete();
    contours.delete();
    return length;
  }

  function stroke(border: Border, path: Path, length: number, closed: boolean): void {
    withPaint((paint) => {
      paint.setColor(CK.parseColorString(border.color));
      paint.setStyle(CK.PaintStyle.Stroke);
      paint.setStrokeWidth(border.width);
      if (isDots(border)) paint.setStrokeCap(CK.StrokeCap.Round);
      const dashes = dashesOf(border, length, closed);
      if (dashes) {
        const effect = CK.PathEffect.MakeDash(dashes);
        paint.setPathEffect(effect);
        effect.delete();
      }
      canvas.drawPath(path, paint);
    });
  }

  const fill = ({ color }: Border) => withPaint((paint) => {
    paint.setColor(CK.parseColorString(color));
    if (widths.every(Boolean)) canvas.drawDRRect(rounded(outer), rounded(inner), paint);
    else withPath((builder) => ALL_FOUR.filter((side) => widths[side] && !widths[(side + 3) % 4]).forEach((side) => addSidesFrom(builder, box, side)), (path) => canvas.drawPath(path, paint));
  });

  function mitredPartOf(side: number): Point[] {
    const [top, right, bottom, left] = widths;
    const deep = Math.min(w / (left + right || 1), h / (top + bottom || 1));
    const corners: Four<Point> = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    const inwards: Four<Point> = [[left, top], [-right, top], [-right, -bottom], [left, -bottom]];
    const inside = (corner: number): Point => [corners[corner]![0] + inwards[corner]![0] * deep, corners[corner]![1] + inwards[corner]![1] * deep];
    const next = (side + 1) % 4;
    return [corners[side]!, corners[next]!, inside(next), inside(side)];
  }

  function straight(border: Border, side: number): void {
    const half = border.width / 2, inset = isDots(border) ? half : 0;
    const lines: Four<[Point, Point]> = [
      [[x + inset, y + half], [x + w - inset, y + half]], [[x + w - half, y + inset], [x + w - half, y + h - inset]],
      [[x + inset, y + h - half], [x + w - inset, y + h - half]], [[x + half, y + inset], [x + half, y + h - inset]],
    ];
    withPoints(lines[side]!, (path) => stroke(border, path, side % 2 ? h : w, false));
  }

  if (drawn.every((side) => side.style === "solid" && side.color === drawn[0]!.color)) return fill(drawn[0]!);
  const areAlike = sides.every((side) => isSame(side, sides[0]));
  if (areAlike && isRounded) return withMiddle((path) => stroke(drawn[0]!, path, lengthOf(path), true));
  if (areAlike && isOpaque(drawn[0]!.color)) return sides.forEach((border, side) => straight(border!, side));
  for (const [side, border] of sides.entries()) {
    if (!border) continue;
    withPoints(mitredPartOf(side), (part) => kept(() => canvas.clipPath(part, CK.ClipOp.Intersect, true), () => {
      if (border.style === "solid") fill(border);
      else if (isRounded) withMiddle((path) => stroke(border, path, lengthOf(path), true));
      else straight(border, side);
    }));
  }
}
