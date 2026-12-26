export type Point = [x: number, y: number];
export type Matrix = [a: number, b: number, c: number, d: number];

export interface FaceMarks {
  eyes: [Point, Point][];
  mouth: Point;
  mouthWidth: number;
  blush: Point[];
}

export interface Hand {
  root: Point;
  tip: Point;
  r: number;
}

export interface InnerLine {
  points: Point[];
  on: number;
}

export interface TakoKey {
  outline: Point[];
  /** Where a worn item sits, and which way is up for it. */
  head: Point;
  up: Point;
  face: FaceMarks;
  faceOn: number;
  ring: { c: Point; M: Matrix };
  ringFront: number;
  shine: [x: number, y: number, rx: number, ry: number];
  shineOn: number;
  inner: Point[];
  hands: Hand[];
  lines: InnerLine[];
  hemPhase?: number;
  hemShow?: number;
}
