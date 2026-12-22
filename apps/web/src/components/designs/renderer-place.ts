import type { DesignBox } from "./renderer";

export interface PixelSize { width: number; height: number }

export interface Place { x: number; y: number; scale: number }

export const LARGEST_SMALL_PICTURE_SCALE = 0.25;

export const touch = (a: DesignBox, b: DesignBox): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const areaShown = ({ x, y, scale }: Place, { width, height }: PixelSize): DesignBox =>
  ({ x: -x / scale, y: -y / scale, w: width / scale, h: height / scale });
