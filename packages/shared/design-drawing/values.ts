import type { DESIGN_PROPERTIES, DesignProperty } from "../design/properties.ts";
import type { Length, LengthOrAuto } from "./css/lengths.ts";

interface Stored {
  size: LengthOrAuto;
  offset: LengthOrAuto;
  limit: Length;
  length: number;
  number: number;
  share: number;
  whole: number;
  count: number;
  weight: number;
  lineHeight: number | `${number}px`;
  spacing: number | `${number}em`;
  lengths: number | string;
  margins: number | string;
  gaps: number | string;
  corners: number | string;
  ratio: number | string;
  span: number | string;
}

type ValueOf<Kind> = Kind extends keyof Stored ? Stored[Kind] : Kind extends readonly (infer Word)[] ? Word : string;

export type DesignValues = { -readonly [Property in DesignProperty]?: ValueOf<(typeof DESIGN_PROPERTIES)[Property]> };
