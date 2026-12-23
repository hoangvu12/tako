import { describe, expect, it } from "vite-plus/test";
import { EMPTY_DRAWING, editsOf, isFull, notesText, placeMark, removeMarks, writeNote, type Drawing, type MarkShape } from "./picture-marks";

const pin: MarkShape = { kind: "pin", x: 0.5, y: 0.5 };
const line: MarkShape = { kind: "line", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] };
const noted = (drawing: Drawing, note: string) => writeNote(placeMark(drawing, pin), drawing.nextId, note);

describe("marks on a picture", () => {
  it("numbers the notes in order, closing the gap when one is removed", () => {
    const three = ["greener", "bigger photo", "shorter"].reduce(noted, EMPTY_DRAWING);
    expect(notesText(three.marks)).toBe("1. greener\n2. bigger photo\n3. shorter");
    expect(notesText(removeMarks(three, [1]).marks)).toBe("1. bigger photo\n2. shorter");
  });

  it("drops a mark left without a note as soon as the next one is placed", () => {
    const left = placeMark(EMPTY_DRAWING, pin);
    expect(notesText(noted(left, "second").marks)).toBe("1. second");
  });

  it("lists lines drawn one after another as one edit in one colour, which a note between them ends", () => {
    const drawing = placeMark(noted(placeMark(placeMark(EMPTY_DRAWING, line), line), "note"), line);
    expect(editsOf(drawing.marks).map(({ kind, ids }) => [kind, ids])).toEqual([["drawing", [1, 2]], ["note", [3]], ["drawing", [4]]]);
    expect(drawing.marks[0]!.colour).toBe(drawing.marks[1]!.colour);
    expect(drawing.marks[3]!.colour).not.toBe(drawing.marks[0]!.colour);
  });

  it("keeps lines from before and after a note two edits when the note is removed", () => {
    const drawing = placeMark(noted(placeMark(EMPTY_DRAWING, line), "note"), line);
    expect(editsOf(removeMarks(drawing, [2]).marks).map(({ kind, ids }) => [kind, ids])).toEqual([["drawing", [1]], ["drawing", [3]]]);
  });

  it("takes 64 marks and no more", () => {
    const full = Array.from({ length: 64 }, (_, n) => `note ${n}`).reduce(noted, EMPTY_DRAWING);
    expect(isFull(full)).toBe(true);
    expect(placeMark(full, line).marks).toHaveLength(64);
  });
});
