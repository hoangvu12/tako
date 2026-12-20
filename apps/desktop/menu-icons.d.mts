import type { PlaceColor } from "./place-look.mjs";

export declare const PLACE_COLOR_HEX: Readonly<Record<PlaceColor, string>>;
export declare function colorDotPng(hex: string, size: number, diameter?: number): string;
export declare function colorDotIcons<T extends { addRepresentation(options: { scaleFactor: number; dataURL: string }): void; isEmpty(): boolean }>(nativeImage: { createEmpty(): T }): (color: unknown) => T | null;
