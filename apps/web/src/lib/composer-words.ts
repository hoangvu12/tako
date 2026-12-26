export type ComposerWords = { x: number; y: number; w: number; h: number; size: number };

let latest: ComposerWords | null = null;

export function noteComposerWords(words: ComposerWords | null): void {
  latest = words && [words.x, words.y, words.w, words.h, words.size].every(Number.isFinite) && words.w > 0 && words.h > 0 ? words : null;
}

export function composerWords(): ComposerWords | null {
  return latest;
}

type Rect = { x: number; y: number; w: number; h: number };
export type FlightSpring = { stiffness: number; damping: number; delay?: number };
export type FlightTarget = { bubble: Rect; text: Rect; radii: number[]; ground: string; ink: string; fontSize: number; lineHeight: number; duration: number; spring: FlightSpring; across: FlightSpring; reduced: boolean };
export type FlightGlide = { duration: number; curve: number[]; at: number };
export type SendFlyer = {
  fly(target: FlightTarget): Promise<number | null>;
  shift(id: number, dx: number, dy: number, glide: FlightGlide): void;
  end(id: number): void;
  plan(target: FlightTarget | null): void;
  drop(): void;
};

let flyer: SendFlyer | null = null;
const landings = new Map<number, () => void>();

export function setSendFlyer(next: SendFlyer | null): void {
  flyer = next;
}

export function sendFlyer(): SendFlyer | null {
  return flyer;
}

export function onFlightLanded(id: number, run: () => void): void {
  landings.set(id, run);
}

export function flightLanded(id: number): void {
  const run = landings.get(id);
  landings.delete(id);
  run?.();
}
