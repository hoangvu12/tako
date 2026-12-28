/** One monitor of a Device, left to right as Windows places them. */
export interface DeviceDisplay {
  id: string;
  width: number;
  height: number;
}

/** The two ends' own Tailscale addresses, as the device link saw them. */
export interface ScreenPath {
  viewer: string;
  watched: string;
}

/** `POST /api/screens/:device/open`. `off`: the Device's switch is off. */
export type ScreenOpened = { path: ScreenPath } & (
  | { state: "ready"; displays: DeviceDisplay[] }
  | { state: "locked" }
  | { state: "off" }
);

/** `POST /api/screens/:device/still`: a picture too small to read, as a data URL. */
export interface ScreenStill {
  image: string | null;
}

/** `POST /api/screens/:device/watch`: WebRTC session descriptions. The viewer makes up `id`. */
export interface ScreenWatch {
  id: string;
  display: string;
  offer: string;
}
export interface ScreenWatching {
  answer: string;
}

/** `POST /api/screens/:device/stop`: ends the watch with this id, also one that has yet to arrive. */
export type ScreenStop = Pick<ScreenWatch, "id">;

/** `GET /api/screens/:device/sharing` reads the switch, `POST` with `on` turns it. */
export interface ScreenSharing {
  on: boolean;
  /** False when the switch holds only until the app there restarts, because it couldn't be written down. */
  saved: boolean;
}

export type ScreenControlRefusal = "admin" | "prompt";
export type ScreenEnd = "stopped-there" | "locked" | "asleep" | "display" | "replaced" | "off" | "app-closed" | "lost" | "path" | "failed";

/** One mouse or keyboard action. Positions are 0 to 1 across the picture, buttons as in `MouseEvent.button`, keys as
 * Windows virtual-key codes. */
export type ScreenInput =
  | { move: [x: number, y: number] }
  | { button: number; down: boolean; at: [x: number, y: number] }
  | { wheel: [x: number, y: number] }
  | { key: number; down: boolean }
  | { text: string };

export type ViewerMessage = { ping: true } | { stop: true } | { control: boolean } | { input: ScreenInput };
export type WatchedMessage =
  | { pong: true }
  | { ended: ScreenEnd }
  | { control: "on" | "off"; because?: "person" | "failed" }
  | { refused: ScreenControlRefusal | null }
  | { displays: DeviceDisplay[] };
