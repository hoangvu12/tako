import type { GridPlacement, GridTemplateComponent, Line, MaxTrackSizingFunction, MinTrackSizingFunction, TrackSizingFunction } from "taffy-layout/wasm";
import { all, callIn, lengthIn, numberIn, split } from "./lengths.ts";

export type Tracks = GridTemplateComponent[];

const WORDS = ["auto", "min-content", "max-content"] as const;

function smallestIn(text: string): MinTrackSizingFunction | null {
  return WORDS.find((word) => word === text) ?? lengthIn(text, { percent: true });
}

function largestIn(text: string): MaxTrackSizingFunction | null {
  const shares = text.endsWith("fr") ? numberIn(text.slice(0, -2)) : null;
  return shares !== null && shares >= 0 ? `${shares}fr` : smallestIn(text);
}

function trackIn(text: string): TrackSizingFunction | null {
  const call = callIn(text);
  if (call && (call.name !== "minmax" || call.args.length !== 2)) return null;
  const min = smallestIn(call ? call.args[0]! : text.endsWith("fr") ? "auto" : text), max = largestIn(call ? call.args[1]! : text);
  return min !== null && max !== null ? { min, max } : null;
}

const MOST_TRACKS = 1_000;

function componentIn(text: string): GridTemplateComponent | null {
  const call = callIn(text);
  if (call?.name !== "repeat") return trackIn(text);
  const [times = "", list = ""] = call.args.length === 2 ? call.args : [];
  const count = times === "auto-fill" || times === "auto-fit" ? times : Number(times);
  const tracks = all(split(list, " ").map(trackIn));
  if (!tracks || (typeof count === "number" && !(Number.isInteger(count) && count > 0 && count * tracks.length <= MOST_TRACKS))) return null;
  return { count, tracks };
}

const fixed = (size: MaxTrackSizingFunction) => (typeof size === "number" || size.endsWith("%")) && parseFloat(String(size)) >= 1;
const asManyAsFit = (track: GridTemplateComponent) => "count" in track && typeof track.count === "string";

/** CSS takes one "auto-fill" or "auto-fit", and then only sizes it can count with: each at least 1 pixel or percent somewhere. */
export function tracksIn(text: string): Tracks | null {
  const tracks = all(split(text, " ").map(componentIn));
  if (!tracks?.some(asManyAsFit)) return tracks;
  const countable = tracks.flatMap((track) => ("count" in track ? track.tracks : track)).every(({ min, max }) => fixed(min) || fixed(max));
  return countable && tracks.filter(asManyAsFit).length === 1 ? tracks : null;
}

const trackText = ({ min, max }: TrackSizingFunction): string => {
  const [least, most] = [min, max].map((size) => (typeof size === "number" ? `${size}px` : size));
  return least === most || (min === "auto" && most!.endsWith("fr")) ? most! : `minmax(${least}, ${most})`;
};

export const tracksText = (tracks: Tracks): string =>
  tracks.map((track) => ("count" in track ? `repeat(${track.count}, ${track.tracks.map(trackText).join(" ")})` : trackText(track))).join(" ");

function endIn(text: string): GridPlacement | null {
  if (text === "auto") return text;
  const [, spans, number] = /^(span )?(-?\d{1,3})$/.exec(text) ?? [];
  const line = Number(number);
  if (!line || (spans && line < 0)) return null;
  return spans ? { span: line } : line;
}

export function gridSpanIn(text: string): Line<GridPlacement> | null {
  const [start, end = "auto", ...more] = split(text, "/").map(endIn);
  return more.length || !start || !end ? null : { start, end };
}

export function gridSpanText({ start, end }: Line<GridPlacement>): string | number {
  const text = (line: GridPlacement) => (typeof line === "object" && "span" in line ? `span ${line.span}` : String(line));
  if (end !== "auto") return `${text(start)} / ${text(end)}`;
  return typeof start === "number" ? start : text(start);
}
