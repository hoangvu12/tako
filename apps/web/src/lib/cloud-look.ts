import type { PlaceColor } from "../../../desktop/place-look.mjs";

const PLACE_COLORS: readonly PlaceColor[] = ["blue", "teal", "purple", "orange", "red", "yellow"];

export function cloudColor(value: unknown): PlaceColor | null {
  return PLACE_COLORS.includes(value as PlaceColor) ? value as PlaceColor : null;
}

export function cloudColorFill(value: unknown): string {
  const color = cloudColor(value);
  return color ? `var(--identity-${color})` : "var(--color-control)";
}
