import type { PlaceColor } from "../../electron/place-look.mjs";

/** A place's colour names, as main saves them (environments.cjs ENTRY_COLORS); each skin tunes its own tone of each. */
const PLACE_COLORS: readonly PlaceColor[] = ["blue", "teal", "purple", "orange", "red", "yellow"];

export function cloudColor(value: unknown): PlaceColor | null {
  return PLACE_COLORS.includes(value as PlaceColor) ? value as PlaceColor : null;
}

/** The skin's tone for a saved colour; the fallback for none is the app's quiet control tone. */
export function cloudColorFill(value: unknown): string {
  const color = cloudColor(value);
  return color ? `var(--identity-${color})` : "var(--color-control)";
}
