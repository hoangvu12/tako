export type PlaceColor = "blue" | "teal" | "purple" | "orange" | "red" | "yellow";
export type PlaceSwatch = "blue" | "green" | "amber" | "rose" | "violet" | "slate";
/** The colour of the place a page shows, as that page sees it. */
export interface PlaceLook {
  name: string;
  color: PlaceColor | null;
  /** The swatch it is offered as; null for none (or a colour no swatch has). */
  swatch: PlaceSwatch | null;
}
export type PlaceColorOutcome = "saved" | "failed";
export declare function swatchOf(color: unknown): PlaceSwatch | null;
