export type Point = [x: number, y: number];
export type Matrix = [a: number, b: number, c: number, d: number];

/** Face marks: each eye as a stroke between two points, the mouth's centre and width, the two blush centres. */
export interface FaceMarks {
  eyes: [Point, Point][];
  mouth: Point;
  mouthWidth: number;
  blush: Point[];
}

/** A mitten in the body's colour: a capsule from root to tip with half-width r; r 0 is tucked and draws nothing. */
export interface Hand {
  root: Point;
  tip: Point;
  r: number;
}

/** A body edge seen inside the body (a flap over the head, a folded ear), drawn at opacity `on`. */
export interface InnerLine {
  points: Point[];
  on: number;
}

/**
 * One drawing of the tako in frame pixels (128 wide, y down). Keys of one move have the same point counts in the same order,
 * so they blend point by point.
 */
export interface TakoKey {
  /** 216 points, clockwise, the centre line of the outline stroke. */
  outline: Point[];
  /** Where a worn item sits, and which way is up for it. */
  head: Point;
  up: Point;
  face: FaceMarks;
  /** 1 where the face shows, 0 where it is hidden. */
  faceOn: number;
  /** The halo: its points are `c + M (cos a, sin a)`. */
  ring: { c: Point; M: Matrix };
  /** Over 0.3 the halo starts to show over the body, fully from 0.7. */
  ringFront: number;
  /** The highlight's centre and radii. */
  shine: [x: number, y: number, rx: number, ry: number];
  shineOn: number;
  /** The darker inside of the hem when it faces us, 72 points; shrunk to a point when it does not. */
  inner: Point[];
  hands: Hand[];
  lines: InnerLine[];
  /** The hem wave's phase in leg spacings (0: a back leg at the middle). */
  hemPhase?: number;
  /** How much of the hem wave shows, 0..1; when missing it follows the key's tilt and hem opening. */
  hemShow?: number;
}
