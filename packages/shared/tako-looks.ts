/** Looks every released version reads. Saved New bot defaults name only these: an older version refuses a whole
 * settings file whose defaults name a look it does not know. */
export const RELEASED_TAKO_LOOK_IDS = [
  "plain", "halo", "top-hat", "bowler", "cowboy", "party-hat", "wizard", "santa",
  "beanie", "chef", "crown", "tiara", "grad-cap", "beret", "propeller", "straw-hat",
  "bow", "flower", "sprout", "leaf", "mushroom", "antenna", "feelers", "antlers",
  "horns", "unicorn", "bunny-ears", "shark-fin", "spikes", "flame", "curl", "buns",
  "headphones", "star", "heart", "moon", "bolt", "candle", "umbrella", "balloon",
  "flag", "wings", "planet", "cloud", "cherry", "drop", "note", "wind-up-key",
  "shades",
] as const;
export const TAKO_LOOK_IDS = [...RELEASED_TAKO_LOOK_IDS, "moustache"] as const;
export type TakoLookId = (typeof TAKO_LOOK_IDS)[number];

export const DEFAULT_TAKO_LOOK: TakoLookId = "plain";

/** Runtime-safe read of an untrusted persisted or streamed look id. */
export function takoLookId(value: unknown): TakoLookId {
  return (TAKO_LOOK_IDS as readonly unknown[]).includes(value) ? (value as TakoLookId) : DEFAULT_TAKO_LOOK;
}

export const TAKO_BODY_IDS = ["regular", "tall", "squat", "ball", "tiny", "big"] as const;
export type TakoBodyId = (typeof TAKO_BODY_IDS)[number];

export const DEFAULT_TAKO_BODY: TakoBodyId = "regular";

export function takoBodyId(value: unknown): TakoBodyId {
  return (TAKO_BODY_IDS as readonly unknown[]).includes(value) ? (value as TakoBodyId) : DEFAULT_TAKO_BODY;
}
