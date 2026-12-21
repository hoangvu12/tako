export const TAKO_LOOK_IDS = [
  "plain", "halo", "shades", "moustache", "headphones",
  "smug", "worried", "wide-eyes", "star-eyes", "heart-eyes", "deadpan", "wink",
  "white-glasses", "glasses", "visor", "face-mask", "gentleman",
  "fang", "shark-teeth", "buck-teeth", "tongue-out", "cookie",
  "mic", "lightsticks", "laptop", "book", "mug", "sunflower",
  "neck-bow", "suit", "cape", "blanket", "shark-hood",
] as const;
export type TakoLookId = (typeof TAKO_LOOK_IDS)[number];

/** Looks every released version reads. Saved New bot defaults name only these: an older version refuses a whole
 * settings file whose defaults name a look it does not know. */
export const RELEASED_TAKO_LOOK_IDS: readonly TakoLookId[] = ["plain", "halo", "shades", "headphones"];

/** The pickers' headings in order, each with its looks in order. Every look is in exactly one. */
export const TAKO_LOOK_GROUPS = [
  { kind: "basics", looks: ["plain", "halo"] },
  { kind: "eyes", looks: ["smug", "worried", "wide-eyes", "star-eyes", "heart-eyes", "deadpan", "wink"] },
  { kind: "face", looks: ["shades", "moustache", "white-glasses", "glasses", "visor", "face-mask", "gentleman"] },
  { kind: "mouth", looks: ["fang", "shark-teeth", "buck-teeth", "tongue-out", "cookie"] },
  { kind: "holding", looks: ["mic", "lightsticks", "laptop", "book", "mug", "sunflower"] },
  { kind: "wearing", looks: ["headphones", "neck-bow", "suit", "cape", "blanket", "shark-hood"] },
] as const satisfies readonly { kind: string; looks: readonly TakoLookId[] }[];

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
