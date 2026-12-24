export type SetupProblemCode =
  /** The browser isn't installed on this computer. */
  | "not-installed"
  /** A company rule keeps Developer mode off or extensions out. */
  | "blocked-by-organization"
  /** The person switched the extension off on the browser's extensions page. */
  | "switched-off-by-person"
  /** The person closed the window the extension was being added in. */
  | "window-closed"
  /** The browser didn't open a window. */
  | "no-window"
  /** The browser's extensions page or folder dialog isn't the one we know. */
  | "unknown-page"
  /** The browser took the folder, but its extension never reached the app. */
  | "not-connected";

export class SetupProblem extends Error {
  readonly code: SetupProblemCode;

  constructor(code: SetupProblemCode, options?: ErrorOptions & { detail?: string }) {
    super(options?.detail ? `${code}: ${options.detail}` : code, options);
    this.code = code;
  }
}
