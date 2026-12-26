export type MapComputerState = "starting" | "working" | "idle" | "asleep" | "off" | "problem";

/** A bot's own cloud computer; `id` is the bot's. */
export interface MapComputer {
  id: string;
  name: string;
  state: MapComputerState;
  /** `data` (base64) comes only when the caller does not already hold this version; the event stream carries turn frames. */
  frame?: { version: string; at: number; mime: string; source: "turn" | "map"; data?: string };
}

/** GET /api/computers/frames. `now` is the server's clock, for the age of each frame. */
export interface MapComputersPayload {
  configured: boolean;
  available: boolean;
  now: number;
  computers: MapComputer[];
}
