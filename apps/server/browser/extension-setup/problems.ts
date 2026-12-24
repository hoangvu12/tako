import type { StableBrowser } from "./browsers.ts";

type Told = (browser: StableBrowser, folder: string) => string;

/** What the bot is told, with what the person can do by hand. */
const TOLD = {
  /** A company rule keeps Developer mode off or extensions out. */
  "blocked-by-organization": ({ called }) => `A rule of the person's organization keeps Tako's extension out of ${called}, so you can't work in that browser. Only whoever manages this computer can change the rule.`,
  "switched-off-by-person": ({ called, extensionsPage }) => `The person switched Tako's extension off in ${called}. If they want you to work there, they can switch Tako on again at ${extensionsPage}.`,
  /** The person closed the window the extension was being added in. */
  "window-closed": ({ called }) => `The window in which Tako was adding its extension to ${called} was closed, so the extension isn't there. Ask the person whether you may try again.`,
  "no-window": ({ called }) => `${called} opened no window, so Tako couldn't add its extension. Ask the person to open ${called}, then try again.`,
  /** The browser's extensions page or folder dialog isn't the one we know. */
  "unknown-page": ({ called, extensionsPage }, folder) => `Tako couldn't add its extension to ${called} by itself. The person can do it: open ${extensionsPage}, switch on Developer mode, click "Load unpacked" and choose the folder ${folder}. Then try again.`,
  /** The browser took the folder, but its extension never reached the app. */
  "not-connected": ({ called }) => `${called} took Tako's extension, but the extension didn't answer, so it was removed again. Ask the person to restart ${called}, then try again.`,
} satisfies Record<string, Told>;

export type SetupProblemCode = keyof typeof TOLD;

export class SetupProblem extends Error {
  readonly code: SetupProblemCode;

  constructor(code: SetupProblemCode, options?: ErrorOptions) {
    super(code, options);
    this.code = code;
  }
}

export const toldToBot = (code: SetupProblemCode, browser: StableBrowser, folder: string): string => TOLD[code](browser, folder);

export const OTHER_DEFAULT_BROWSER = "The person's default browser on this computer isn't Chrome, Edge or Brave, and you can work only in one of those. Ask the person to make one of them the default browser in Windows' settings, then try again.";
