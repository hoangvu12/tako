import type { DesignVariables } from "../../../packages/shared/design/design.ts";
import { DESIGN_PROPERTIES, type DESIGN_VALUE_KINDS, type DesignProperty, type DesignValueKind } from "../../../packages/shared/design/properties.ts";
import { cssValue, type Stored } from "../../../packages/shared/design/values.ts";
import { usesVariables, withVariables } from "../../../packages/shared/design/variables.ts";
import { all, numberIn, split } from "../../../packages/shared/design-drawing/css/lengths.ts";
import { layerOf } from "../../../packages/shared/design-drawing/files.ts";
import { iconNamed } from "./icons.ts";
import { withNumbersApart } from "./svg-path.ts";
import { firstKnownFamily } from "./web-fonts.ts";

const URL_CALL = /^url\(\s*(?:"([^"]+)"|'([^']+)'|([^"'()\s]+))\s*\)$/s;

function imageLayer(text: string): Stored | null {
  const [, ...addresses] = URL_CALL.exec(text) ?? [];
  const address = addresses.find(Boolean);
  return address ? layerOf(address) : null;
}

function viewBox(text: string): Stored | null {
  const numbers = all(text.split(/[\s,]+/).map(numberIn));
  return numbers?.length === 4 && numbers[2]! > 0 && numbers[3]! > 0 ? numbers.join(" ") : null;
}

const READERS: Partial<Record<keyof typeof DESIGN_VALUE_KINDS, (text: string) => Stored | null>> = {
  font: firstKnownFamily,
  image: (text) => (text && !URL_CALL.test(text) ? text : null),
  imageLayer,
  icon: (text) => iconNamed(text)?.name ?? null,
  outline: withNumbersApart,
  viewBox,
};

/** The value as it is stored, `undefined` where CSS has a word for not setting it, and `null` when a Design doesn't support it. */
function stored(property: DesignProperty, value: unknown): Stored | undefined | null {
  const kind: DesignValueKind = DESIGN_PROPERTIES[property], read = typeof kind === "string" ? READERS[kind] : undefined;
  if (!read) return cssValue(property, value);
  return typeof value === "string" || typeof value === "number" ? read(String(value).trim()) : null;
}

export type StoredValue = typeof stored;

/** Named values stay in a value by name, once it is clear that they fit. */
export const storedWith = (variables: DesignVariables): StoredValue => (property, value) => {
  if (!usesVariables(value)) return stored(property, value);
  if (property === "fontFamily") {
    const family = split(value, ",").find((one) => firstKnownFamily(withVariables(one, variables))) ?? "";
    return usesVariables(family) ? family : firstKnownFamily(family);
  }
  return cssValue(property, withVariables(value, variables)) === null ? null : value.trim().replace(/\s+/g, " ");
};
