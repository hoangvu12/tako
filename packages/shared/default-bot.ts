import type { HelperFollowupField } from "./helper-followup.ts";
import type { TakoColor } from "./wire.ts";

/** Tako: every person's built-in helper. A new install's first bot (its Chief of Staff too); an existing place or
 * person without one is given one once. It can be renamed and recoloured and hidden from the sidebar;
 * it is deleted or archived only once it is not the Chief of Staff and another bot remains, and is never made again. */
export const DEFAULT_BOT_NAME = "tako";
export const DEFAULT_BOT_COLOR: TakoColor = "chrome";

export interface DefaultBotFields {
  /** This bot is its place's Tako. Deleted or archived only while it is not the
   * Chief of Staff and another bot remains. */
  defaultBot?: object;
  /** Settings → Models "Show Tako in the sidebar" is off: the bot keeps working, only its sidebar row is gone. */
  sidebarHidden?: boolean;
  /** Its person has seen Tako's first-launch welcome here and chose Add or Not now. */
  welcomed?: boolean;
}

export interface HelperIntroField extends HelperFollowupField {
  /** Tako's introduction. Clients that know it say it in the viewer's language with example asks; `text` is the
   * English fallback the model and older clients read. */
  helperIntro?: true;
}

