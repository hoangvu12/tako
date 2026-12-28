import type { Point, Size } from "@/mobile/viewers/image-gesture";
import { IMAGE_MAX_BYTES } from "../../../../packages/shared/upload-limits";
import { readsAsAttachment } from "./composer-attachments";

const COLOURS = ["#3a96dd", "#9b59b6", "#27ae60", "#f2994a", "#00b8a9", "#db4486", "#eb5757", "#aaaf12"] as const;
const MAX_MARKS = 64;
const LONGEST_SIDE = 2048;
const UNSCALED_SIDE = 600;
const ROOM_FOR_BADGES = 320;
export const NOTE_LIMIT = 280;
export const BADGE = 22;
export const LINE_WIDTH = 2.5;
export const LINE_ALPHA = 0.92;
export const BOX_FILL_ALPHA = 0.08;
const BOX_ALPHA = 0.7;

type PinShape = Point & { kind: "pin" };
type BoxShape = Point & Size & { kind: "box" };
type LineShape = { kind: "line"; points: readonly Point[] };
export type MarkShape = PinShape | BoxShape | LineShape;

interface Placed { id: number; colour: string }
export type NotedMark = (PinShape | BoxShape) & Placed & { note: string };
export type LineMark = LineShape & Placed & { run: number };
export type Mark = NotedMark | LineMark;

export interface Drawing {
  marks: readonly Mark[];
  nextId: number;
  coloursUsed: number;
}

export const EMPTY_DRAWING: Drawing = { marks: [], nextId: 1, coloursUsed: 0 };

export const isNoted = (mark: Mark): mark is NotedMark => mark.kind !== "line";
export const isKept = (mark: Mark): boolean => !isNoted(mark) || Boolean(mark.note.trim());
export const isFull = (drawing: Drawing): boolean => drawing.marks.length >= MAX_MARKS;

export function nextColour({ marks, coloursUsed }: Drawing, kind: Mark["kind"]): string {
  const last = marks.at(-1);
  return kind === "line" && last?.kind === "line" ? last.colour : COLOURS[coloursUsed % COLOURS.length]!;
}

export function placeMark(drawing: Drawing, shape: MarkShape): Drawing {
  const kept = { ...drawing, marks: drawing.marks.filter(isKept) };
  if (isFull(kept)) return kept;
  const placed = { id: kept.nextId, colour: nextColour(kept, shape.kind) };
  const last = kept.marks.at(-1);
  const joinsLine = shape.kind === "line" && last?.kind === "line";
  return {
    marks: [...kept.marks, shape.kind === "line" ? { ...shape, ...placed, run: joinsLine ? last.run : placed.id } : { ...shape, ...placed, note: "" }],
    nextId: kept.nextId + 1,
    coloursUsed: kept.coloursUsed + (joinsLine ? 0 : 1),
  };
}

export function writeNote(drawing: Drawing, id: number, note: string): Drawing {
  return { ...drawing, marks: drawing.marks.map((mark) => mark.id === id && isNoted(mark) ? { ...mark, note } : mark) };
}

export function removeMarks(drawing: Drawing, ids: readonly number[]): Drawing {
  return { ...drawing, marks: drawing.marks.filter((mark) => !ids.includes(mark.id)) };
}

export type Edit = { kind: "note"; mark: NotedMark; number: number; ids: number[] } | { kind: "drawing"; run: number; colour: string; ids: number[] };

export function editsOf(marks: readonly Mark[]): Edit[] {
  const edits: Edit[] = [];
  let number = 0;
  for (const mark of marks) {
    const last = edits.at(-1);
    if (isNoted(mark)) edits.push({ kind: "note", mark, number: ++number, ids: [mark.id] });
    else if (last?.kind === "drawing" && last.run === mark.run) last.ids.push(mark.id);
    else edits.push({ kind: "drawing", run: mark.run, colour: mark.colour, ids: [mark.id] });
  }
  return edits;
}

const tagsAsWords = (note: string): string =>
  note.split("\n").reduce((words, line) => `${words}${readsAsAttachment(line) ? " " : "\n"}${line}`);

export function notesText(marks: readonly Mark[]): string {
  return marks.filter(isNoted).map(({ note }, index) => `${index + 1}. ${tagsAsWords(note.trim())}`).join("\n");
}

export const inkScale = (picture: Size): number => Math.max(1, Math.min(picture.w, picture.h) / UNSCALED_SIDE);

export function linePath(points: readonly Point[], picture: Size): string {
  const [first, ...rest] = points.map(({ x, y }) => ({ x: x * picture.w, y: y * picture.h }));
  if (!first) return "";
  const last = rest.at(-1);
  if (!last) return `M${first.x} ${first.y}l0 0`;
  const curves = rest.slice(0, -1).map((point, index) => {
    const next = rest[index + 1]!;
    return `Q${point.x} ${point.y} ${(point.x + next.x) / 2} ${(point.y + next.y) / 2}`;
  });
  return `M${first.x} ${first.y}${curves.join("")}L${last.x} ${last.y}`;
}

export function badgeCorner(mark: NotedMark, picture: Size, badge: number): Point {
  const edge = (mark.kind === "box" ? mark.x + mark.w : mark.x) * picture.w;
  return { x: Math.max(0, Math.min(edge, picture.w - badge)), y: Math.max(0, mark.y * picture.h - badge) };
}

const hexAlpha = (colour: string, alpha: number): string => `${colour}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;

function paintLine(pen: CanvasRenderingContext2D, mark: LineMark, picture: Size, ink: number): void {
  pen.save();
  pen.strokeStyle = hexAlpha(mark.colour, LINE_ALPHA);
  pen.lineWidth = LINE_WIDTH * ink;
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.stroke(new Path2D(linePath(mark.points, picture)));
  pen.restore();
}

function paintBox(pen: CanvasRenderingContext2D, mark: BoxShape & Placed, picture: Size, ink: number): void {
  const outline = new Path2D();
  outline.roundRect(mark.x * picture.w, mark.y * picture.h, mark.w * picture.w, mark.h * picture.h, 2 * ink);
  pen.save();
  pen.globalAlpha = BOX_ALPHA;
  pen.fillStyle = hexAlpha(mark.colour, BOX_FILL_ALPHA);
  pen.fill(outline);
  pen.strokeStyle = mark.colour;
  pen.lineWidth = ink;
  pen.setLineDash([3 * ink, 2 * ink]);
  pen.stroke(outline);
  pen.restore();
}

const badgeFont = (ink: number, family: string): string => `600 ${12 * ink}px ${family}`;

function paintBadge(pen: CanvasRenderingContext2D, mark: NotedMark, number: number, picture: Size, ink: number, fontFamily: string): void {
  const size = BADGE * ink;
  const corner = badgeCorner(mark, picture, size);
  const bubble = new Path2D();
  bubble.roundRect(corner.x, corner.y, size, size, [11 * ink, 11 * ink, 11 * ink, 2 * ink]);
  pen.save();
  pen.shadowColor = "rgba(0, 0, 0, 0.22)";
  pen.shadowBlur = 2 * ink;
  pen.shadowOffsetY = ink;
  pen.strokeStyle = "#ffffff";
  pen.lineWidth = 4 * ink;
  pen.stroke(bubble);
  pen.restore();
  pen.fillStyle = mark.colour;
  pen.fill(bubble);
  pen.fillStyle = "#ffffff";
  pen.font = badgeFont(ink, fontFamily);
  pen.textAlign = "center";
  const { actualBoundingBoxAscent: height } = pen.measureText("1");
  pen.fillText(String(number), corner.x + size / 2, corner.y + (size + height) / 2);
}

const encoded = (canvas: HTMLCanvasElement, type: string): Promise<Blob> => new Promise((resolve, reject) =>
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("the picture could not be painted")), type, 0.92));

export async function paintedPicture(shown: HTMLImageElement, name: string, natural: Size, marks: readonly Mark[]): Promise<File> {
  const enlarged = Math.max(1, ROOM_FOR_BADGES / Math.min(natural.w, natural.h));
  const scale = Math.min(enlarged, LONGEST_SIDE / Math.max(natural.w, natural.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(natural.w * scale));
  canvas.height = Math.max(1, Math.round(natural.h * scale));
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("the picture could not be painted");
  const size = { w: canvas.width, h: canvas.height };
  const ink = inkScale(size);
  pen.imageSmoothingEnabled = scale < 1;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(shown, 0, 0, size.w, size.h);
  const { fontFamily } = getComputedStyle(document.body);
  await document.fonts.load(badgeFont(ink, fontFamily));
  for (const mark of marks) {
    if (mark.kind === "line") paintLine(pen, mark, size, ink);
    else if (mark.kind === "box") paintBox(pen, mark, size, ink);
  }
  marks.filter(isNoted).forEach((mark, index) => paintBadge(pen, mark, index + 1, size, ink, fontFamily));
  const png = await encoded(canvas, "image/png");
  const blob = png.size > IMAGE_MAX_BYTES ? await encoded(canvas, "image/jpeg") : png;
  const stem = name.replace(/\.[^.]+$/, "").replace(/-marked-up$/, "");
  return new File([blob], `${stem}-marked-up.${blob.type === "image/png" ? "png" : "jpg"}`, { type: blob.type });
}
