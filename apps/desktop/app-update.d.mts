/** `available`: a newer version was found; `progress` (0 to 1) while it downloads; `ready` once it waits for a restart */
export interface AppUpdateState {
  ready: string | null; available?: string | null; progress?: number | null;
  /** a check runs now; `failed`: the last one could not finish; `retrying`: a download try failed and the next waits */
  checking?: boolean; failed?: boolean; retrying?: boolean;
  /** "move": this mac runs a copy the updater can't replace (translocated, or on a disk image) until it is moved to Applications */
  blocked?: "move" | null;
  /** a newer version this app can't install by itself, and the link that downloads it (an installer, or the releases page) */
  manual?: { version: string; url: string } | null;
  /** main's word on how this app updates: "self" installs its own, "dev" runs from a code checkout, "notice" points at the download page */
  mode?: "self" | "dev" | "notice";
  /** the version this app updated to, until the window has said so once */
  updated?: string | null;
}
export interface AppUpdateBridge {
  state(): Promise<AppUpdateState>;
  /** downloads the newer version now (again, after a failed try); the version once ready, null when there is none */
  download?(): Promise<string | null>;
  /** restarts into the downloaded update now; false when none is waiting */
  restart(): Promise<boolean>;
  /** the "updated to" note was shown */
  seen?(): Promise<void>;
  /** opens the state's `manual` link, or the releases page */
  open?(): Promise<boolean>;
  /** moves the app to Applications and relaunches it from there; false (and the releases page opens) when it can't */
  move?(): Promise<boolean>;
  onState(cb: (state: AppUpdateState) => void): () => void;
}
export declare function assetIn(sums: string, name: string): { name: string; sha256: string } | null;
