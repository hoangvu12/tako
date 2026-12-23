export const SCREEN_PICK_LIMITS = { name: 200, address: 2048, words: 4000 } as const;

/** Something on the person's own screen they pointed at, in the words its program gives it. "" is a field it has nothing for. */
export interface ScreenPick {
  source: "screen";
  app: string;
  window: string;
  page: string;
  url: string;
  /** What it is ("button"), or "area" for a box the person dragged. */
  kind: string;
  label: string;
  value: string;
  link: string;
  text: string;
  selection: string;
  /** The file name of the picture of it among the message's attachments; "" when none came along. */
  picture: string;
  number?: number;
}

/** What the person's row keeps of a ScreenPick. */
export type ScreenPickRef = Pick<ScreenPick, "source" | "app" | "label" | "number">;

export const isScreenPick = <T extends object>(pointed: T): pointed is Extract<T, { source: "screen" }> => "source" in pointed;
