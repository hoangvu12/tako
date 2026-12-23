/** A place the window can show, by its saved id (`local` for this computer). Names, colours and states only: never an
 * address. */
export interface RailPlace {
  id: string;
  name: string;
  color: import("./place-look.mjs").PlaceColor | null;
  /** This computer, or a server the person connected. */
  kind: "computer" | "server";
  active?: true;
  /** The swatch its circle shows. */
  paint?: { swatch: import("./place-look.mjs").PlaceSwatch | null };
  /** Remove from list forgets it on this computer (this app signs out of it there). */
  forget?: true;
  /** Theirs alone by its own word, so this computer's bots may move there: its menu offers Make … my home. */
  makeHome?: true;
}
/** ＋'s choices here: pasting a server's pairing link, typing its address on this computer's Settings. */
export interface RailAddChoices { link: boolean; address: boolean }
export interface RailState { places: RailPlace[]; add: RailAddChoices }
export declare const RAIL_MIN_PLACES: number;
export declare function railPlaces(input: { saved: { environments: any[]; activeId: string }; home?: string | null; offers?: (entry: any) => boolean }): RailPlace[];
